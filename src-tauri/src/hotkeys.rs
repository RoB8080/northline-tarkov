//! Win32 thread hotkeys only. No keyboard hooks or input injection.
use std::{ptr::null_mut, sync::mpsc, time::Duration};
use windows_sys::Win32::UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*};

pub type Keys = [String; 4];
type Chord = (u32, u32);
type Request = (Keys, mpsc::Sender<Result<(), String>>);
pub struct Hotkeys(mpsc::Sender<Request>);

fn parse(s: &str) -> Result<Chord, String> {
    let mut words = s.split('+').map(str::trim).rev();
    let name = words.next().unwrap_or("").to_ascii_uppercase();
    let key = match name.as_bytes() {
        [c] if c.is_ascii_alphanumeric() => *c as u32,
        _ => match name.as_str(){
            "PRINTSCREEN"=>0x2c,"SPACE"=>0x20,"ENTER"=>13,"BACKSPACE"=>8,
            "ESCAPE"=>27,"TAB"=>9,"CAPSLOCK"=>20,"NUMLOCK"=>144,"CONTEXTMENU"=>93,
            "INTLBACKSLASH"=>226,"NUMPADENTER"=>13,"NUMPADSEPARATOR"=>108,
            "AUDIOVOLUMEMUTE"=>173,"AUDIOVOLUMEDOWN"=>174,"AUDIOVOLUMEUP"=>175,
            "MEDIATRACKNEXT"=>176,"MEDIATRACKPREVIOUS"=>177,"MEDIASTOP"=>178,"MEDIAPLAYPAUSE"=>179,
            "BROWSERBACK"=>166,"BROWSERFORWARD"=>167,"BROWSERREFRESH"=>168,"BROWSERSTOP"=>169,
            "BROWSERSEARCH"=>170,"BROWSERFAVORITES"=>171,"BROWSERHOME"=>172,
            "INSERT"=>45,"DELETE"=>46,"HOME"=>36,"END"=>35,"PAGEUP"=>33,"PAGEDOWN"=>34,
            "ARROWUP"=>38,"ARROWDOWN"=>40,"ARROWLEFT"=>37,"ARROWRIGHT"=>39,
            "MINUS"=>189,"EQUAL"=>187,"COMMA"=>188,"PERIOD"=>190,"SLASH"=>191,
            "BRACKETLEFT"=>219,"BRACKETRIGHT"=>221,"BACKQUOTE"=>192,"SEMICOLON"=>186,
            "QUOTE"=>222,"BACKSLASH"=>220,"PAUSE"=>19,"SCROLLLOCK"=>145,
            "NUMPADADD"=>107,"NUMPADSUBTRACT"=>109,"NUMPADMULTIPLY"=>106,
            "NUMPADDIVIDE"=>111,"NUMPADDECIMAL"=>110,
            _=>{
                if let Some(n)=name.strip_prefix('F').and_then(|s|s.parse::<u32>().ok()).filter(|n|(1..=24).contains(n)){
                    if n==12{return Err("Windows 保留 F12，浮窗请使用其他键".into())}
                    111+n
                }else if let Some(n)=name.strip_prefix("NUMPAD").and_then(|s|s.parse::<u32>().ok()).filter(|n|*n<10){
                    96+n
                }else{return Err("该主键不可用，请换一个组合".into())}
            }
        },
    };
    let mut mask = 0;
    for word in words {
        let bit = match word.to_ascii_lowercase().as_str() {
            "alt" => MOD_ALT,
            "ctrl" => MOD_CONTROL,
            "shift" => MOD_SHIFT,
            "meta" | "win" => MOD_WIN,
            _ => return Err("修饰键仅支持 Ctrl、Alt、Shift 和 Win".into()),
        };
        if mask & bit != 0 { return Err("修饰键重复".into()) }
        mask |= bit;
    }
    if key == 9 && mask & MOD_ALT != 0 {
        return Err("Alt+Tab 由 Windows 保留".into())
    }
    Ok((mask | MOD_NOREPEAT, key))
}

pub fn conflicts(key: &str, keys: &Keys) -> bool {
    let chord = parse(key).ok();
    keys.iter().any(|other| other.eq_ignore_ascii_case(key)
        || chord.is_some_and(|c| parse(other).ok() == Some(c)))
}

