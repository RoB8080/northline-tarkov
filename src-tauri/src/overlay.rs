use crate::{hotkeys::{Hotkeys, Keys}, paths::home};
use serde_json::{json, Value};
use std::{fs, path::Path, sync::Mutex};
use tauri::{Manager, WebviewWindow as Window};
use windows_sys::Win32::{
    Foundation::{HWND, RECT, POINT, SetLastError, GetLastError},
    
    UI::{Input::KeyboardAndMouse::ReleaseCapture, WindowsAndMessaging::*},
};

type Bounds = [i32;4];
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Mode { Normal, Mini, Edit, Hidden }
use Mode::*;

impl Mode {
    fn next(self, action:&str) -> Result<Self,String> {
        Ok(match action {
            "normal"=>Normal, "mini"=>Mini,
            "hide"=>if self==Hidden { Mini } else { Hidden },
            "lock"=>if self==Mini { Edit } else if self==Edit { Mini } else { self },
            _=>return Err("未知窗口操作".into()),
        })
    }
    fn name(self)->&'static str {
        match self { Normal=>"normal",Mini=>"mini",Edit=>"edit",Hidden=>"hidden" }
    }
    fn slot(self)->usize { match self {Normal=>0, _=>1} }
    fn style(self, old:u32)->u32 {
        let clean=old & !(WS_EX_TRANSPARENT|WS_EX_NOACTIVATE|WS_EX_LAYERED);
        match self {
            Mini=>clean|WS_EX_LAYERED|WS_EX_TRANSPARENT|WS_EX_NOACTIVATE,
            Edit=>clean|WS_EX_LAYERED,
            _=>clean,
        }
    }
}

#[derive(Clone,Debug,PartialEq)]
struct Config {
    rects:[Option<Bounds>;3],
    monitor:String,automatic:bool,enabled:bool,
    opacity:[u8;2],
    keys:Keys,
    screenshot:String, camera:String, cut:String, dock:String, zoom:u16,
}
impl Default for Config {
    fn default()->Self {
        Self{rects:[None;3],monitor:String::new(),automatic:true,enabled:false,opacity:[82,94],keys:["Alt+M".into(),"Alt+L".into(),"Alt+Equal".into(),"Alt+Minus".into()],
            screenshot:"PrintScreen".into(),camera:"north".into(),cut:"C".into(),dock:"left".into(),zoom:150}
    }
}
impl Config {
    fn load(file:&Path)->Self {
        let mut cfg=Self::default();
        if let Ok(raw)=fs::read(file) {
            if let Ok(value)=serde_json::from_slice::<Value>(&raw) {
                cfg.monitor=value["monitor"].as_str().unwrap_or("").into();
                cfg.automatic=value["automatic"].as_bool().unwrap_or(true);
                cfg.enabled=value["enabled"].as_bool().unwrap_or(false);
                cfg.rects=serde_json::from_value(value["rects"].clone()).unwrap_or_default();
                if let Ok(opacity)=serde_json::from_value::<[u8;2]>(value["opacity"].clone()){
                    if valid_alpha(opacity){cfg.opacity=opacity}
                }
                let mut keys=cfg.keys.clone();
                if let Ok(saved)=serde_json::from_value::<Keys>(value["keys"].clone()){
                    keys=saved;
                } else if let Ok(old)=serde_json::from_value::<Vec<String>>(value["keys"].clone()){
                    // Old index 0 switched window sizes. Keep explicit visibility and lock bindings.
                    if matches!(old.len(),3|5){keys[..old.len()-1].clone_from_slice(&old[1..]);}
                }
                if crate::hotkeys::validate(&keys).is_ok(){cfg.keys=keys}
                if let Some(v)=value["screenshot"].as_str().filter(|s|valid_key(s,&cfg.keys)){cfg.screenshot=v.into()}
                if let Some(v)=value["camera"].as_str().filter(|s|matches!(*s,"north"|"heading")){cfg.camera=v.into()}
                if let Some(v)=value["cut"].as_str().filter(|s|matches!(*s,"A"|"B"|"C")){cfg.cut=v.into()}
                if let Some(v)=value["dock"].as_str().filter(|s|matches!(*s,"left"|"center"|"right")){cfg.dock=v.into()}
                if let Some(v)=value["zoom"].as_u64().filter(|v|(40..=800).contains(v)){cfg.zoom=v as u16}
            }
        }
        cfg
    }
    fn save(&self,file:&Path)->Result<(),String>{
        let temp=file.with_extension("tmp");
        let data=json!({"monitor":self.monitor,"automatic":self.automatic,"enabled":self.enabled,"rects":self.rects,"opacity":self.opacity,"keys":self.keys,
            "screenshot":self.screenshot,"camera":self.camera,"cut":self.cut,"dock":self.dock,"zoom":self.zoom});
        fs::write(&temp,data.to_string()).and_then(|_|fs::rename(temp,file))
            .map_err(|e|format!("浮窗设置未保存 {e}"))
    }
    fn alpha(&self,_mode:Mode)->u8{
        let pct=self.opacity[0];
        ((pct as u16*255+50)/100) as u8
    }
}
fn valid_alpha(a:[u8;2])->bool { a.into_iter().all(|p|(45..=100).contains(&p)) }

