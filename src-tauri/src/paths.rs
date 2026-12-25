//! Read-only Windows discovery. Only the chosen directories are persisted.
use serde_json::{json, Value};
use std::{ffi::OsString,fs, os::windows::ffi::OsStringExt, path::{Path,PathBuf}, ptr::null_mut};
use windows_sys::Win32::{
 Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
 System::{Com::CoTaskMemFree, Diagnostics::ToolHelp::*, Registry::*, Threading::*},
 UI::Shell::{SHGetKnownFolderPath,FOLDERID_Documents}
};

pub fn home()->PathBuf{
    std::env::current_exe().expect("executable path").with_file_name("NorthlineData")
}
fn registry(key:HKEY,sub:&str,name:&str)->Option<PathBuf>{
    let wide=|s:&str| s.encode_utf16().chain([0]).collect::<Vec<_>>();
    let mut buf=vec![0u16;32768];
    let mut size=(buf.len()*2) as u32;
    let code=unsafe{RegGetValueW(key,wide(sub).as_ptr(),wide(name).as_ptr(),RRF_RT_REG_SZ|RRF_RT_REG_EXPAND_SZ,
        null_mut(),buf.as_mut_ptr().cast(),&mut size)};
    if code!=0||size<=2{return None}
    let value=String::from_utf16_lossy(&buf[..size as usize/2-1]);
    Some(PathBuf::from(value.trim_matches('"')))
}
fn documents()->Option<PathBuf>{
    let mut path=null_mut();
    unsafe{
        let hr=SHGetKnownFolderPath(&FOLDERID_Documents,0,null_mut(),&mut path);
        if path.is_null(){return None}
        let result=(hr>=0).then(||{
            let mut len=0;
            while *path.add(len)!=0{len+=1}
            PathBuf::from(OsString::from_wide(std::slice::from_raw_parts(path,len)))
        });
        CoTaskMemFree(path.cast());
        result
    }
}
// PROCESS_QUERY_LIMITED_INFORMATION only. No process memory or window access.
fn running_game()->Option<PathBuf>{
    unsafe{
        let list=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
        if list==INVALID_HANDLE_VALUE{return None}
        let mut result=None;
        let mut item:PROCESSENTRY32W=std::mem::zeroed();
        item.dwSize=std::mem::size_of_val(&item) as u32;
        let mut ok=Process32FirstW(list,&mut item);
        while ok!=0{
            let name=String::from_utf16_lossy(&item.szExeFile);
            if name.trim_end_matches('\0').eq_ignore_ascii_case("EscapeFromTarkov.exe"){
                let handle=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,0,item.th32ProcessID);
                if !handle.is_null(){
                    let mut buf=vec![0u16;32768];
                    let mut len=buf.len() as u32;
                    if QueryFullProcessImageNameW(handle,0,buf.as_mut_ptr(),&mut len)!=0{
                        result=PathBuf::from(OsString::from_wide(&buf[..len as usize])).parent().map(Path::to_owned);
                    }
                    CloseHandle(handle);
                    if result.is_some(){break}
                }
            }
            ok=Process32NextW(list,&mut item);
        }
        CloseHandle(list);
        result
    }
}