pub fn validate(keys: &Keys) -> Result<Vec<(usize,Chord)>, String> {
    let mut out = vec![];
    for (slot,name) in keys.iter().enumerate() {
        if name.is_empty(){continue}
        let chord = parse(name)?;
        if chord.0==MOD_NOREPEAT {return Err("全局快捷键需包含修饰键".into())}
        if out.iter().any(|&(_,c)|c==chord) { return Err("全局快捷键不能重复".into()) }
        out.push((slot,chord));
    }
    Ok(out)
}

// Acquire all new chords before releasing the old ones, including on swaps.
fn bind(keys: &Keys, active: &mut Vec<(i32, Chord,usize)>) -> Result<(), String> {
    let mut desired = vec![];
    let mut acquired = vec![];
    for (i, chord) in validate(keys)? {
        if let Some(entry) = active.iter().find(|e| e.1 == chord) {
            desired.push((entry.0,chord,i));
            continue;
        }
        let id = (200..210).find(|id| !active.iter().any(|e| e.0 == *id) && !acquired.contains(id)).unwrap();
        if unsafe { RegisterHotKey(null_mut(), id, chord.0, chord.1) } == 0 {
            for n in acquired { unsafe { UnregisterHotKey(null_mut(), n); } }
            return Err(format!("{} 已被占用或不可用，请换一个组合", keys[i]))
        }
        acquired.push(id);
        desired.push((id,chord,i));
    }
    for &(id,_,_) in active.iter() {
        if !desired.iter().any(|x|x.0==id) { unsafe { UnregisterHotKey(null_mut(), id); } }
    }
    *active = desired;
    Ok(())
}

impl Hotkeys {
    pub fn start(window: tauri::WebviewWindow) -> Self {
        let (tx, rx) = mpsc::channel::<Request>();
        std::thread::spawn(move || {
            let mut active = vec![];
            loop {
                match rx.recv_timeout(Duration::from_millis(40)) {
                    Ok((keys, reply)) => { let _ = reply.send(bind(&keys, &mut active)); }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                }
                let mut msg: MSG = unsafe { std::mem::zeroed() };
                while unsafe { PeekMessageW(&mut msg,null_mut(),WM_HOTKEY,WM_HOTKEY,PM_REMOVE) } != 0 {
                    if let Some(&(_,_,i)) = active.iter().find(|e| e.0 == msg.wParam as i32) {

                        let win = window.clone();
                        let _ = window.run_on_main_thread(move || crate::overlay::shortcut(&win, i));
                    }
                }
            }
            for (id,_,_) in active { unsafe { UnregisterHotKey(null_mut(),id); } }
        });
        Self(tx)
    }
    pub fn apply(&self, keys: &Keys) -> Result<(), String> {
        let (tx,rx)=mpsc::channel();
        self.0.send((keys.clone(),tx)).map_err(|_|"快捷键服务未启动")?;
        rx.recv().map_err(|_|"快捷键服务已关闭")?
    }
}

#[test]
fn shortcuts_require_distinct_chords() {
    assert!(validate(&["Alt+M".into(),"Alt+Shift+M".into(),"Alt+Equal".into(),"Alt+Minus".into()]).is_ok());
    assert!(validate(&["Alt+Shift+M".into(),"Shift+Alt+m".into(),"Alt+Equal".into(),"Alt+Minus".into()]).is_err());
    assert_eq!(parse("M").unwrap(),(MOD_NOREPEAT,77));
    assert_eq!(parse("Shift+M").unwrap(),(MOD_NOREPEAT|MOD_SHIFT,77));
    assert_eq!(parse("Meta+F9").unwrap(),(MOD_NOREPEAT|MOD_WIN,120));
    assert_eq!(parse("Ctrl+IntlBackslash").unwrap().1,226);
    assert_eq!(parse("Ctrl+F8").unwrap().1,119);
    assert_eq!(parse("Alt+Numpad7").unwrap().1,103);
    for s in ["Alt+Tab","Alt+Alt+M","Ctrl+F12",""] { assert!(parse(s).is_err()); }
}

#[test]
fn cleared_chords_keep_action_indexes(){
 let result=validate(&[String::new(),"Alt+L".into(),String::new(),"Alt+Minus".into()]).unwrap();
 assert_eq!(result.iter().map(|c|c.0).collect::<Vec<_>>(),vec![1,3]);
}
