use crate::{monitor::Watch,paths::{Paths,home}};
use serde_json::{json,Value};
use std::{path::PathBuf, sync::{Arc,Mutex,atomic::{AtomicUsize,Ordering}},time::Duration,fs};
use tauri::{Manager,WebviewWindowBuilder};

struct MonitorState{
    paths:Paths,
    watch:Watch,
}
impl MonitorState{
    fn new(paths:Paths)->Self{
        let watch=Watch::new(paths.logs.clone(),paths.screens.clone());
        Self{paths,watch}
    }
}
type Shared=Arc<Mutex<MonitorState>>;

#[tauri::command]
fn path_settings(state:tauri::State<'_,Shared>)->Result<Value,String>{
    Ok(state.lock().map_err(|_|"monitor unavailable")?.paths.info())
}
#[tauri::command]
async fn change_path(state:tauri::State<'_,Shared>,window:tauri::WebviewWindow,field:String,automatic:bool)->Result<Value,String>{
    if !matches!(field.as_str(),"logs"|"screens"){return Err("未知路径".into())}
    let dir=if automatic{None}else{
        let title=if field=="logs"{"选择游戏安装目录或 Logs 文件夹"}else{"选择 Escape from Tarkov 截图目录"};
        let choice=tauri::async_runtime::spawn_blocking(move||rfd::FileDialog::new().set_parent(&window).set_title(title).pick_folder())
            .await.map_err(|_|"目录选择失败")?;
        if choice.is_none(){return path_settings(state)}
        choice
    };
    let mut guard=state.lock().map_err(|_|"monitor unavailable")?;
    guard.paths.update(&field,dir)?;
    guard.watch=Watch::new(guard.paths.logs.clone(),guard.paths.screens.clone());
    Ok(guard.paths.info())
}

#[link(name="user32")]
extern "system" {
 fn ShowWindow(hwnd:*mut std::ffi::c_void,cmd:i32)->i32;
}

#[tauri::command]
async fn observe(state: tauri::State<'_, Shared>) -> Result<Value, String> {
    let shared=state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || observe_once(&shared))
        .await.map_err(|e|e.to_string())?
}
fn observe_once(shared:&Shared)->Result<Value,String>{
    let mut guard=shared.lock().map_err(|_|"monitor unavailable")?;
    let w=&mut guard.watch;
    w.poll(true);
    let s = &w.session;
    let phase = if s.active {
        "战局中"
    } else if !s.scene.is_empty() {
        "载入中"
    } else {
        "待机"
    };
    Ok(
        json!({"mapId":crate::monitor::region(&s.scene),"scene":s.scene,"phase":phase,"session":s.start,"position":w.position,"capturedAt":w.captured_ms(),"message":w.status}),
    )
}

#[tauri::command]
fn raid_clock(state: tauri::State<'_, Shared>) -> Result<Value, String> {
    let mut guard=state.lock().map_err(|_| "monitor unavailable")?;
    let w=&mut guard.watch;
    w.poll(false);
    Ok(json!(w.clock))
}

type Missions = Arc<Mutex<crate::missions::Scanner>>;

#[tauri::command]
async fn mission_progress(state: tauri::State<'_,Shared>, scanner: tauri::State<'_,Missions>,
    mode: String, force: bool) -> Result<Value,String> {
    if !matches!(mode.as_str(),"regular"|"pve"|"pvp-season") {return Err("invalid mode".into())}
    let roots=state.lock().map_err(|_|"monitor unavailable")?.paths.logs.clone();
    let scanner=scanner.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if mode=="pve" {
            if let Some(path)=std::env::var_os("NORTHLINE_PROGRESS_FILE") {
                return development_progress(PathBuf::from(path));
            }
        }
        let roots=if roots.is_empty() {Paths::load().logs} else {roots};
        let mut scanner=scanner.lock().map_err(|_|"scanner unavailable")?;
        Ok(scanner.scan(&roots,&mode,force))
    }).await.map_err(|_|"scan failed")?
}

