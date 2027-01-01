//! One writer per staging directory. All writes are synchronous and bounded by
//! a response chunk so dropping the future cannot leave a background writer.
use super::{hex, FileSpec, Result};
use reqwest::{header, Client, Response, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

#[cfg(test)]
mod tests;

const BACKOFF_MS: [u64; 3] = [500, 1500, 3000];
const META_LIMIT: u64 = 16384;

#[derive(Serialize, Deserialize)]
struct Checkpoint {
    sha256: String,
    etag: Option<String>,
    total_bytes: u64,
    url: String,
}

struct Paths {
    part: PathBuf,
    meta: PathBuf,
    dest: PathBuf,
}

fn regular(path: &Path, directory: bool) -> Result<Option<u64>> {
    let m = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("disk"),
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return Err("disk");
        }
    }
    if !(if directory { m.is_dir() } else { m.is_file() }) {
        return Err("disk");
    }
    Ok(Some(m.len()))
}

fn remove(path: &Path) -> Result<()> {
    if regular(path, false)?.is_some() {
        fs::remove_file(path).map_err(|_| "disk")?;
    }
    Ok(())
}

impl Paths {
    fn new(dir: &Path, name: &str) -> Result<Self> {
        if name.is_empty()
            || name.ends_with('.')
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b))
        {
            return Err("disk");
        }
        let stem = name
            .split('.')
            .next()
            .unwrap_or_default()
            .to_ascii_uppercase();
        if matches!(stem.as_str(), "CON" | "AUX" | "NUL" | "PRN")
            || (stem.len() == 4
                && (stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem.as_bytes()[3].is_ascii_digit())
        {
            return Err("disk");
        }
        regular(dir, true)?.ok_or("disk")?;
        let paths = Self {
            part: dir.join(format!("{name}.part")),
            meta: dir.join(format!("{name}.part.json")),
            dest: dir.join(name),
        };
        regular(&paths.dest, false)?;
        Ok(paths)
    }

    fn clear(&self) -> Result<()> {
        remove(&self.part)?;
        remove(&self.meta)
    }

    fn load(&self, f: &FileSpec, url: &str) -> Result<(u64, Option<String>)> {
        if let (Some(n), Some(size)) = (regular(&self.part, false)?, regular(&self.meta, false)?) {
            if n > 0 && n <= f.bytes && size <= META_LIMIT {
                let file = File::open(&self.meta).map_err(|_| "disk")?;
                if let Ok(m) = serde_json::from_reader::<_, Checkpoint>(file.take(META_LIMIT)) {
                    if m.sha256 == f.sha256 && m.total_bytes == f.bytes && m.url == url {
                        return Ok((n, m.etag));
                    }
                }
            }
        }
        self.clear()?;
        Ok((0, None))
    }

    fn begin(&self, f: &FileSpec, url: &str, etag: Option<String>) -> Result<File> {
        self.clear()?;
        let data = serde_json::to_vec(&Checkpoint {
            sha256: f.sha256.clone(),
            total_bytes: f.bytes,
            url: url.to_owned(),
            etag,
        })
        .map_err(|_| "disk")?;
        if data.len() as u64 > META_LIMIT {
            return Err("network");
        }
        let mut meta = File::create_new(&self.meta).map_err(|_| "disk")?;
        meta.write_all(&data).map_err(|_| "disk")?;
        meta.sync_all().map_err(|_| "disk")?;
        File::create_new(&self.part).map_err(|_| "disk")
    }
}

struct Progress<'a> {
    report: &'a (dyn Fn(Value) + Send + Sync),
    total: u64,
    bytes: u64,
    speed: f64,
    resumed: bool,
    retry: usize,
}

impl Progress<'_> {
    fn emit(&self, state: &str) {
        let left = self.total - self.bytes;
        let eta = if left == 0 {
            Some(0)
        } else if self.speed > 0.0 {
            Some((left as f64 / self.speed).ceil() as u64)
        } else {
            None
        };
        (self.report)(json!({
            "state":state,"bytes":self.bytes,"total":self.total,"speed":self.speed.round() as u64,
            "eta":eta,"resumed":self.resumed,"retry":self.retry
        }));
    }
}

fn strong(tag: &str) -> bool {
    tag.len() >= 2
        && tag.starts_with('"')
        && tag.ends_with('"')
        && tag.as_bytes()[1..tag.len() - 1]
            .iter()
            .all(|&b| b == 33 || (35..=126).contains(&b))
}

fn valid_range(response: &Response, offset: u64, total: u64) -> bool {
    let expected = format!("bytes {offset}-{}/{total}", total - 1);
    response
        .headers()
        .get(header::CONTENT_RANGE)
        .and_then(|h| h.to_str().ok())
        == Some(expected.as_str())
        && response
            .content_length()
            .is_none_or(|len| len == total - offset)
}