fn libraries(text:&str)->impl Iterator<Item=PathBuf>+'_{
    text.lines().filter_map(|line|{
        let mut parts=line.split('"');
        let key=parts.nth(1)?;
        if key!="path"&&key.parse::<u32>().is_err(){return None}
        let p=PathBuf::from(parts.nth(1)?.replace("\\\\","\\"));
        p.is_absolute().then_some(p)
    })
}
fn logs_under(base:&Path)->Option<PathBuf>{
    if base.file_name().is_some_and(|n| n.eq_ignore_ascii_case("logs"))&&base.is_dir(){
        return Some(base.to_owned())
    }
    ["Logs",r"build\Logs",r"EFT\Logs"].into_iter().map(|p|base.join(p)).find(|p|p.is_dir())
}
fn discover()->Vec<PathBuf>{
    let mut candidates=vec![];
    for root in [HKEY_LOCAL_MACHINE,HKEY_CURRENT_USER]{
        for prefix in [r"SOFTWARE",r"SOFTWARE\WOW6432Node"]{
            for key in [r"Microsoft\Windows\CurrentVersion\Uninstall\EscapeFromTarkov",
                r"Microsoft\Windows\CurrentVersion\Uninstall\Escape from Tarkov",
                r"Battlestate Games\EscapeFromTarkov",r"Battlestate Games\EFT"]{
                for field in ["InstallLocation","InstallPath"]{
                    if let Some(path)=registry(root,&format!(r"{prefix}\{key}"),field){
                        candidates.push(path)
                    }
                }
            }
        }
    }
    for steam in [registry(HKEY_CURRENT_USER,r"Software\Valve\Steam","SteamPath"),
        registry(HKEY_LOCAL_MACHINE,r"SOFTWARE\WOW6432Node\Valve\Steam","InstallPath"),
        registry(HKEY_LOCAL_MACHINE,r"SOFTWARE\Valve\Steam","InstallPath")].into_iter().flatten(){
        let text=fs::read_to_string(steam.join(r"steamapps\libraryfolders.vdf")).unwrap_or_default();
        for lib in std::iter::once(steam).chain(libraries(&text)){
            candidates.push(lib.join(r"steamapps\common\Escape from Tarkov"));
        }
    }
    let mut logs=vec![];
    for dir in candidates.iter().filter_map(|c|logs_under(c)){
        if !logs.contains(&dir){logs.push(dir)}
    }
    if logs.is_empty(){
        logs.extend(running_game().and_then(|p|logs_under(&p)))
    }
    logs
}

pub struct Paths{
    pub logs:Vec<PathBuf>,
    pub screens:PathBuf,
    user:Value,
}
impl Paths{
    pub fn load()->Self{
        let user=fs::read(home().join("paths.json")).ok().and_then(|b|serde_json::from_slice(&b).ok()).unwrap_or(json!({}));
        Self::resolve(user)
    }
    fn resolve(user:Value)->Self{
        let logs=user["logs"].as_str().map(|p|vec![PathBuf::from(p)]).unwrap_or_else(discover);
        let screens=user["screens"].as_str().map(PathBuf::from)
            .or_else(||documents().map(|p|p.join(r"Escape from Tarkov\Screenshots"))).unwrap_or_default();
        Self{logs,screens,user}
    }
    pub fn update(&mut self,field:&str,path:Option<PathBuf>)->Result<(),String>{
        if !matches!(field,"logs"|"screens"){return Err("未知路径".into())}
        let mut next=self.user.clone();
        if let Some(folder)=path{
            let dir=if field=="logs"{logs_under(&folder).ok_or("请选择游戏安装目录或 Logs 文件夹")?}else{folder};
            if !dir.is_dir(){return Err("目录不可用".into())}
            next[field]=json!(dir);
        }else{
            next[field]=Value::Null;
        }
        fs::write(home().join("paths.json"),next.to_string()).map_err(|_|"无法保存路径，请检查程序目录写入权限")?;
        *self=Self::resolve(next);
        Ok(())
    }
    pub fn info(&self)->Value{
        json!({"logs":self.logs,"screens":self.screens,"manualLogs":self.user["logs"].is_string(),
            "manualScreens":self.user["screens"].is_string(),"logsReady":self.logs.iter().any(|p|p.is_dir()),
            "screensReady":self.screens.is_dir()})
    }
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]
 fn steam_vdf(){
    let text="\"path\"\t\"X:\\\\DemoLibrary\"\n\"1\" \"Y:\\\\Example\"\n\"100\" \"22\"\n\"path\" \"relative\"";
    assert_eq!(libraries(text).collect::<Vec<_>>(),vec![PathBuf::from(r"X:\DemoLibrary"),PathBuf::from(r"Y:\Example")])
 }
 #[test]
 fn layouts(){
    let p=std::env::temp_dir().join(format!("northline-{}-layout",std::process::id()));
    let dir=p.join(r"build\Logs");
    fs::create_dir_all(&dir).unwrap();
    assert_eq!(logs_under(&p),Some(dir.clone()));
    assert_eq!(logs_under(&dir),Some(dir.clone()));
    assert_eq!(logs_under(&p.join("missing")),None);
    for path in [&dir,&p.join("build"),&p]{fs::remove_dir(path).unwrap()}
 }
}
