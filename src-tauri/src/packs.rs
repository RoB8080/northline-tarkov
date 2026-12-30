//! Trusted file names come only from the application. Publish verified packs by atomic pointer swap.
use crate::map_assets::lookup;
use serde::{Deserialize, Serialize};
mod offline;
pub mod pool;
mod storage;
mod transfer;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::Duration,
};
use storage::*;
use tauri::ipc::Channel;
#[cfg(test)]
#[path = "packs_test.rs"]
mod tests;
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct FileSpec {
    name: String,
    bytes: u64,
    sha256: String,
}
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Pack {
    keys: Vec<String>,
    files: Vec<FileSpec>,
}
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Index {
    #[serde(default)]
    navigation: Value,
    schema: u8,
    version: String,
    maps: BTreeMap<String, Pack>,
}
#[cfg(feature = "slim-maps")]
const INDEX: &str = include_str!(concat!(env!("NORTHLINE_SLIM_DIST"), "/packs.json"));
#[cfg(not(feature = "slim-maps"))]
const INDEX: &str = include_str!(concat!(env!("OUT_DIR"), "/embedded-index.json"));
const EMBEDDED: bool = !cfg!(any(feature = "slim-maps", feature = "iso-store"));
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
                .filter(|p| !cfg!(feature = "iso-store") && p.is_dir()),
        )
        .collect()
}
fn cache() -> Result<PathBuf> {
    let path = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or("disk")?;
    let root = path
        .join("Northline")
        .join(if EMBEDDED { "embedded-maps" } else { "maps" });
    protect(&root, &local())?;
    Ok(root)
}
// Never treat an external source, including a junction alias, as disposable storage.
fn protect(root: &Path, dirs: &[PathBuf]) -> Result<()> {
    for dir in dirs {
        let overlaps = |a: &Path, b: &Path| a.starts_with(b) || b.starts_with(a);
        if overlaps(root, dir) {
            return Err("external");
        }
        if let (Ok(a), Ok(b)) = (root.canonicalize(), dir.canonicalize()) {
            if overlaps(&a, &b) {
                return Err("external");
            }
        }
    }
    Ok(())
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
pub(crate) fn digest(data: &[u8]) -> String {
    hex(&Sha256::digest(data))
}
fn valid(root: &Path, f: &FileSpec) -> bool {
    lookup(root.to_owned(), &f.name)
        .is_some_and(|b| b.len() as u64 == f.bytes && digest(&b) == f.sha256)
}
pub(crate) fn base(raw: &str) -> Option<String> {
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
    base(&std::env::var("NORTHLINE_CDN_BASE").unwrap_or_else(|_| {
        option_env!("NORTHLINE_CDN_BASE")
            .unwrap_or("https://dl.imsjj.xyz")
            .into()
    }))
}
fn external_bytes(dirs: &[PathBuf], files: &[FileSpec]) -> u64 {
    files
        .iter()
        .filter_map(|f| dirs.iter().map(|d| size(&d.join(&f.name))).find(|&n| n > 0))
        .sum()
}
fn guard_map(p: &Pack, dirs: &[PathBuf]) -> Result<()> {
    if external_bytes(dirs, &p.files) > 0 {
        return Err("external");
    }
    Ok(())
}
fn external(dirs: &[PathBuf], f: &FileSpec) -> bool {
    // Developer overrides may deliberately be newer than this release.
    dirs.iter().any(|p| lookup(p.clone(), &f.name).is_some())
}
#[tauri::command]
pub fn pack_folder() -> Result<()> {
    let dirs = local();
    let root = if let Some(external) = dirs.first() {
        if !external.is_absolute() || !external.is_dir() {
            return Err("disk");
        }
        external.clone()
    } else if cfg!(feature = "iso-store") {
        pool::open()?.root_path()
    } else {
        cache()?
    };
    if dirs.is_empty() {
        directory(&root)?;
    }
    std::process::Command::new(
        PathBuf::from(std::env::var_os("SystemRoot").ok_or("disk")?).join("explorer.exe"),
    )
    .arg(root)
    .spawn()
    .map_err(|_| "disk")?;
    Ok(())
}

pub fn recovery() -> Option<String> {
    base(
        &std::env::var("NORTHLINE_CDN_BASE")
            .unwrap_or_else(|_| option_env!("NORTHLINE_CDN_BASE").unwrap_or("").into()),
    )
    .map(|s| format!("{s}/index.html"))
}
#[cfg(feature = "custom-protocol")]
pub fn resolve(name: &str, query: Option<&str>) -> Option<Vec<u8>> {
    if let Some(b) = local().into_iter().find_map(|dir| lookup(dir, name)) {
        return Some(b);
    }
    if cfg!(feature = "iso-store") {
        return pool::resolve(name, query);
    }
    if let Ok(root) = cache() {
        if name == "navmesh_manifest.json" {
            if let Some(id) = query
                .and_then(|s| s.strip_prefix("pack="))
                .and_then(|s| id_for(s).ok())
            {
                let (_, idx) = active(&root, id);
                return serde_json::to_vec(&idx.navigation).ok();
            }
        }
        if let Some((id, _)) = BOOK
            .maps
            .iter()
            .find(|(_, p)| p.files.iter().any(|f| f.name == name))
        {
            let (dir, idx) = active(&root, id);
            let f = idx.maps[id].files.iter().find(|f| f.name == name)?;
            return lookup(dir, name)
                .filter(|b| b.len() as u64 == f.bytes && digest(b) == f.sha256);
        }
    }
    lookup(crate::paths::home().join("maps-override"), name)
}
static GATE: tokio::sync::RwLock<()> = tokio::sync::RwLock::const_new(());
static SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
static LOCKS: LazyLock<BTreeMap<String, tokio::sync::Mutex<()>>> = LazyLock::new(|| {
    BOOK.maps
        .keys()
        .map(|id| (id.clone(), tokio::sync::Mutex::new(())))
        .collect()
});
pub(crate) fn client() -> Result<reqwest::Client> {
    #[allow(deprecated)]
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(8))
        .read_timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "network")
}
async fn manifest() -> Result<Index> {
    let mut response = client()?
        .get(format!(
            "{}/packs/manifest.json",
            origin().ok_or("offline")?
        ))
        .timeout(Duration::from_secs(18))
        .send()
        .await
        .map_err(|_| "network")?;
    if !response.status().is_success() {
        return Err(if response.status().is_server_error() {
            "network"
        } else {
            "version"
        });
    }
    let mut b = vec![];
    while let Some(c) = response.chunk().await.map_err(|_| "network")? {
        if b.len() + c.len() > 196608 {
            return Err("version");
        }
        b.extend(c)
    }
    let index = serde_json::from_slice(&b).map_err(|_| "version")?;
    validate(&index)?;
    Ok(index)
}
#[tauri::command]
pub async fn pack_check() -> Result<()> {
    if cfg!(feature = "iso-store") {
        return pool::data_check().await;
    }
    let root = cache()?;
    directory(&root)?;
    for wait in [0, 500, 1500, 3000] {
        tokio::time::sleep(Duration::from_millis(wait)).await;
        match manifest().await {
            Err("network") => continue,
            Err(e) => return Err(e),
            Ok(index) => {
                return write_json(
                    &root.join("checked.json"),
                    &json!({"at":(now()/1000000) as u64,"index":index}),
                )
            }
        }
    }
    Err("network")
}
#[tauri::command]
pub async fn pack_list() -> Result<Value> {
    let mut list = listing().await?;
    if !local().is_empty() {
        list["external"] = json!(if std::env::var_os("NORTHLINE_MAPS_DIR").is_some() {
            "custom"
        } else {
            "adjacent"
        });
    }
    Ok(list)
}
async fn listing() -> Result<Value> {
    if cfg!(feature = "iso-store") {
        return tauri::async_runtime::spawn_blocking(|| pool::open()?.list())
            .await
            .map_err(|_| "disk")?;
    }
    tauri::async_runtime::spawn_blocking(inventory)
        .await
        .map_err(|_| "disk")?
}
#[tauri::command]
pub async fn pack_clean(key: Option<String>) -> Result<()> {
    if cfg!(feature = "iso-store") {
        let _lock = GATE.write().await;
        return pool::open()?.remove(None);
    }
    let _guard = GATE.try_write().map_err(|_| "busy")?;
    let root = cache()?;
    directory(&root)?;
    if let Some(k) = key {
        let id = id_for(&k)?;
        guard_map(&BOOK.maps[id], &local())?;
        sweep(&root, id, true, true)?;
    } else {
        for id in BOOK.maps.keys() {
            sweep(&root, id, true, false)?;
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn pack_delete(key: String) -> Result<()> {
    if cfg!(feature = "iso-store") {
        let _lock = GATE.write().await;
        return pool::open()?.remove(Some(&key));
    }
    let _guard = GATE.try_write().map_err(|_| "busy")?;
    let root = cache()?;
    directory(&root)?;
    let id = id_for(&key)?;
    guard_map(&BOOK.maps[id], &local())?;
    delete(&root, id)
}
#[tauri::command]
pub async fn pack_import(folder: bool, progress: Channel<Value>) -> Result<()> {
    if cfg!(feature = "iso-store") {
        return Err("version");
    }
    if !local().is_empty() {
        return Err("external");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let dialog = rfd::FileDialog::new();
        let path = if folder {
            dialog.pick_folder()
        } else {
            dialog.add_filter("ZIP", &["zip"]).pick_file()
        }
        .ok_or("cancel")?;
        let _guard = GATE.try_write().map_err(|_| "busy")?;
        offline::import(&path, &cache()?, |p| {
            let _ = progress.send(p);
        })
    })
    .await
    .map_err(|_| "disk")?
}
async fn install(id: &str, force: bool, report: impl Fn(Value) + Send + Sync) -> Result<()> {
    let _read = GATE.read().await;
    let _lock = LOCKS[id].lock().await;
    let _permit = SLOTS.acquire().await.map_err(|_| "busy")?;
    let dirs = local();
    if force {
        guard_map(&BOOK.maps[id], &dirs)?;
    }
    if EMBEDDED && !force {
        return Ok(());
    }
    if BOOK.maps[id].files.iter().all(|f| external(&dirs, f)) {
        return Ok(());
    }
    let root = cache()?;
    directory(&root)?;
    let (old, previous) = active(&root, id);
    let current = &previous.maps[id];
    if !force && current.files.iter().all(|f| valid(&old, f)) {
        return Ok(());
    }
    let base = origin().ok_or("offline")?;
    let (mut idx, at) = checked(&root);
    if at == 0 && old != root {
        idx = previous.clone()
    }
    let p = &idx.maps[id];
    let stage = work(&root, id, p);
    directory(&stage)?;
    let total = total(p);
    let mut done = 0u64;
    let c = client()?;
    for f in &p.files {
        if !valid(&stage, f) {
            if valid(&old, f) && (!force || current != p) {
                let path = stage.join(&f.name);
                if clean_meta(&path).is_some_and(|m| m.is_file()) {
                    fs::remove_file(&path).map_err(|_| "disk")?
                }
                let mut file = fs::File::create_new(path).map_err(|_| "disk")?;
                file.write_all(&lookup(old.clone(), &f.name).ok_or("disk")?)
                    .map_err(|_| "disk")?;
            } else {
                transfer::fetch(
                    &c,
                    &format!("{base}/packs/blobs/{}", f.sha256),
                    f,
                    &stage,
                    |mut v| {
                        let bytes = done + v["bytes"].as_u64().unwrap_or(0);
                        let speed = v["speed"].as_u64().unwrap_or(0);
                        // Per-file checks are not final pack installation.
                        if v["state"] == "verifying" || v["state"] == "installing" {
                            return;
                        }
                        v["key"] = json!(p.keys[0]);
                        v["bytes"] = json!(bytes);
                        v["total"] = json!(total);
                        if speed > 0 {
                            v["eta"] = json!((total - bytes).div_ceil(speed))
                        }
                        report(v)
                    },
                )
                .await?;
            }
        }
        done += f.bytes;
    }
    report(json!({"state":"verifying","bytes":total,"total":total}));
    if !p.files.iter().all(|f| valid(&stage, f)) {
        return Err("hash");
    }
    report(json!({"state":"installing","bytes":total,"total":total}));
    publish(&root, id, &stage, &idx)?;
    report(json!({"state":"ready","bytes":total,"total":total}));
    Ok(())
}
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
    if !cfg!(feature = "iso-store") && BOOK.maps.is_empty() {
        return Ok(());
    }
    let map = if cfg!(feature = "iso-store") {
        if key == "data" {
            return Err("version");
        }
        ""
    } else {
        id_for(&key)?
    };
    let task = {
        let mut jobs = JOBS.lock().unwrap();
        if jobs.contains_key(&id) || id.len() > 128 {
            return Err("busy");
        }
        let task = tokio::spawn(async move {
            if cfg!(feature = "iso-store") {
                let _lock = GATE.write().await;
                return pool::open()?
                    .get(&key, force, |p| {
                        let _ = progress.send(p);
                    })
                    .await;
            }
            install(map, force, |p| {
                let _ = progress.send(p);
            })
            .await
        });
        jobs.insert(id.clone(), task.abort_handle());
        task
    };
    let result = task.await.unwrap_or(Err("cancel"));
    JOBS.lock().unwrap().remove(&id);
    result
}