fn development_progress(path: PathBuf) -> Result<Value, String> {
    let raw = std::fs::read(path).map_err(|_| "progress unavailable")?;
    let p: Value = serde_json::from_slice(&raw).map_err(|_| "invalid progress")?;
    if p["game_mode"] != "pve" || p["enabled"] != true || !p["active_task_ids"].is_array()
        || !p["direct_completed_task_ids"].is_array()
    {
        return Err("no verified PvE snapshot".into());
    }
    Ok(json!({
        "active": p["active_task_ids"],
        "done": p["direct_completed_task_ids"],
        "at": p["generated_at"],
        "objectives": p["completed_objective_ids"].as_array().cloned().unwrap_or_default()
    }))
}


// Only the latest WebView subscription survives a reload. Never navigate or focus the window.
static SUBSCRIPTION:[AtomicUsize;2]=[AtomicUsize::new(0),AtomicUsize::new(0)];
#[tauri::command]
fn subscribe_clock(window:tauri::WebviewWindow,state:tauri::State<'_,Shared>,channel:tauri::ipc::Channel<Value>){
    let state=Arc::downgrade(state.inner());
    let sub=&SUBSCRIPTION[usize::from(window.label()=="minimap")];
    let id=sub.fetch_add(1,Ordering::Relaxed)+1;
    std::thread::spawn(move||{
        let mut last=None;
        let mut sent=std::time::Instant::now();
        while sub.load(Ordering::Relaxed)==id {
            let Some(shared)=state.upgrade() else { break };
            let changed={
                let Ok(mut guard)=shared.lock() else {break};
                let watch=&mut guard.watch;
                watch.poll(false);
                // A quiet raid is normal. Heartbeats distinguish it from a dead IPC stream.
                if last.as_ref()==Some(&watch.clock)&&sent.elapsed()<Duration::from_secs(3){None}else{
                    sent=std::time::Instant::now();
                    last=Some(watch.clock.clone());
                    Some(json!(watch.clock))
                }
            };
            if let Some(rows)=changed {
                if channel.send(rows).is_err(){break}
            }
            drop(shared);
            std::thread::sleep(Duration::from_millis(800));
        }
    });
}

pub(crate) fn visible_on([x,y,w,h]:[i32;4], [mx,my,mw,mh]:[i32;4])->bool{
    w>=480 && h>=320 && w<=16384 && h<=16384 &&
    x.saturating_add(w)>=mx+120 && x<=mx+mw-120 && y>=my && y<=my+mh-64
}

fn restore(window:&tauri::WebviewWindow)->tauri::Result<()>{
    let file=home().join("window.json");
    let rect=fs::read(&file).ok().and_then(|b|serde_json::from_slice::<[i32;4]>(&b).ok());
    if let Some(r @ [x,y,w,h])=rect{
        if window.available_monitors()?.iter().any(|m|{
            let a=m.position();let b=m.size();
            visible_on(r,[a.x,a.y,b.width as i32,b.height as i32])
        }){
            window.set_position(tauri::PhysicalPosition::new(x,y))?;
            window.set_size(tauri::PhysicalSize::new(w as u32,h as u32))?;
        }
    }
    unsafe {ShowWindow(window.hwnd()?.0 as _,4);} // SW_SHOWNOACTIVATE, once on launch only.
    Ok(())
}
#[derive(Default)]
struct Mirror{snapshot:Option<Value>,sink:Option<tauri::ipc::Channel<Value>>}
#[tauri::command]
fn publish_map(window:tauri::WebviewWindow,state:tauri::State<'_,Mutex<Mirror>>,frame:Value){
 if window.label()!="main"{return}
 if let Ok(mut m)=state.lock(){
  if let Some(c)=&m.sink{let _=c.send(frame.clone());}
  m.snapshot=Some(frame);
 }
}
#[tauri::command]
fn listen_map(window:tauri::WebviewWindow,state:tauri::State<'_,Mutex<Mirror>>,sink:tauri::ipc::Channel<Value>){
 if window.label()!="minimap"{return}
 if let Ok(mut m)=state.lock(){
    if let Some(f)=&m.snapshot{let _=sink.send(f.clone());}
    m.sink=Some(sink);
 }
}
use std::sync::atomic::AtomicBool;
static TO_TRAY:AtomicBool=AtomicBool::new(false);