fn valid_key(key:&str,keys:&Keys)->bool {
    key.is_empty() || !key.trim().is_empty() && key.len()<=128 && !crate::hotkeys::conflicts(key,keys)
}
fn dock_rect(side:&str,[x,y,w,h]:Bounds,saved:Option<Bounds>)->Bounds{
    let [_,_,a,b]=saved.unwrap_or([0,0,360,360]);
    let a=a.clamp(240,(w-48).max(240));
    let b=b.clamp(200,(h-48).max(200));
    [x+match side{"right"=>w-a-24,"center"=>(w-a)/2,_=>24},y+24,a,b]
}
fn zoom_step(range:u16,closer:bool)->u16{
    (if closer{range*4/5}else{range*5/4}).clamp(40,800)
}
#[cfg(test)]
fn default_rect(mode:Mode,[x,y,w,h]:Bounds)->Bounds{
    match mode {
        Mini|Edit=>dock_rect("left",[x,y,w,h],None),

        _=>[x+32,y+32,1280.min(w),800.min(h)]
    }
}
fn on_screen([x,y,w,h]:Bounds,[l,t,m,n]:Bounds)->bool{
    (240..=16384).contains(&w)&&(200..=16384).contains(&h)
        && x.saturating_add(w)>l+120&&x<l+m-120&&y>=t&&y<t+n-50
}
fn handle(window:&Window)->Result<HWND,String>{window.hwnd().map(|h|h.0 as HWND).map_err(|e|e.to_string())}
fn bounds(hwnd:HWND)->Option<Bounds>{
    unsafe{
        if IsIconic(hwnd)!=0||IsZoomed(hwnd)!=0{return None}
        let mut r:RECT=std::mem::zeroed();
        if GetWindowRect(hwnd,&mut r)==0{return None}
        Some([r.left,r.top,r.right-r.left,r.bottom-r.top])
    }
}

fn set_style(hwnd:HWND,mode:Mode,alpha:u8)->Result<(),String>{
    unsafe{
        let old=GetWindowLongPtrW(hwnd,GWL_EXSTYLE) as u32;
        let flags=mode.style(old);
        SetLastError(0);
        if SetWindowLongPtrW(hwnd,GWL_EXSTYLE,flags as isize)==0&&GetLastError()!=0{
            return Err(std::io::Error::last_os_error().to_string())
        }
        if flags&WS_EX_LAYERED!=0&&SetLayeredWindowAttributes(hwnd,0,alpha,LWA_ALPHA)==0{
            return Err(std::io::Error::last_os_error().to_string())
        }
    }
    Ok(())
}

