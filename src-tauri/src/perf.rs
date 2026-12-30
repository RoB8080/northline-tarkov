//! User-requested local performance traces. The caller never supplies a directory.
use serde::Deserialize;
use std::{
    fs,
    io::Write,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
type Result<T> = std::result::Result<T, &'static str>;
const LIMIT: usize = 32 * 1024 * 1024;

fn valid(name: &str) -> bool {
    let Some((map, time)) = name
        .strip_prefix("northline-trace-")
        .and_then(|s| s.strip_suffix(".trace.json"))
        .and_then(|s| s.rsplit_once('-'))
    else {
        return false;
    };
    (1..=64).contains(&map.len())
        && map
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        && time.len() == 13
        && time.bytes().all(|b| b.is_ascii_digit())
}

fn directory(home: &Path) -> Result<PathBuf> {
    let root = home.join("traces");
    for path in [home, root.as_path()] {
        if let Err(e) = fs::create_dir(path) {
            if e.kind() != std::io::ErrorKind::AlreadyExists {
                return Err("directory");
            }
        }
        let meta = fs::symlink_metadata(path).map_err(|_| "directory")?;
        if !meta.is_dir() || meta.file_attributes() & 0x400 != 0 {
            return Err("reparse");
        }
    }
    Ok(root)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Trace {
    trace_events: Vec<serde::de::IgnoredAny>,
    northline_meta: serde::de::IgnoredAny,
}

fn store(home: &Path, name: &str, data: &str) -> Result<String> {
    if !valid(name) || data.len() > LIMIT {
        return Err("invalid");
    }
    let trace: Trace = serde_json::from_str(data).map_err(|_| "json")?;
    let _ = (trace.trace_events, trace.northline_meta);
    let path = directory(home)?.join(name);
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| "create")?;
    if file
        .write_all(data.as_bytes())
        .and_then(|_| file.sync_all())
        .is_err()
    {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err("write");
    }
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn save_perf_trace(name: String, data: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || store(&crate::paths::home(), &name, &data))
        .await
        .map_err(|_| "runtime")?
}

#[tauri::command]
pub fn open_traces_dir() -> Result<()> {
    let root = directory(&crate::paths::home())?;
    let exe = PathBuf::from(std::env::var_os("SystemRoot").ok_or("folder")?).join("explorer.exe");
    std::process::Command::new(exe)
        .arg(root)
        .spawn()
        .map_err(|_| "folder")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const NAME: &str = "northline-trace-end_of_line-1798610123456.trace.json";
    #[test]
    fn strict_leaf_only() {
        assert!(valid(NAME));
        for s in [
            "", "../x", "..\\y", "C:foo", "x/y", "x:stream", "a.b", "a ", "x\0", "%2e",
        ] {
            assert!(!valid(&NAME.replace("end_of_line", s)));
        }
        assert!(!valid(&format!("{NAME}.exe")));
        assert!(!valid(&NAME.replace("17986", "break")));
    }
    #[test]
    fn no_overwrite_or_unbounded_payload() {
        let dir = std::env::temp_dir().join(format!(
            "nl-perf-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        assert!(store(&dir, NAME, "{}").is_err());
        assert_eq!(store(&dir, NAME, &"x".repeat(LIMIT + 1)), Err("invalid"));
        assert!(!dir.exists());
        let json = r#"{"traceEvents":[{"ph":"X"}],"northlineMeta":{}}"#;
        let path = store(&dir, NAME, json).unwrap();
        assert_eq!(Path::new(&path), dir.join("traces").join(NAME));
        assert!(store(&dir, NAME, json).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), json);
        fs::remove_file(path).unwrap();
        fs::remove_dir(dir.join("traces")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
