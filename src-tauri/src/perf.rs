//! User-requested local performance traces. The caller never supplies a directory.
use serde::Deserialize;
use std::{
    fs,
    io::Write,
    os::windows::{
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    },
    path::{Component, Path, PathBuf, Prefix},
};
use windows_sys::Win32::{
    Storage::FileSystem::{
        FileAttributeTagInfo, GetDriveTypeW, GetFileInformationByHandleEx,
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_ATTRIBUTE_TAG_INFO, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ,
    },
    System::{
        SystemServices::IO_REPARSE_TAG_MOUNT_POINT,
        WindowsProgramming::{DRIVE_FIXED, DRIVE_RAMDISK, DRIVE_REMOVABLE},
    },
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

// Check the drive before following a junction and re-check the final path.
// A drive letter can refer to a mapped share, even without a UNC prefix.
fn local(path: &Path) -> Result<()> {
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return Err("local");
    };
    let (Prefix::Disk(letter) | Prefix::VerbatimDisk(letter)) = prefix.kind() else {
        return Err("local");
    };
    if parts.next() != Some(Component::RootDir) {
        return Err("local");
    }
    let drive = [letter as u16, b':' as u16, b'\\' as u16, 0];
    // SAFETY: drive is a terminated UTF-16 root for the duration of the call.
    match unsafe { GetDriveTypeW(drive.as_ptr()) } {
        DRIVE_FIXED | DRIVE_REMOVABLE | DRIVE_RAMDISK => Ok(()),
        _ => Err("local"),
    }
}

fn ensure(path: &Path) -> Result<()> {
    match fs::create_dir(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(_) => Err("directory"),
    }
}

// Inspect the entry itself and prevent replacement while it is in use.
fn hold(path: &Path, root: bool) -> Result<fs::File> {
    let handle = fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .map_err(|_| "directory")?;
    let mut info = FILE_ATTRIBUTE_TAG_INFO::default();
    // SAFETY: the file handle stays live and info matches the requested class and size.
    let ok = unsafe {
        GetFileInformationByHandleEx(
            handle.as_raw_handle(),
            FileAttributeTagInfo,
            (&mut info as *mut FILE_ATTRIBUTE_TAG_INFO).cast(),
            std::mem::size_of_val(&info) as u32,
        )
    };
    if ok == 0 {
        return Err("directory");
    }
    if info.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        if !root || info.ReparseTag != IO_REPARSE_TAG_MOUNT_POINT {
            return Err("reparse");
        }
        local(&fs::read_link(path).map_err(|_| "directory")?)?;
    } else if !handle.metadata().map_err(|_| "directory")?.is_dir() {
        return Err("directory");
    }
    Ok(handle)
}

struct TraceDir {
    path: PathBuf,
    _root: fs::File,
    _traces: fs::File,
}
fn directory(home: &Path) -> Result<TraceDir> {
    local(home)?;
    ensure(home)?;
    let _entry = hold(home, true)?;
    let real = home.canonicalize().map_err(|_| "directory")?;
    local(&real)?;
    let root = hold(&real, false)?;
    let path = real.join("traces");
    ensure(&path)?;
    let traces = hold(&path, false)?;
    Ok(TraceDir {
        path,
        _root: root,
        _traces: traces,
    })
}

// Explorer and copied paths want a drive-letter path, not the verbatim prefix.
fn display_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_owned()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Trace {
    trace_events: Vec<serde::de::IgnoredAny>,
    northline_meta: serde::de::IgnoredAny,
}