struct Hud {
    cfg:Config,
    mode:Mode,
    keys:Hotkeys,
    failed:Option<String>,
    previous:Option<(isize,u32)>,
    recording:Option<std::time::Instant>,
    events:[Option<tauri::ipc::Channel<Value>>;2],
    screens:crate::displays::Screens, raid:bool,shown:Option<(Mode,Bounds)>,
}
impl Hud {
    fn state(&self)->Value{
        json!({"shown":self.shown.is_some(),"automatic":self.cfg.automatic,"monitor":self.cfg.monitor,"enabled":self.cfg.enabled,"mode":self.mode.name(),"opacity":self.cfg.opacity,"keys":self.cfg.keys,"error":self.failed,
            "screenshot":self.cfg.screenshot,"camera":self.cfg.camera,"dock":self.cfg.dock,"cut":self.cfg.cut,"zoom":self.cfg.zoom})
    }
    fn publish(&self){
        for c in self.events.iter().flatten(){let _=c.send(self.state());}
    }
    fn remember(&mut self,hwnd:HWND){
        if self.shown.is_some(){
            if let Some(r)=bounds(hwnd){self.cfg.rects[self.mode.slot()]=Some(r)}
        }
    }
    fn focus(&mut self,hwnd:HWND,target:Mode){
        unsafe{
            let fg=GetForegroundWindow();
            if matches!(target,Edit|Normal){
                if !fg.is_null()&&fg!=hwnd{
                    let mut pid=0;
                    GetWindowThreadProcessId(fg,&mut pid);
                    if pid!=0&&pid!=std::process::id(){self.previous=Some((fg as isize,pid))}
                }
                SetForegroundWindow(hwnd);
            }else if let Some((raw,expected))=self.previous.take(){
                let prev=raw as HWND;
                let mut pid=0;
                GetWindowThreadProcessId(prev,&mut pid);
                if fg==hwnd && pid==expected && IsWindowVisible(prev)!=0 && IsIconic(prev)==0 {
                    SetForegroundWindow(prev);
                }
            }
        }
    }
    fn place(&mut self,win:&Window,hwnd:HWND,target:Mode,rect:Bounds)->Result<(),String>{
        if target==Hidden{
            self.focus(hwnd,Hidden);
            unsafe{ShowWindow(hwnd,SW_HIDE);}
            return Ok(())
        }
        let normal=target==Normal;
        let mini=matches!(target,Mini|Edit);
        if unsafe {IsZoomed(hwnd)!=0||IsIconic(hwnd)!=0} {
            unsafe{ShowWindow(hwnd,SW_SHOWNOACTIVATE);}
        }
        let min=if mini{tauri::PhysicalSize::new(300u32,240u32)}else{tauri::PhysicalSize::new(960,600)};
        if target==Mini {self.focus(hwnd,Mini)}
        // Keep Tao's stored flags consistent with native styles across DPI and resize events.
        win.set_focusable(target!=Mini).map_err(|e|e.to_string())?;
        win.set_ignore_cursor_events(target==Mini).map_err(|e|e.to_string())?;
        win.set_min_size(Some(min)).map_err(|e|e.to_string())?;
        win.set_decorations(normal).map_err(|e|e.to_string())?;
        win.set_always_on_top(!normal).map_err(|e|e.to_string())?;
        let _=win.set_shadow(normal);
        set_style(hwnd,target,self.cfg.alpha(target))?;
        let [x,y,w,h]=rect;
        let order=if normal{HWND_NOTOPMOST}else{HWND_TOPMOST};
        if unsafe{SetWindowPos(hwnd,order,x,y,w,h,SWP_NOACTIVATE|SWP_FRAMECHANGED|SWP_SHOWWINDOW)}==0{
            return Err(std::io::Error::last_os_error().to_string())
        }
        if target!=Mini{self.focus(hwnd,target)}
        Ok(())
    }
    fn render(&mut self,win:&Window)->Result<(),String>{
        let hwnd=handle(win)?;
        let area=self.screens.work(&self.cfg.monitor);
        if !show(self.mode,self.cfg.enabled,self.cfg.automatic,self.screens.game,self.raid)||area[2]<=0 {
            if self.shown.is_some(){self.remember(hwnd);self.place(win,hwnd,Hidden,area)?;self.shown=None;self.publish();}
            return Ok(())
        }
        let mode=self.mode;
        if self.shown==Some((mode,area)){return Ok(())}
        let saved=self.cfg.rects[mode.slot()];
        let rect={saved.filter(|r|on_screen(*r,area)&&r[0]>=area[0]&&r[0]+r[2]<=area[0]+area[2]&&r[1]+r[3]<=area[1]+area[3])
               .unwrap_or_else(||dock_rect(&self.cfg.dock,area,saved))};
        self.place(win,hwnd,mode,rect)?;
        self.shown=Some((mode,area));
        self.publish();
        Ok(())
    }
    fn change(&mut self,win:&Window,action:&str)->Result<(),String>{
        let next=match action{
          "normal"|"off"=>Hidden,
          "lock" if self.mode==Hidden=>Edit,
          _=>self.mode.next(action)?
        };
        self.remember(handle(win)?);
        self.mode=next;self.cfg.enabled=next!=Hidden;
        self.render(win)?;
        self.publish();
        self.cfg.save(&home().join("overlay.json"))
    }
}
fn show(mode:Mode,enabled:bool,auto:bool,front:bool,raid:bool)->bool{
    enabled&&mode!=Hidden&&mode!=Normal&&(mode==Edit||!auto||(front&&raid))
}
#[test]
fn foreground_gate(){
 for front in [false,true]{for raid in [false,true]{
  assert_eq!(show(Mini,true,true,front,raid),front&&raid);
  assert!(show(Edit,true,true,front,raid));assert!(show(Mini,true,false,front,raid));
  assert!(!show(Mini,false,false,front,raid));
 }}
}
pub(crate) struct Overlay(Mutex<Hud>);
pub fn init(win:&Window)->Result<(),Box<dyn std::error::Error>>{
    let cfg=Config::load(&home().join("overlay.json"));
    let keys=Hotkeys::start(win.clone());
    let failed=keys.apply(&cfg.keys).err();
    let mode=if cfg.enabled{Mini}else{Hidden};
    win.manage(Overlay(Mutex::new(Hud{cfg,mode,keys,failed,previous:None,recording:None,events:[None,None],
        raid:false,shown:None,screens:crate::displays::snapshot(&[])})));
    let window=win.clone();
    win.on_window_event(move|event|{
        if let tauri::WindowEvent::CloseRequested{api,..}=event{
            api.prevent_close();
            if let Ok(mut h)=window.state::<Overlay>().0.try_lock(){let _=h.change(&window,"off");}
        }
    });
    Ok(())
}
pub fn refresh(win:&Window,screens:crate::displays::Screens,raid:bool){
 if let Ok(mut h)=win.state::<Overlay>().0.try_lock(){
    h.screens=screens;h.raid=raid;
    if let Err(e)=h.render(win){if h.failed.as_ref()!=Some(&e){h.failed=Some(e);h.publish()}}
 }
}
fn mini(win:&Window)->Result<Window,String>{
 win.get_webview_window("minimap").ok_or("小地图不可用".into())
}
pub fn shortcut(win:&Window,index:usize){
    if let Ok(mut h)=win.state::<Overlay>().0.lock(){
        if h.recording.is_some_and(|t|t.elapsed().as_secs()<15)
            && win.get_webview_window("main").is_some_and(|main|handle(&main).is_ok_and(|w|w==unsafe{GetForegroundWindow()})){
            if let Some(ch)=&h.events[0]{let _=ch.send(json!({"captured":h.cfg.keys[index]}));}
            return
        }
        if index>=2 {
            if matches!(h.mode,Mini|Edit) {
                let mut next=h.cfg.clone();
                next.zoom=zoom_step(next.zoom,index==2);
                if next.save(&home().join("overlay.json")).is_ok(){h.cfg=next;h.publish()}
            }
            return
        }
        let _=h.change(win,["hide","lock"][index]);
    }
}
#[tauri::command]
pub fn overlay_record(state:tauri::State<'_,Overlay>,active:bool)->Result<(),String>{
    state.0.lock().map_err(|_|"浮窗不可用")?.recording=active.then(std::time::Instant::now);
    Ok(())
}

