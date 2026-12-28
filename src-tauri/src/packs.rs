//! A release pins its own catalogue. A network response cannot select a path,
//! change a hash or direct the downloader to another origin.
use crate::map_assets::lookup;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use tauri::ipc::Channel;
#[cfg(test)]
#[path = "packs_test.rs"]
mod tests;
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize, Clone, Debug, PartialEq)]
struct FileSpec {
    name: String,
    bytes: u64,
    sha256: String,
}
#[derive(Deserialize, Clone, Debug, PartialEq)]
struct Pack {
    keys: Vec<String>,
    files: Vec<FileSpec>,
}
#[derive(Deserialize, Clone, Debug, PartialEq)]
struct Index {
    schema: u8,
    version: String,
    maps: BTreeMap<String, Pack>,
}
#[cfg(feature = "slim-maps")]
const INDEX: &str = include_str!(concat!(env!("NORTHLINE_SLIM_DIST"), "/packs.json"));
#[cfg(not(feature = "slim-maps"))]
const INDEX: &str = r#"{"schema":1,"version":"embedded","maps":{}}"#;
static BOOK: LazyLock<Index> = LazyLock::new(|| serde_json::from_str(INDEX).expect("pack index"));
fn local() -> Vec<PathBuf> {
    std::env::var_os("NORTHLINE_MAPS_DIR")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute() && p.is_dir())
        .into_iter()
        .chain(
            std::env::current_exe()
                .ok()
                .map(|p| p.with_file_name("maps"))
                .filter(|p| p.is_dir()),
        )
        .collect()
}
fn cache() -> Result<PathBuf> {
    let path = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or("disk")?;
    Ok(path.join("Northline").join("maps"))
}
fn directory(path: &Path) -> Result<()> {
    fs::create_dir_all(path).map_err(|_| "disk")?;
    for p in path.ancestors().take(2) {
        let meta = fs::symlink_metadata(p).map_err(|_| "disk")?;
        use std::os::windows::fs::MetadataExt;
        if !meta.is_dir() || meta.file_attributes() & 0x400 != 0 {
            return Err("disk");
        }
    }
    Ok(())
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|v| format!("{v:02x}")).collect()
}
fn digest(data: &[u8]) -> String {
    hex(&Sha256::digest(data))
}
fn valid(root: &Path, f: &FileSpec) -> bool {
    lookup(root.to_owned(), &f.name)
        .is_some_and(|b| b.len() as u64 == f.bytes && digest(&b) == f.sha256)
}
#[cfg(feature = "custom-protocol")]
pub fn resolve(name: &str) -> Option<Vec<u8>> {
    if let Some(bytes) = local().into_iter().find_map(|root| lookup(root, name)) {
        return Some(bytes);
    }
    if let Some(f) = BOOK
        .maps
        .values()
        .flat_map(|p| &p.files)
        .find(|f| f.name == name)
    {
        if let Some(bytes) = cache().ok().and_then(|root| lookup(root, name)) {
            if bytes.len() as u64 == f.bytes && digest(&bytes) == f.sha256 {
                return Some(bytes);
            }
        }
    }
    lookup(crate::paths::home().join("maps-override"), name)
}
fn base(raw: &str) -> Option<String> {
    let u = reqwest::Url::parse(raw.trim()).ok()?;
    let host = u.host_str()?;
    let loopback = matches!(host, "localhost" | "127.0.0.1" | "[::1]");
    if !loopback
        && (host.contains("placeholder")
            || host.starts_with("your-")
            || host.starts_with("your.")
            || u.scheme() != "https"
            || !host.contains('.')
            || [
                "example.com",
                "example.org",
                "example.net",
                "invalid",
                "test",
                "example",
                "local",
            ]
            .iter()
            .any(|s| host == *s || host.ends_with(&format!(".{s}"))))
    {
        return None;
    }
    if !matches!(u.scheme(), "http" | "https")
        || !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return None;
    }
    Some(u.as_str().trim_end_matches('/').to_owned())
}
fn origin() -> Option<String> {
    if std::env::var("NORTHLINE_OFFLINE").is_ok_and(|s| matches!(s.as_str(), "1" | "true" | "yes"))
    {
        return None;
    }
    base(
        &std::env::var("NORTHLINE_CDN_BASE")
            .unwrap_or_else(|_| option_env!("NORTHLINE_CDN_BASE").unwrap_or("").into()),
    )
}
fn external(dirs: &[PathBuf], f: &FileSpec) -> bool {
    // Developer overrides may deliberately be newer than this release.
    dirs.iter().any(|p| lookup(p.clone(), &f.name).is_some())
}
fn inventory(index: &Index, dirs: &[PathBuf], root: &Path) -> Value {
    let mut rows = vec![];
    for p in index.maps.values() {
        let mut size = 0;
        let mut ready = true;
        let mut local = false;
        for f in &p.files {
            let ext = external(dirs, f);
            local |= ext;
            let cached = fs::symlink_metadata(root.join(&f.name))
                .ok()
                .filter(|m| m.is_file())
                .map_or(0, |m| m.len());
            size += cached;
            ready &= ext || (cached == f.bytes && valid(root, f));
        }
        rows.push(json!({"key":p.keys[0],"ready":ready,"local":local,"size":size,"bytes":p.files.iter().map(|f|f.bytes).sum::<u64>()}));
    }
    json!({"rows":rows,"configured":origin().is_some(),"embedded":index.maps.is_empty()})
}
#[tauri::command]
pub async fn pack_list() -> Result<Value> {
    tauri::async_runtime::spawn_blocking(|| Ok(inventory(&BOOK, &local(), &cache()?)))
        .await
        .map_err(|_| "disk")?
}
fn delete(index: &Index, key: &str, root: &Path) -> Result<()> {
    let pack = index
        .maps
        .values()
        .find(|p| p.keys.first().is_some_and(|k| k == key))
        .ok_or("map")?;
    directory(root)?;
    for f in &pack.files {
        match fs::remove_file(root.join(&f.name)) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(_) => return Err("disk"),
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn pack_delete(key: String) -> Result<()> {
    let _guard = SERIAL.try_lock().map_err(|_| "busy")?;
    delete(&BOOK, &key, &cache()?)
}
#[tauri::command]
pub fn pack_folder() -> Result<()> {
    let root = cache()?;
    directory(&root)?;
    std::process::Command::new(
        PathBuf::from(std::env::var_os("SystemRoot").ok_or("disk")?).join("explorer.exe"),
    )
    .arg(root)
    .spawn()
    .map_err(|_| "disk")?;
    Ok(())
}
struct Partial(PathBuf);
impl Drop for Partial {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
async fn request(client: &reqwest::Client, url: String) -> Result<reqwest::Response> {
    let response = client
        .get(url)
        .header("Accept-Encoding", "identity")
        .send()
        .await
        .map_err(|_| "network")?;
    if response.status() != 200 {
        return Err("network");
    }
    Ok(response)
}
async fn download(
    index: &Index,
    dirs: &[PathBuf],
    root: &Path,
    cdn: Option<String>,
    key: &str,
    force: bool,
    mut report: impl FnMut(u64, u64),
) -> Result<()> {
    if index.maps.is_empty() {
        return Ok(());
    }
    let selected: Vec<_> = index
        .maps
        .values()
        .filter(|p| key == "*" || p.keys.iter().any(|k| k == key))
        .collect();
    if selected.is_empty() {
        return Err("map");
    }
    let files: Vec<_> = selected
        .iter()
        .flat_map(|p| &p.files)
        .filter(|f| !external(dirs, f) && (force || !valid(root, f)))
        .collect();
    if files.is_empty() {
        return Ok(());
    }
    let cdn = cdn.ok_or("offline")?;
    let total = files.iter().map(|f| f.bytes).sum();
    report(0, total);
    // Reuse the ring backend already selected by the offline updater dependency tree.
    #[allow(deprecated)]
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .read_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(240))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "network")?;
    let mut response = request(&client, format!("{cdn}/packs/manifest.json")).await?;
    let mut data = Vec::new();
    while let Some(b) = response.chunk().await.map_err(|_| "network")? {
        if data.len() + b.len() > 131072 {
            return Err("version");
        }
        data.extend_from_slice(&b);
    }
    if serde_json::from_slice::<Index>(&data).map_err(|_| "version")? != *index {
        return Err("version");
    }
    directory(root)?;
    let mut done = 0;
    let mut last = Instant::now();
    for f in files {
        let mut res = request(&client, format!("{cdn}/packs/{}/{}", index.version, f.name)).await?;
        let partial = Partial(
            root.join(format!(
                ".{}-{}-{}.part",
                f.name,
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
            )),
        );
        let mut file = fs::File::create_new(&partial.0).map_err(|_| "disk")?;
        let mut hash = Sha256::new();
        let mut n = 0u64;
        while let Some(b) = res.chunk().await.map_err(|_| "network")? {
            n += b.len() as u64;
            if n > f.bytes {
                return Err("hash");
            }
            hash.update(&b);
            file.write_all(&b).map_err(|_| "disk")?;
            if last.elapsed().as_millis() >= 90 && n < f.bytes {
                report(done + n, total);
                last = Instant::now()
            }
        }
        if n != f.bytes || hex(&hash.finalize()) != f.sha256 {
            return Err("hash");
        }
        file.sync_all().map_err(|_| "disk")?;
        drop(file);
        fs::rename(&partial.0, root.join(&f.name)).map_err(|_| "disk")?;
        done += n;
        report(done, total);
    }
    Ok(())
}
static SERIAL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static JOBS: Mutex<BTreeMap<String, tokio::task::AbortHandle>> = Mutex::new(BTreeMap::new());
#[tauri::command]
pub fn pack_cancel(id: String) {
    if let Some(job) = JOBS.lock().unwrap().get(&id) {
        job.abort()
    }
}
#[tauri::command]
pub async fn pack_get(
    id: String,
    key: String,
    force: bool,
    progress: Channel<Value>,
) -> Result<()> {
    if !cfg!(feature = "slim-maps") {
        return Ok(());
    }
    let task = {
        let mut jobs = JOBS.lock().unwrap();
        if jobs.contains_key(&id) || jobs.len() >= 8 {
            return Err("busy");
        }
        let task = tokio::spawn(async move {
            let _guard = SERIAL.lock().await;
            download(
                &BOOK,
                &local(),
                &cache()?,
                origin(),
                &key,
                force,
                |bytes, total| {
                    let _ = progress.send(json!({"bytes":bytes,"total":total}));
                },
            )
            .await
        });
        jobs.insert(id.clone(), task.abort_handle());
        task
    };
    let result = task.await.unwrap_or_else(|e| {
        Err(if e.is_cancelled() {
            "cancel"
        } else {
            "network"
        })
    });
    JOBS.lock().unwrap().remove(&id);
    result
}