#[tauri::command]
fn close_preference(enabled:Option<bool>)->Result<bool,String>{
    if let Some(value)=enabled {
        fs::write(home().join("close-to-tray.json"),value.to_string())
            .map_err(|_|"Cannot save preference".to_owned())?;
        TO_TRAY.store(value,Ordering::Release);
    }
    Ok(TO_TRAY.load(Ordering::Acquire))
}

fn keep_listening(preference:bool, hidden:bool)->bool { preference && hidden }

fn close_main(app:&tauri::AppHandle, hwnd:isize, to_tray:bool)->bool{
    use windows_sys::Win32::{Foundation::RECT,UI::WindowsAndMessaging::{GetWindowRect,GetClientRect,IsWindowVisible,IsIconic,SW_HIDE}};
    // On the window thread: avoid dispatching synchronous Tauri size requests
    // back through the event loop. Hide before doing any filesystem work.
    let h=hwnd as *mut std::ffi::c_void;
    let mut pos=RECT::default();
    let mut size=RECT::default();
    let (valid,hidden)=unsafe{
        let valid=IsIconic(h)==0 && GetWindowRect(h,&mut pos)!=0 && GetClientRect(h,&mut size)!=0;
        ShowWindow(h,SW_HIDE);
        (valid,IsWindowVisible(h)==0)
    };
    if valid {
        let rect=[pos.left,pos.top,size.right-size.left,size.bottom-size.top];
        if let Err(e)=fs::write(home().join("window.json"),json!(rect).to_string()){
            eprintln!("Window position not saved: {:?}",e.kind());
        }
    }
    let stay=keep_listening(to_tray,hidden);
    if !stay {app.exit(0)}
    stay
}

