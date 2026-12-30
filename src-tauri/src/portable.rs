//! Portable releases use a separate, signed EXE per resource layout.
//! No release-controlled path is ever passed to a filesystem operation.
use super::CDN;
use crate::packs::digest;
use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use serde_json::{json, Value};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};
use tauri::ipc::Channel;

type Result<T> = std::result::Result<T, ()>;
const HANDOFF: &str = "NORTHLINE_PORTABLE_HANDOFF";
fn kind() -> &'static str {
    if cfg!(feature = "iso-store") {
        "store"
    } else if cfg!(feature = "slim-maps") {
        "slim"
    } else {
        "embedded"
    }
}
fn decode(encoded: &str) -> Result<String> {
    String::from_utf8(STANDARD.decode(encoded.trim()).map_err(|_| ())?).map_err(|_| ())
}
fn hex(s: &str, n: usize) -> bool {
    s.len() == n && s.bytes().all(|x| x.is_ascii_hexdigit())
}
pub(super) struct Release {
    pub version: String,
    url: String,
    size: u64,
    hash: String,
    signature: String,
}
fn parse(v: &Value, current: &str, k: &str) -> Result<Option<Release>> {
    let version = v["appVersion"].as_str().ok_or(())?;
    let parse = |s: &str| semver::Version::parse(s).map_err(|_| ());
    let next = parse(version)?;
    if !next.pre.is_empty() || next.cmp_precedence(&parse(current)?).is_le() {
        return Ok(None);
    }
    let id = v["release"].as_str().ok_or(())?;

    let a = &v["portable"][k];
    let name = if k == "slim" {
        "Northline.exe".to_owned()
    } else {
        format!("Northline-{k}.exe")
    };
    let path = format!("releases/{id}/{name}");
    let size = a["bytes"].as_u64().ok_or(())?;
    let hash = a["sha256"].as_str().ok_or(())?;
    let signature = a["signature"].as_str().ok_or(())?;
    if v["schema"] != 2
        || !hex(id, 20)
        || a["path"] != path
        || !hex(hash, 64)
        || !(1..=512 * 1024 * 1024).contains(&size)
        || signature.len() > 4096
    {
        return Err(());
    }
    let sig = Signature::decode(&decode(signature)?).map_err(|_| ())?;
    let fields: Vec<_> = sig.trusted_comment().split('\t').collect();
    if !fields.contains(&format!("version:{version}").as_str())
        || !fields.contains(&format!("file:portable-{k}.exe").as_str())
    {
        return Err(());
    }
    Ok(Some(Release {
        version: version.into(),
        url: format!("{CDN}/{path}"),
        size,
        hash: hash.into(),
        signature: signature.into(),
    }))
}
pub(super) async fn check(current: &str) -> Result<Option<Release>> {
    let mut r = crate::packs::client()
        .map_err(|_| ())?
        .get(format!("{CDN}/latest.json"))
        .header("Cache-Control", "no-cache")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|_| ())?;
    if r.status() != 200 {
        return Err(());
    }
    let mut buf = Vec::new();
    while let Some(c) = r.chunk().await.map_err(|_| ())? {
        if buf.len() + c.len() > 256 * 1024 {
            return Err(());
        }
        buf.extend_from_slice(&c)
    }
    parse(
        &serde_json::from_slice(&buf).map_err(|_| ())?,
        current,
        kind(),
    )
}
fn verify(path: &Path, r: &Release, key: &str) -> Result<()> {
    let pk = PublicKey::decode(&decode(key)?).map_err(|_| ())?;
    let sig = Signature::decode(&decode(&r.signature)?).map_err(|_| ())?;
    let file = fs::File::open(path).map_err(|_| ())?;
    if file.metadata().map_err(|_| ())?.len() != r.size {
        return Err(());
    }
    let mut data = Vec::with_capacity(r.size as usize);
    file.take(r.size + 1)
        .read_to_end(&mut data)
        .map_err(|_| ())?;
    if data.len() as u64 != r.size || !data.starts_with(b"MZ") || digest(&data) != r.hash {
        return Err(());
    }
    pk.verify(&data, &sig, false).map_err(|_| ())
}
fn side(exe: &Path, suffix: &str) -> PathBuf {
    let mut name = exe.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}