#[tauri::command]
pub fn overlay_connect(window:Window,state:tauri::State<'_,Overlay>,channel:tauri::ipc::Channel<Value>)->Result<Value,String>{
    let mut h=state.0.lock().map_err(|_|"浮窗不可用")?;
    h.events[usize::from(window.label()=="minimap")]=Some(channel);
    Ok(h.state())
}
#[tauri::command]
pub fn overlay_mode(window:Window,state:tauri::State<'_,Overlay>,action:String)->Result<(),String>{
    let mut h=state.0.lock().map_err(|_|"浮窗不可用")?;
    h.change(&mini(&window)?,&action)
}
#[tauri::command]
pub fn overlay_config(window:Window,state:tauri::State<'_,Overlay>,opacity:[u8;2],keys:Keys,
    screenshot:String,camera:String,cut:String,dock:String,zoom:u16,monitor:String,automatic:bool,snap:Option<bool>)->Result<(),String>{
    let window=mini(&window)?;
    if !valid_alpha(opacity){return Err("透明度应在 45% 到 100% 之间".into())}
    let mut h=state.0.lock().map_err(|_|"浮窗不可用")?;
    let old=h.cfg.clone();
    if !valid_key(&screenshot,&keys){return Err("截图键与小地图快捷键重复".into())}
    if !matches!(camera.as_str(),"north"|"heading") || !matches!(cut.as_str(),"A"|"B"|"C")
       || !matches!(dock.as_str(),"left"|"center"|"right") || !(40..=800).contains(&zoom){
        return Err("小地图参数无效".into())
    }
    h.remember(handle(&window)?);
    let mut next=Config{rects:h.cfg.rects,monitor,automatic,enabled:old.enabled,opacity,keys,screenshot,camera,cut,dock,zoom};
    if snap.unwrap_or(false)||next.dock!=old.dock||next.monitor!=old.monitor{
        next.rects[1]=Some(dock_rect(&next.dock,h.screens.work(&next.monitor),old.rects[1]));
    }
    h.keys.apply(&next.keys)?;
    let apply=||->Result<(),String>{
        if matches!(h.mode,Edit|Mini){set_style(handle(&window)?,h.mode,next.alpha(h.mode))?}
        next.save(&home().join("overlay.json"))
    };
    if let Err(e)=apply(){
        h.failed=h.keys.apply(&old.keys).err();
        if let Ok(hwnd)=handle(&window){let _=set_style(hwnd,h.mode,old.alpha(h.mode));}
        h.publish();
        return Err(e)
    }
    let reposition=snap.unwrap_or(false)||next.dock!=old.dock||next.monitor!=old.monitor;
    h.cfg=next;
    if reposition&&h.shown.is_some(){h.shown=Some((h.mode,[0;4]));}
    h.render(&window)?;
    h.failed=None;
    h.publish();
    Ok(())
}

