#[path="portable.rs"]
pub(crate) mod portable;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{sync::{Mutex,atomic::{AtomicBool,Ordering}},time::Duration};
use tauri::{ipc::Channel,Manager,WebviewWindow};
use tauri_plugin_updater::{Update,UpdaterExt};

#[derive(Default)]
pub struct Pending {
    portable: Mutex<Option<portable::Release>>,
    update: Mutex<Option<Update>>,
    busy: AtomicBool,
}
struct Guard<'a>(&'a AtomicBool);
impl Drop for Guard<'_> {
    fn drop(&mut self){self.0.store(false,Ordering::Release)}
}
impl Pending {
    fn acquire(&self)->Result<Guard<'_>,String>{
        if self.busy.swap(true,Ordering::AcqRel){return Err("更新操作进行中".into())}
        Ok(Guard(&self.busy))
    }
}

const CDN: &str = "https://dl.imsjj.xyz";
fn endpoint(url:&str)->bool{
    if url==format!("{CDN}/updater/latest.json"){return true}
    let Some(path)=url.strip_prefix("https://github.com/").and_then(|p|p.strip_suffix("/releases/latest/download/latest.json")) else{return false};
    let Some((owner,repo))=path.split_once('/') else{return false};
    if owner.eq_ignore_ascii_case("OWNER")||repo.eq_ignore_ascii_case("REPO")||
        ![owner,repo].iter().all(|s|!s.is_empty()&&s.bytes().all(|c|c.is_ascii_alphanumeric()||b"._-".contains(&c))){return false}
    true
}
fn configured(cfg:&Value)->bool{
    let Some(urls)=cfg["endpoints"].as_array() else{return false};
    if urls.is_empty() || !urls.iter().all(|v|v.as_str().is_some_and(endpoint)){return false}
    let Ok(bytes)=STANDARD.decode(cfg["pubkey"].as_str().unwrap_or("")) else{return false};
    let Ok(key)=std::str::from_utf8(&bytes) else{return false};
    key.starts_with("untrusted comment:") && key.lines().nth(1)
        .and_then(|line|STANDARD.decode(line).ok()).is_some_and(|v|v.len()==42&&v.starts_with(b"Ed"))
}
fn installed()->bool{
    std::env::current_exe().ok().and_then(|p|p.parent().map(|d|d.join("uninstall.exe").is_file())).unwrap_or(false)
}
fn ready(window:&WebviewWindow)->bool{
    window.label()=="main" && window.config().plugins.0.get("updater").is_some_and(configured)
}
#[tauri::command]
pub fn update_info(window:WebviewWindow)->Value{
    json!({"version":window.package_info().version.to_string(),"configured":ready(&window),"portable":!installed()})
}
#[tauri::command]
pub async fn check_update(window:WebviewWindow,state:tauri::State<'_,Pending>)->Result<Option<String>,String>{
    if !ready(&window){return Err("尚未配置发布源".into())}
    let _guard=state.acquire()?;
    if !installed(){
        *state.portable.lock().map_err(|_|"更新状态不可用")?=None;
        let update=portable::check(&window.package_info().version.to_string()).await.map_err(|_|"暂时无法检查更新")?;
        let version=update.as_ref().map(|r|r.version.clone());
        *state.portable.lock().map_err(|_|"更新状态不可用")?=update;
        return Ok(version)
    }
    let updater=window.updater_builder().timeout(Duration::from_secs(15)).build().map_err(|_|"发布源不可用")?;
    let update=updater.check().await.map_err(|_|"暂时无法检查更新")?;
    let version=update.as_ref().map(|u|u.version.clone());
    *state.update.lock().map_err(|_|"更新状态不可用")?=update;
    Ok(version)
}
#[tauri::command]
pub async fn install_update(window:WebviewWindow,state:tauri::State<'_,Pending>,version:String,progress:Channel<Value>)->Result<(),String>{
    if !ready(&window){return Err("尚未配置发布源".into())}
    let _guard=state.acquire()?;
    if !installed(){
        let r=state.portable.lock().map_err(|_|"更新状态不可用")?.take()
            .filter(|r|r.version==version).ok_or("请重新检查更新")?;
        let key=window.config().plugins.0["updater"]["pubkey"].as_str().ok_or("尚未配置发布源")?.to_owned();
        portable::install(r,key,progress).await.map_err(|_|"更新失败，请重新检查")?;
        window.app_handle().exit(0);
        return Ok(())
    }
    let mut update=state.update.lock().map_err(|_|"更新状态不可用")?.take()
        .filter(|u|u.version==version&&(u.download_url.as_str().starts_with(&format!("{CDN}/releases/")) || matches!(u.download_url.host_str(),Some("github.com"|"api.github.com"))&&u.download_url.scheme()=="https")&&!u.signature.is_empty())
        .ok_or("请重新检查更新")?;
    update.timeout=Some(Duration::from_secs(600));
    let mut bytes=0u64;
    let mut last=0;
    update.download_and_install(|chunk,total|{
        bytes+=chunk as u64;
        if bytes-last>=131072 || Some(bytes)==total || last==0{
            last=bytes;
            let _=progress.send(json!({"bytes":bytes,"total":total}));
        }
    },||{let _=progress.send(json!({"verifying":true}));}).await.map_err(|_|"更新失败，请重新检查".into())
}

#[cfg(test)]
mod tests {
 use super::*;
 #[test]
 fn placeholders_are_off(){
    let mut cfg=json!({"endpoints":["https://github.com/OWNER/REPO/releases/latest/download/latest.json"],"pubkey":""});
    assert!(!configured(&cfg));
    cfg["endpoints"][0]=json!("https://github.com/example/project/releases/latest/download/latest.json");
    assert!(!configured(&cfg));
    cfg["pubkey"]=json!(STANDARD.encode(format!("untrusted comment: test\n{}",STANDARD.encode([&b"Ed"[..],&[0;40]].concat()))));
    assert!(configured(&cfg));
    cfg["endpoints"][0]=json!("https://github.com/OWNER/REPO/releases/latest/download/latest.json");
    assert!(!configured(&cfg));
 }
 #[test]
 fn release_endpoints(){
    let cfg:Value=serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let u=&cfg["plugins"]["updater"];
    assert!(configured(u));
    assert_eq!(u["endpoints"][0],"https://dl.imsjj.xyz/updater/latest.json");
    assert!(!endpoint("http://dl.imsjj.xyz/updater/latest.json"));
    assert!(!endpoint("https://dl.imsjj.xyz.evil.example/updater/latest.json"));
 }
 #[test]
 fn update_jobs_are_serialized(){
    let state=Pending::default();
    let guard=state.acquire().unwrap();
    assert!(state.acquire().is_err());
    drop(guard);
    assert!(state.acquire().is_ok());
 }
}