fn regular(p: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    fs::symlink_metadata(p).is_ok_and(|m| m.is_file() && m.file_attributes() & 0x400 == 0)
}
fn rename(from: &Path, to: &Path) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    // MoveFileW never overwrites a pre-existing sibling (including a stale backup).
    if unsafe {
        windows_sys::Win32::Storage::FileSystem::MoveFileW(wide(from).as_ptr(), wide(to).as_ptr())
    } == 0
    {
        Err(())
    } else {
        Ok(())
    }
}
struct Temp(PathBuf);
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
fn swap(exe: &Path, stage: &Path, start: impl FnOnce() -> Result<()>) -> Result<()> {
    let old = side(exe, ".northline.prev");
    if !regular(exe) || !regular(stage) {
        return Err(());
    }
    rename(exe, &old)?;
    if rename(stage, exe).is_err() {
        rename(&old, exe)?;
        return Err(());
    }
    if start().is_err() {
        rename(exe, stage)?;
        rename(&old, exe)?;
        return Err(());
    }
    Ok(())
}
fn cleanup(exe: &Path) -> bool {
    let old = side(exe, ".northline.prev");
    regular(&old) && fs::remove_file(old).is_ok()
}
// The child signals that the new Windows image loaded before the parent exits.
// Wait for the original process to release WebView2, the tray and hotkeys.
pub(crate) fn startup() {
    let Ok(pid) = std::env::var(HANDOFF) else {
        return;
    };
    std::env::remove_var(HANDOFF);
    let Ok(pid) = pid.parse::<u32>() else { return };
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if !regular(&side(&exe, ".northline.prev")) {
        return;
    }
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
    };
    let handle = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
    if handle.is_null() {
        std::process::exit(1)
    }
    let signal = side(&exe, &format!(".ready-{pid}"));
    if fs::File::create_new(&signal).is_err() {
        std::process::exit(1)
    }
    let status = unsafe { WaitForSingleObject(handle, 30000) };
    unsafe { CloseHandle(handle) };
    if status != 0 {
        std::process::exit(1)
    }
    let _ = fs::remove_file(signal);
    for _ in 0..30 {
        if cleanup(&exe) {
            break;
        }
        std::thread::sleep(Duration::from_millis(100))
    }
}
fn launch(exe: &Path) -> Result<()> {
    let pid = std::process::id().to_string();
    let marker = side(exe, &format!(".ready-{pid}"));
    if marker.try_exists().unwrap_or(true) {
        return Err(());
    }
    let mut command = Command::new(exe);
    #[cfg(test)]
    command.args(["--exact", "updates::portable::tests::handoff_subprocess"]);
    let mut child = command.env(HANDOFF, pid).spawn().map_err(|_| ())?;
    let signal = Temp(marker);
    for _ in 0..150 {
        if child.try_wait().ok().flatten().is_some() {
            return Err(());
        }
        if regular(&signal.0) {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
    Err(())
}
pub(super) async fn install(r: Release, key: String, progress: Channel<Value>) -> Result<()> {
    let exe = std::env::current_exe().map_err(|_| ())?;
    let path = side(&exe, &format!(".new-{}", std::process::id()));
    let mut res = crate::packs::client()
        .map_err(|_| ())?
        .get(&r.url)
        .timeout(Duration::from_secs(600))
        .send()
        .await
        .map_err(|_| ())?;
    if res.status() != 200 || res.content_length().is_some_and(|s| s != r.size) {
        return Err(());
    }
    let mut f = fs::File::create_new(&path).map_err(|_| ())?;
    let temp = Temp(path);
    let mut bytes = 0u64;
    let mut last = 0;
    while let Some(c) = res.chunk().await.map_err(|_| ())? {
        bytes += c.len() as u64;
        if bytes > r.size {
            return Err(());
        }
        f.write_all(&c).map_err(|_| ())?;
        if last == 0 || bytes - last >= 262144 || bytes == r.size {
            let _ = progress.send(json!({"bytes":bytes,"total":r.size}));
            last = bytes;
        }
    }
    f.sync_all().map_err(|_| ())?;
    drop(f);
    let _ = progress.send(json!({"verifying":true}));
    tokio::task::spawn_blocking(move || {
        verify(&temp.0, &r, &key)?;
        swap(&exe, &temp.0, || launch(&exe))
    })
    .await
    .map_err(|_| ())?
}

#[cfg(test)]
mod tests {
    use super::*;
    const KEY:&str="dW50cnVzdGVkIGNvbW1lbnQ6IHRlc3QKUldTRG15YW5MNS84WDBrdGIxUnNkWmR2Zm9ldSs4eHQwNEJ2SlA3ZVNjbnM2ZG5KR3JsZEdCSisK";
    const SIGNATURE:&str="dW50cnVzdGVkIGNvbW1lbnQ6IHRlc3QKUlVTRG15YW5MNS84WDA3SEdmZVhMNk55TW5zejRJR29aenZwMXlmQTA3ZGY5L28yTWV2NDF1R3p2ZklnVUFWclRYNS9DVnVqdzgvN29TbWkzTDVwUkJsejZubXUvaHB5Qnc4PQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxCWZpbGU6cG9ydGFibGUtZW1iZWRkZWQuZXhlCXZlcnNpb246Mi4wLjAKeTVBRFhUZGRHWGhrTWc4eG9KN3VYZjk4VHFuZGsxK2t0dHZsanZTT1lKVVFFY05zNXNidjN0dXBWcm5BblFMU01icjF1UjFwaU9XWEVpNVdSbXJCQ0E9PQo=";
    fn sandbox() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "northline-update-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        dir
    }
    #[test]
    fn authenticate_exe_channel_version_and_integrity() {
        let dir = sandbox();
        let target = dir.join("app.exe");
        fs::write(&target, b"old").unwrap();
        let data = b"MZportable-test";
        let mut m = json!({"schema":2,"appVersion":"2.0.0","release":"aaaaaaaaaaaaaaaaaaaa","portable":{"embedded":{
         "path":"releases/aaaaaaaaaaaaaaaaaaaa/Northline-embedded.exe","bytes":data.len(),"signature":SIGNATURE,"sha256":digest(data)
        }}});
        assert!(parse(&m, "2.0.0", "embedded").unwrap().is_none());
        assert!(parse(&m, "3.0.0", "embedded").unwrap().is_none());
        assert!(parse(&m, "1.0.0", "store").is_err());
        let mut r = parse(&m, "1.0.0", "embedded").unwrap().unwrap();
        m["appVersion"] = json!("3.0.0");
        assert!(parse(&m, "1.0.0", "embedded").is_err());
        m["appVersion"] = json!("2.0.0");
        m["portable"]["embedded"]["path"] = json!("../escape.exe");
        assert!(parse(&m, "1.0.0", "embedded").is_err());
        let stage = dir.join("update");
        {
            let temp = Temp(stage.clone());
            fs::write(&stage, data).unwrap();
            verify(&stage, &r, KEY).unwrap();
            fs::write(&stage, b"MZportable-FAIL").unwrap();
            assert!(verify(&stage, &r, KEY).is_err());
            r.hash = digest(b"MZportable-FAIL");
            assert!(verify(&temp.0, &r, KEY).is_err());
        }
        assert!(!stage.exists());
        assert_eq!(fs::read(&target).unwrap(), b"old");
        fs::remove_file(target).unwrap();
        fs::remove_dir(dir).unwrap();
    }
    // Only test harness copies are launched. No WebView, user profile or desktop executable.
    #[test]
    fn handoff_subprocess() {
        let exe = std::env::current_exe().unwrap();
        if exe.file_name().unwrap() != "portable-test.exe" {
            return;
        }
        let parent = exe.parent().unwrap();
        assert!(parent.starts_with(std::env::temp_dir()));
        if std::env::var_os(HANDOFF).is_some() {
            startup();
            assert!(!side(&exe, ".northline.prev").exists());
            assert_eq!(std::env::var("NORTHLINE_QA_DIR").unwrap(), "fixture");
            fs::write(parent.join("ready"), b"ok").unwrap();
        } else {
            swap(&exe, &parent.join("new.exe"), || launch(&exe)).unwrap();
        }
    }
    #[test]
    #[cfg(not(feature = "custom-protocol"))]
    fn running_windows_image_is_replaced_and_child_cleans_backup() {
        let dir = sandbox();
        let exe = dir.join("portable-test.exe");
        fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        fs::copy(&exe, dir.join("new.exe")).unwrap();
        let status = Command::new(&exe)
            .args(["--exact", "updates::portable::tests::handoff_subprocess"])
            .env("NORTHLINE_QA_DIR", "fixture")
            .env_remove(HANDOFF)
            .status()
            .unwrap();
        assert!(status.success());
        for _ in 0..150 {
            if dir.join("ready").exists() && fs::remove_file(&exe).is_ok() {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        assert_eq!(fs::read(dir.join("ready")).unwrap(), b"ok");
        fs::remove_file(dir.join("ready")).unwrap();
        fs::remove_dir(dir).unwrap()
    }
    #[test]
    fn launch_failure_rolls_back_then_success_cleans_only_our_backup() {
        let dir = sandbox();
        let target = dir.join("renamed.exe");
        let stage = dir.join("stage");
        let old = side(&target, ".northline.prev");
        fs::write(&target, b"old").unwrap();
        fs::write(&stage, b"new").unwrap();
        fs::write(&old, b"unrelated").unwrap();
        assert!(swap(&target, &stage, || Ok(())).is_err());
        assert_eq!(fs::read(&old).unwrap(), b"unrelated");
        fs::remove_file(&old).unwrap();
        assert!(swap(&target, &stage, || Err(())).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"old");
        assert!(!old.exists());
        swap(&target, &stage, || Ok(())).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"new");
        assert_eq!(fs::read(&old).unwrap(), b"old");
        assert!(cleanup(&target));
        assert!(!cleanup(&target));
        fs::remove_file(target).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