#[tauri::command]
pub fn overlay_drag(window:Window,state:tauri::State<'_,Overlay>,edge:String)->Result<(),String>{
    if window.label()!="minimap"{return Err("仅限浮窗".into())}
    let mode=state.0.lock().map_err(|_|"浮窗不可用")?.mode;
    if !matches!(mode,Edit){return Err("请先解锁浮窗".into())}
    let part=match edge.as_str(){
        "move"=>HTCAPTION,"n"=>HTTOP,"s"=>HTBOTTOM,"w"=>HTLEFT,"e"=>HTRIGHT,
        "nw"=>HTTOPLEFT,"sw"=>HTBOTTOMLEFT,"ne"=>HTTOPRIGHT,"se"=>HTBOTTOMRIGHT,
        _=>return Err("无效的窗口边缘".into())
    };
    let hwnd=handle(&window)?;
    unsafe{
        let mut p=POINT{x:0,y:0};
        GetCursorPos(&mut p);
        ReleaseCapture();
        let pos=(p.x as u16 as usize)|((p.y as u16 as usize)<<16);
        if PostMessageW(hwnd,WM_NCLBUTTONDOWN,part as usize,pos as isize)==0{return Err("无法调整窗口".into())}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
 use super::*;
 #[test]
 fn mode_transitions(){
    assert_eq!(Normal.next("mini"),Ok(Mini));
    assert_eq!(Mini.next("lock"),Ok(Edit));
    assert_eq!(Edit.next("lock"),Ok(Mini));
    assert_eq!(Mini.next("hide"),Ok(Hidden));
    assert_eq!(Hidden.next("hide"),Ok(Mini));
    assert_eq!(Mini.next("normal"),Ok(Normal));
    assert_eq!(Edit.slot(),Mini.slot());
 }
 #[test]
 fn only_locked_mini_is_click_through(){
    let blocked=WS_EX_NOACTIVATE|WS_EX_TRANSPARENT;
    let locked=Mini.style(WS_EX_APPWINDOW);
    assert_eq!(locked,blocked|WS_EX_LAYERED|WS_EX_APPWINDOW);
    for m in [Edit,Normal]{assert_eq!(m.style(locked)&blocked,0)}
    assert_eq!(Normal.style(locked),WS_EX_APPWINDOW);
    assert_eq!(Config::default().alpha(Mini),209);
 }
 #[test]
 fn remembered_rects_are_independent(){
    let screen=[-2560,0,2560,1400];
    assert_eq!(default_rect(Mini,screen),[-2536,24,360,360]);
    let big=default_rect(Mini,screen);
    assert!(on_screen(big,screen));
    assert!(!on_screen(big,[0,0,1920,1080]));
    let file=std::env::temp_dir().join(format!("test-northline-{}.json",std::process::id()));
    let mut cfg=Config::default();
    cfg.rects=[Some([0,0,1280,800]),Some([-500,45,360,420]),Some(big)];
    cfg.opacity=[68,91];
    cfg.screenshot="Ctrl+F12".into();
    cfg.dock="center".into();cfg.cut="B".into();cfg.camera="heading".into();cfg.zoom=112;
    cfg.keys[3]="Alt+F6".into();
    cfg.keys[1]="Ctrl+Alt+B".into();
    cfg.save(&file).unwrap();
    assert_eq!(Config::load(&file),cfg);
    fs::write(&file,b"corrupt").unwrap();
    assert_eq!(Config::load(&file),Config::default());
    fs::remove_file(file).unwrap()
 }
}

#[test]
fn mini_dock_and_zoom_preserve_dimensions(){
    let area=[-2560,0,2560,1392];
    let saved=Some([23,32,400,310]);
    assert_eq!(dock_rect("left",area,saved),[-2536,24,400,310]);
    assert_eq!(dock_rect("center",area,saved),[-1480,24,400,310]);
    assert_eq!(dock_rect("right",area,saved),[-424,24,400,310]);
    assert_eq!(zoom_step(150,true),120);
    assert_eq!(zoom_step(120,false),150);
    assert_eq!(zoom_step(40,true),40);
    assert_eq!(zoom_step(800,false),800);
    assert!(!valid_key("Alt+M",&Config::default().keys));
    assert!(valid_key("Shift+Alt+M",&Config::default().keys));
    assert!(valid_key("F12",&Config::default().keys));
}