#[test]
fn close_defaults_to_exit_and_failed_hide_exits(){
    for tray in [false,true] {
        assert!(!keep_listening(tray,false));
        assert_eq!(keep_listening(tray,true),tray);
    }
}
fn tray(app:&tauri::App)->tauri::Result<()>{
 use tauri::{menu::MenuBuilder,tray::{TrayIconBuilder,TrayIconEvent,MouseButton,MouseButtonState}};
 let menu=MenuBuilder::new(app).text("main","显示主窗口").text("radar","显示 / 隐藏小地图").separator().text("exit",format!("退出 {}",app.package_info().name)).build()?;
 fn bring(app:&tauri::AppHandle){
   if let Some(w)=app.get_webview_window("main"){let _=w.unminimize();let _=w.show();let _=w.set_focus();}
 }
 let mut icon=TrayIconBuilder::new().menu(&menu).tooltip(&app.package_info().name).show_menu_on_left_click(false);
 if let Some(i)=app.default_window_icon(){icon=icon.icon(i.clone())}
 icon.on_menu_event(|app,e|match e.id.as_ref(){
   "main"=>bring(app),
   "radar"=>if let Some(w)=app.get_webview_window("minimap"){let _=crate::overlay::overlay_mode(w,app.state(),"hide".into());},
   "exit"=>{if let Some(w)=app.get_webview_window("main").and_then(|w|w.hwnd().ok()){close_main(app,w.0 as isize,false);}else{app.exit(0)}},_=>{}
 }).on_tray_icon_event(|t,e|if matches!(e,TrayIconEvent::Click{button:MouseButton::Left,button_state:MouseButtonState::Up,..}){bring(t.app_handle())}).build(app)?;
 Ok(())
}
pub fn launch(){
    let result=tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(crate::updates::Pending::default())
        .manage(Missions::default())
        .manage(Arc::new(Mutex::new(MonitorState::new(Paths::load()))))
        .manage(Mutex::new(Mirror::default()))
        .invoke_handler({
            let commands: Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync> = Box::new(tauri::generate_handler![crate::browser::open_inapp_browser,crate::browser::browser_control,crate::prices::item_prices,crate::perf::save_perf_trace,crate::perf::open_traces_dir,crate::feedback::feedback_enabled,crate::feedback::feedback_submit,crate::packs::pool::data_status,crate::packs::pool::data_check,crate::packs::pool::data_get,crate::packs::pack_list,crate::packs::pack_check,crate::packs::pack_clean,crate::packs::pack_import,crate::packs::pack_get,crate::packs::pack_cancel,crate::packs::pack_delete,crate::packs::pack_folder,crate::pin_export::qa_enabled,crate::pin_export::export_pins,close_preference,crate::credits::open_credit,crate::credits::wiki_api,crate::credits::document_icon,crate::credits::boss_portrait,crate::updates::update_info,crate::updates::check_update,crate::updates::install_update,publish_map,listen_map,crate::displays::displays,observe,mission_progress,raid_clock,subscribe_clock,path_settings,change_path,
            crate::overlay::overlay_connect,crate::overlay::overlay_mode,
            crate::overlay::overlay_config,crate::overlay::overlay_drag,crate::overlay::overlay_record]);
            move |invoke| crate::browser::permitted(invoke.message.webview_ref().label(),invoke.message.command()) && commands(invoke)
        })
        .setup(|app|{
            let cache=home().join("WebView2");
            fs::create_dir_all(&cache)?;
            let window=WebviewWindowBuilder::from_config(app,&app.config().app.windows[0])?;
            #[cfg(feature="custom-protocol")]
            let window=window.on_web_resource_request(crate::map_assets::serve);
            let window=window
                .data_directory(cache.clone()).build()?;
            let mini=WebviewWindowBuilder::new(app,"minimap",tauri::WebviewUrl::App("index.html".into()));
            #[cfg(feature="custom-protocol")]
            let mini=mini.on_web_resource_request(crate::map_assets::serve);
            let mini=mini
                .initialization_script("window.__NORTHLINE_MINIMAP__=true;")
                .title(format!("{} Radar", app.package_info().name)).data_directory(cache).inner_size(360.,360.)
                .visible(false).focused(false).decorations(false).transparent(true)
                .always_on_top(true).skip_taskbar(true).shadow(false).build()?;
            if let Some(icon)=app.default_window_icon(){
                window.set_icon(icon.clone())?;
                mini.set_icon(icon.clone())?;
            }
            mini.set_ignore_cursor_events(true)?;
            crate::overlay::init(&mini)?;
            tray(app)?;
            restore(&window)?;
            let pref=fs::read(home().join("close-to-tray.json")).ok()
                .and_then(|v|serde_json::from_slice::<bool>(&v).ok()).unwrap_or(false);
            TO_TRAY.store(pref,Ordering::Release);
            let handle=app.handle().clone();
            let hwnd=window.hwnd()?.0 as isize;
            window.on_window_event(move|e|if let tauri::WindowEvent::CloseRequested{api,..}=e{
                if close_main(&handle,hwnd,TO_TRAY.load(Ordering::Acquire)){api.prevent_close();}
            });
            let shared=app.state::<Shared>().inner().clone();
            std::thread::spawn(move||{
                let mut ids=vec![];
                for n in 0u64..{
                    if n%8==0{ids=crate::displays::games()}
                    let screens=crate::displays::snapshot(&ids);
                    let has_clock=mini.state::<Mutex<Mirror>>().lock().is_ok_and(|m|m.snapshot.as_ref().is_some_and(|f|f["clock"].is_object()));
                    let raid=has_clock&&shared.lock().is_ok_and(|s|s.watch.session.active);
                    let w=mini.clone();
                    if mini.run_on_main_thread(move||crate::overlay::refresh(&w,screens,raid)).is_err(){break}
                    std::thread::sleep(Duration::from_millis(300));
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(e)=result {eprintln!("Northline startup: {e}");}
}

#[test]
fn reject_unreachable_saved_windows(){
    let left=[-2560,0,2560,1440];
    assert!(visible_on([-2080,40,1250,850],left));
    assert!(!visible_on([-2080,40,1250,850],[0,0,1920,1080]));
    assert!(!visible_on([-32000,-32000,1250,850],left));
}
