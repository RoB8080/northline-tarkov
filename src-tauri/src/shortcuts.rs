//! Per-user Shell links. Paths and targets never come from the webview.
use std::{
    ffi::OsString,
    fs, io,
    os::windows::{ffi::OsStringExt, fs::MetadataExt},
    path::{Path, PathBuf},
    sync::Mutex,
};
use windows::{
    core::{Interface, GUID, HSTRING},
    Win32::{Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT, System::Com::*, UI::Shell::*},
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
static SERIAL: Mutex<()> = Mutex::new(());
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Location {
    Desktop,
    Programs,
}
impl Location {
    fn folder(self) -> GUID {
        match self {
            Self::Desktop => FOLDERID_Desktop,
            Self::Programs => FOLDERID_Programs,
        }
    }
    fn directory(self) -> Result<PathBuf> {
        unsafe {
            let ptr = SHGetKnownFolderPath(&self.folder(), KF_FLAG_DEFAULT, None)?;
            let path = OsString::from_wide(ptr.as_wide());
            CoTaskMemFree(Some(ptr.0.cast()));
            Ok(path.into())
        }
    }
}
#[derive(serde::Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Missing,
    Created,
    Moved,
    Occupied,
    Unavailable,
}
#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    Save,
    Remove,
}
struct Apartment;
impl Apartment {
    fn enter() -> Result<Self> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
        Ok(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}
fn link() -> Result<IShellLinkW> {
    Ok(unsafe { CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)? })
}
fn text(buf: &[u16]) -> OsString {
    OsString::from_wide(&buf[..buf.iter().position(|c| *c == 0).unwrap_or(buf.len())])
}
fn load(file: &Path) -> Result<IShellLinkW> {
    let l = link()?;
    unsafe {
        l.cast::<IPersistFile>()?
            .Load(&HSTRING::from(file.as_os_str()), STGM_READ)?
    };
    Ok(l)
}
fn inspect(path: &Path, exe: &Path) -> Result<Status> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Status::Missing),
        Err(e) => return Err(e.into()),
        Ok(m) if !m.is_file() || m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 => {
            return Ok(Status::Occupied)
        }
        _ => {}
    }
    let Ok(l) = load(path) else {
        return Ok(Status::Occupied);
    };
    let mut buf = vec![0u16; 32768];
    unsafe {
        l.GetPath(&mut buf, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32)?;
    }
    let target = PathBuf::from(text(&buf));
    if target.as_os_str().eq_ignore_ascii_case(exe.as_os_str()) {
        return Ok(Status::Created);
    }
    unsafe {
        l.GetDescription(&mut buf)?;
    }
    if text(&buf) == "Northline"
        || target
            .file_name()
            .is_some_and(|n| n.eq_ignore_ascii_case("northline.exe"))
    {
        Ok(Status::Moved)
    } else {
        Ok(Status::Occupied)
    }
}
fn write_link(path: &Path, exe: &Path) -> Result<()> {
    let l = link()?;
    let target = HSTRING::from(exe.as_os_str());
    let cwd = HSTRING::from(exe.parent().ok_or("invalid executable")?.as_os_str());
    unsafe {
        l.SetPath(&target)?;
        l.SetWorkingDirectory(&cwd)?;
        l.SetIconLocation(&target, 0)?;
        l.SetDescription(windows::core::w!("Northline"))?;
        l.cast::<IPersistFile>()?
            .Save(&HSTRING::from(path.as_os_str()), true)?;
    }
    Ok(())
}
fn manage(dir: &Path, exe: &Path, action: Option<Change>) -> Result<Status> {
    if !dir.is_absolute() || !exe.is_absolute() {
        return Err("absolute path required".into());
    }
    let file = dir.join("Northline.lnk");
    let before = inspect(&file, exe)?;
    match action {
        None => return Ok(before),
        _ if before == Status::Occupied => return Err("name occupied".into()),
        Some(Change::Remove) if before != Status::Missing => fs::remove_file(&file)?,
        Some(Change::Save) => {
            let temp = dir.join(format!("Northline-{:?}.lnk", unsafe { CoCreateGuid()? }));
            let result = write_link(&temp, exe).and_then(|_| {
                if inspect(&temp, exe)? != Status::Created || inspect(&file, exe)? != before {
                    return Err("shortcut changed".into());
                }
                fs::rename(&temp, &file)?;
                Ok(())
            });
            if result.is_err() {
                let _ = fs::remove_file(&temp);
            }
            result?;
        }
        _ => {}
    }
    inspect(&file, exe)
}
// A dedicated STA avoids changing the apartment of an async worker.
async fn run<T: Send + 'static>(
    window: tauri::WebviewWindow,
    job: impl FnOnce(&Path) -> Result<T> + Send + 'static,
) -> std::result::Result<T, String> {
    if window.label() != "main" {
        return Err("denied".into());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .spawn(move || {
            let execute = || -> Result<T> {
                let _guard = SERIAL.lock().map_err(|_| "busy")?;
                let _apt = Apartment::enter()?;
                job(&std::env::current_exe()?)
            };
            let _ = tx.send(execute().map_err(|_| "shortcut error".to_string()));
        })
        .map_err(|_| "worker unavailable")?;
    rx.await.map_err(|_| "worker unavailable".to_owned())?
}
#[tauri::command]
pub async fn shortcut_status(
    window: tauri::WebviewWindow,
) -> std::result::Result<[Status; 2], String> {
    run(window, |exe| {
        Ok([Location::Desktop, Location::Programs].map(|loc| {
            loc.directory()
                .and_then(|dir| manage(&dir, exe, None))
                .unwrap_or(Status::Unavailable)
        }))
    })
    .await
}
#[tauri::command]
pub async fn shortcut_change(
    window: tauri::WebviewWindow,
    location: Location,
    change: Change,
) -> std::result::Result<Status, String> {
    run(window, move |exe| {
        manage(&location.directory()?, exe, Some(change))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_user_locations() {
        assert_eq!(Location::Desktop.folder(), FOLDERID_Desktop);
        assert_eq!(Location::Programs.folder(), FOLDERID_Programs);
        assert!(serde_json::from_str::<Location>("\"../other\"").is_err());
        assert!(manage(Path::new("."), Path::new("app.exe"), None).is_err());
    }
    #[test]
    fn isolated_shell_link_lifecycle() -> Result<()> {
        let _apt = Apartment::enter()?;
        let dir = std::env::temp_dir().join(format!("NL 测试 {:?}", unsafe { CoCreateGuid()? }));
        fs::create_dir(&dir)?;
        let file = dir.join("Northline.lnk");
        let exe = dir.join("Northline.exe");
        let moved = dir.join("新 Northline.exe");
        for p in [&exe, &moved] {
            fs::write(p, b"fixture")?;
        }
        assert_eq!(manage(&dir, &exe, None)?, Status::Missing);
        assert_eq!(manage(&dir, &exe, Some(Change::Save))?, Status::Created);
        {
            let l = load(&file)?;
            let mut buf = vec![0; 32768];
            let mut index = -1;
            unsafe {
                l.GetWorkingDirectory(&mut buf)?;
            }
            assert_eq!(PathBuf::from(text(&buf)), dir);
            unsafe {
                l.GetIconLocation(&mut buf, &mut index)?;
            }
            assert_eq!(PathBuf::from(text(&buf)), exe);
            assert_eq!(index, 0);
        }
        fs::remove_file(&exe)?;
        assert_eq!(manage(&dir, &moved, None)?, Status::Moved);
        assert_eq!(manage(&dir, &moved, Some(Change::Save))?, Status::Created);
        assert_eq!(manage(&dir, &moved, Some(Change::Remove))?, Status::Missing);
        fs::write(&file, b"other")?;
        for act in [Change::Save, Change::Remove] {
            assert!(manage(&dir, &moved, Some(act)).is_err());
        }
        assert_eq!(fs::read(file)?, b"other");
        fs::remove_dir_all(&dir)?;
        Ok(())
    }
}