fn store(home: &Path, name: &str, data: &str) -> Result<String> {
    if data.len() > LIMIT {
        return Err("size");
    }
    if !valid(name) {
        return Err("invalid");
    }
    let trace: Trace = serde_json::from_str(data).map_err(|_| "json")?;
    let _ = (trace.trace_events, trace.northline_meta);
    let dir = directory(home)?;
    let path = dir.path.join(name);
    if let Ok(meta) = fs::symlink_metadata(&path) {
        return Err(
            if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                "reparse"
            } else {
                "exists"
            },
        );
    }
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(&path)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                "exists"
            } else {
                "create"
            }
        })?;
    if file
        .write_all(data.as_bytes())
        .and_then(|_| file.sync_all())
        .is_err()
    {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err("write");
    }
    Ok(display_path(&path))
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
        .arg(display_path(&root.path))
        .spawn()
        .map_err(|_| "folder")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const NAME: &str = "northline-trace-end_of_line-1798610123456.trace.json";
    const SAMPLE: &str = r#"{"traceEvents":[],"northlineMeta":{}}"#;
    fn sandbox() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "nl trace {}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&path).unwrap();
        path
    }
    fn junction(link: &Path, target: &Path) {
        use std::os::windows::process::CommandExt;
        let ps = PathBuf::from(std::env::var_os("SystemRoot").unwrap())
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        let ok=std::process::Command::new(ps).creation_flags(0x08000000)
            .env("NL_LINK",link).env("NL_TARGET",target)
            .args(["-NoProfile","-NonInteractive","-Command","New-Item -ItemType Junction -Path $env:NL_LINK -Target $env:NL_TARGET -ErrorAction Stop | Out-Null"])
            .status().unwrap();
        assert!(ok.success());
    }
    #[test]
    fn local_root_junction_writes_to_resolved_directory() {
        let dir = sandbox();
        let link = dir.join("NorthlineData");
        let target = dir.join("真实目录");
        fs::create_dir(&target).unwrap();
        junction(&link, &target);
        let file = store(&link, NAME, SAMPLE).unwrap();
        assert_eq!(Path::new(&file), target.join("traces").join(NAME));
        assert_eq!(fs::read_to_string(&file).unwrap(), SAMPLE);
        assert_eq!(
            directory(&link).unwrap().path,
            target.join("traces").canonicalize().unwrap()
        );
        fs::remove_file(file).unwrap();
        fs::remove_dir(target.join("traces")).unwrap();
        fs::remove_dir(&target).unwrap();
        assert_eq!(store(&link, NAME, SAMPLE), Err("directory"));
        assert!(!target.exists());
        fs::remove_dir(link).unwrap();
        fs::remove_dir(dir).unwrap();
    }
    #[test]
    fn no_redirects_below_root() {
        let dir = sandbox();
        let target = dir.join("elsewhere");
        fs::create_dir(&target).unwrap();
        let traces = dir.join("traces");
        junction(&traces, &target);
        assert_eq!(store(&dir, NAME, SAMPLE), Err("reparse"));
        assert!(matches!(directory(&dir), Err("reparse")));
        assert!(!target.join(NAME).exists());
        fs::remove_dir(&traces).unwrap();
        fs::create_dir(&traces).unwrap();
        let leaf = traces.join(NAME);
        junction(&leaf, &target);
        assert_eq!(store(&dir, NAME, SAMPLE), Err("reparse"));
        fs::remove_dir(leaf).unwrap();
        fs::remove_dir(traces).unwrap();
        fs::remove_dir(target).unwrap();
        fs::remove_dir(dir).unwrap();
    }
    #[test]
    fn only_local_absolute_directories() {
        for p in [
            r"\\host\share\path",
            r"\\?\UNC\host\share\path",
            r"\\.\pipe\x",
            r"C:relative",
            "relative",
        ] {
            assert_eq!(local(Path::new(p)), Err("local"));
        }
        let dir = sandbox();
        let file = dir.join("NorthlineData");
        fs::write(&file, SAMPLE).unwrap();
        assert_eq!(store(&file, NAME, SAMPLE), Err("directory"));
        fs::remove_file(file).unwrap();
        fs::remove_dir(dir).unwrap();
    }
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
    fn ordinary_root_no_overwrite_or_unbounded_payload() {
        let dir = std::env::temp_dir().join(format!(
            "nl-perf-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        assert!(store(&dir, NAME, "{}").is_err());
        assert_eq!(store(&dir, NAME, &"x".repeat(LIMIT + 1)), Err("size"));
        assert!(!dir.exists());
        let json = r#"{"traceEvents":[{"ph":"X"}],"northlineMeta":{}}"#;
        let path = store(&dir, NAME, json).unwrap();
        assert_eq!(Path::new(&path), dir.join("traces").join(NAME));
        assert_eq!(store(&dir, NAME, json), Err("exists"));
        assert_eq!(fs::read_to_string(&path).unwrap(), json);
        fs::remove_file(path).unwrap();
        fs::remove_dir(dir.join("traces")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
