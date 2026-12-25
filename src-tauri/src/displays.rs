use windows_sys::Win32::{Foundation::*,Graphics::Gdi::*,System::Diagnostics::ToolHelp::*,UI::WindowsAndMessaging::*};
use serde_json::{Value,json};
use std::mem::{zeroed,size_of};
type Area=[i32;4];
#[derive(Clone,PartialEq,Default)]
pub struct Screens { pub game:bool, pub auto:Area, pub all:Vec<(String,Area)> }
impl Screens {
 pub fn work(&self,name:&str)->Area{self.all.iter().find(|(s,_)|s==name).map(|(_,r)|*r).unwrap_or(self.auto)}
 pub fn list(&self)->Vec<Value>{self.all.iter().map(|(id,r)|json!({"id":id,"width":r[2],"height":r[3]})).collect()}
}
unsafe extern "system" fn display(h:HMONITOR,_:HDC,_:*mut RECT,data:LPARAM)->i32{
 let list=&mut *(data as *mut Vec<(String,Area)>);
 let mut m:MONITORINFOEXW=zeroed();m.monitorInfo.cbSize=size_of::<MONITORINFOEXW>() as u32;
 if GetMonitorInfoW(h,&mut m.monitorInfo)!=0{
  let r=m.monitorInfo.rcWork;
  list.push((String::from_utf16_lossy(&m.szDevice).trim_end_matches('\0').into(),[r.left,r.top,r.right-r.left,r.bottom-r.top]));
 }
 1
}
#[tauri::command]
pub fn displays()->Vec<Value>{snapshot(&[]).list()}
pub fn games()->Vec<u32>{unsafe{
 let handle=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
 if handle==INVALID_HANDLE_VALUE{return vec![]}
 let mut p:PROCESSENTRY32W=zeroed();p.dwSize=size_of::<PROCESSENTRY32W>() as u32;
 let mut ok=Process32FirstW(handle,&mut p);let mut ids=vec![];
 while ok!=0{
  if String::from_utf16_lossy(&p.szExeFile).trim_end_matches('\0').eq_ignore_ascii_case("EscapeFromTarkov.exe"){ids.push(p.th32ProcessID)}
  ok=Process32NextW(handle,&mut p)
 }
 CloseHandle(handle);ids
}}
struct Find<'a>{ids:&'a [u32],best:HWND,area:i64,fg:HWND}
unsafe extern "system" fn find(w:HWND,data:LPARAM)->i32{
 let v=&mut *(data as *mut Find);
 let mut pid=0;GetWindowThreadProcessId(w,&mut pid);
 if v.ids.contains(&pid)&&IsWindowVisible(w)!=0&&IsIconic(w)==0{
  let mut r:RECT=zeroed();GetWindowRect(w,&mut r);
  let area=(r.right-r.left) as i64*(r.bottom-r.top) as i64;
  if area>v.area||w==v.fg{v.best=w;v.area=area}
  if w==v.fg{return 0}
 }
 1
}
pub fn snapshot(ids:&[u32])->Screens{unsafe{
 let mut f=Find{ids,best:std::ptr::null_mut(),area:0,fg:GetForegroundWindow()};
 if !ids.is_empty(){EnumWindows(Some(find),&mut f as *mut _ as isize);}
 let mut all:Vec<(String,Area)>=vec![];
 EnumDisplayMonitors(std::ptr::null_mut(),std::ptr::null(),Some(display),&mut all as *mut _ as isize);
 all.sort_by(|a,b|a.0.cmp(&b.0));
 let mut m:MONITORINFO=zeroed();m.cbSize=size_of::<MONITORINFO>() as u32;
 GetMonitorInfoW(MonitorFromWindow(f.best,MONITOR_DEFAULTTOPRIMARY),&mut m);
 let r=m.rcWork;
 Screens{game:!f.best.is_null()&&f.best==f.fg,auto:[r.left,r.top,r.right-r.left,r.bottom-r.top],all}
}}
#[test]
fn target_selects_work_area(){
 let s=Screens{auto:[0,0,1500,950],game:false,all:vec![("B".into(),[-1920,0,1920,1040])]};
 assert_eq!(s.work("B")[0],-1920);assert_eq!(s.work("gone"),s.auto);
}