async fn verify(paths: &Paths, f: &FileSpec, p: &Progress<'_>) -> Result<()> {
    p.emit("verifying");
    if regular(&paths.part, false)? != Some(f.bytes) {
        return Err("hash");
    }
    let mut reader = File::open(&paths.part).map_err(|_| "disk")?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 128 * 1024];
    let mut left = f.bytes;
    while left > 0 {
        let limit = left.min(buffer.len() as u64) as usize;
        reader
            .read_exact(&mut buffer[..limit])
            .map_err(|_| "disk")?;
        hash.update(&buffer[..limit]);
        left -= limit as u64;
        tokio::task::yield_now().await;
    }
    drop(reader);
    if hex(&hash.finalize()) != f.sha256 {
        return Err("hash");
    }
    regular(&paths.dest, false)?;
    if regular(&paths.part, false)? != Some(f.bytes) {
        return Err("hash");
    }
    p.emit("installing");
    fs::rename(&paths.part, &paths.dest).map_err(|_| "disk")?;
    remove(&paths.meta)
}

async fn attempt(
    client: &Client,
    url: &str,
    f: &FileSpec,
    paths: &Paths,
    p: &mut Progress<'_>,
) -> Result<()> {
    loop {
        let (offset, etag) = paths.load(f, url)?;
        p.bytes = offset;
        p.resumed = offset > 0;
        p.speed = 0.0;
        if offset == 0 || offset < f.bytes {
            p.emit("connecting");
            let mut req = client.get(url).header(header::ACCEPT_ENCODING, "identity");
            if offset > 0 {
                req = req.header(header::RANGE, format!("bytes={offset}-"));
                if let Some(tag) = etag.as_deref().filter(|s| strong(s)) {
                    req = req.header(header::IF_RANGE, tag);
                }
            }
            let mut res = req.send().await.map_err(|_| "network")?;
            let tag = res
                .headers()
                .get(header::ETAG)
                .and_then(|s| s.to_str().ok())
                .map(str::to_owned);
            let mut file = match res.status() {
                StatusCode::PARTIAL_CONTENT
                    if offset > 0
                        && valid_range(&res, offset, f.bytes)
                        && (etag.is_none() || tag == etag) =>
                {
                    if regular(&paths.part, false)? != Some(offset) {
                        return Err("disk");
                    }
                    File::options()
                        .append(true)
                        .open(&paths.part)
                        .map_err(|_| "disk")?
                }
                StatusCode::PARTIAL_CONTENT | StatusCode::RANGE_NOT_SATISFIABLE if offset > 0 => {
                    paths.clear()?;
                    continue;
                }
                StatusCode::OK => {
                    p.bytes = 0;
                    p.resumed = false;
                    if res.content_length().is_some_and(|n| n > f.bytes) {
                        paths.clear()?;
                        return Err("hash");
                    }
                    paths.begin(f, url, tag)?
                }
                StatusCode::NOT_FOUND if f.name == f.sha256 => return Err("missing_blob"),
                StatusCode::NOT_FOUND | StatusCode::GONE => return Err("version"),
                _ => return Err("network"),
            };
            p.emit("downloading");
            let mut last = Instant::now();
            let mut previous = p.bytes;
            while let Some(chunk) = res.chunk().await.map_err(|_| "network")? {
                let len = chunk.len() as u64;
                if len > f.bytes - p.bytes {
                    drop(file);
                    paths.clear()?;
                    return Err("hash");
                }
                file.write_all(&chunk).map_err(|_| "disk")?;
                p.bytes += len;
                let elapsed = last.elapsed();
                if elapsed >= Duration::from_millis(100) || p.bytes == f.bytes {
                    let sample = (p.bytes - previous) as f64 / elapsed.as_secs_f64().max(0.001);
                    p.speed = if p.speed == 0.0 {
                        sample
                    } else {
                        0.75 * p.speed + 0.25 * sample
                    };
                    last = Instant::now();
                    previous = p.bytes;
                    p.emit("downloading");
                }
                tokio::task::yield_now().await;
            }
            if p.bytes != f.bytes {
                return Err("network");
            }
            file.sync_all().map_err(|_| "disk")?;
        }
        match verify(paths, f, p).await {
            Err("hash") => {
                paths.clear()?;
                // A stale prefix without a usable validator gets one clean GET.
                if !p.resumed {
                    return Err("hash");
                }
            }
            result => return result,
        }
    }
}

pub(super) async fn fetch(
    client: &Client,
    url: &str,
    f: &FileSpec,
    dir: &Path,
    report: impl Fn(Value) + Send + Sync,
) -> Result<()> {
    let paths = Paths::new(dir, &f.name)?;
    let mut p = Progress {
        report: &report,
        total: f.bytes,
        bytes: 0,
        speed: 0.0,
        resumed: false,
        retry: 0,
    };
    loop {
        match attempt(client, url, f, &paths, &mut p).await {
            Err("network") if p.retry < BACKOFF_MS.len() => {
                let delay = BACKOFF_MS[p.retry];
                p.retry += 1;
                p.speed = 0.0;
                p.emit("retrying");
                tokio::time::sleep(Duration::from_millis(delay)).await;
            }
            result => return result,
        }
    }
}
