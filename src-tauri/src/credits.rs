use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

fn credit_url(id: &str) -> Option<&'static str> {
    match id {
        "data" => Some("https://tarkov.dev"),
        "license" => Some("https://creativecommons.org/licenses/by-nc-sa/4.0/"),
        _ => None,
    }
}

#[tauri::command]
pub fn open_credit(window: tauri::WebviewWindow, id: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("仅主窗口可打开链接".into());
    }
    let url = credit_url(&id).ok_or("未知来源")?;
    let target: Vec<u16> = url.encode_utf16().chain([0]).collect();
    // Only fixed HTTPS destinations; no user-controlled URI, arguments or shell commands.
    let result = unsafe {
        ShellExecuteW(std::ptr::null_mut(), windows_sys::core::w!("open"), target.as_ptr(),
                      std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL)
    };
    if result as isize <= 32 {
        return Err("无法打开默认浏览器".into());
    }
    Ok(())
}

#[test]
fn only_open_known_credits() {
    assert_eq!(credit_url("data"), Some("https://tarkov.dev"));
    assert_eq!(credit_url("license"), Some("https://creativecommons.org/licenses/by-nc-sa/4.0/"));
    for id in ["", "file:///x", "data/other", "https://example.com"] {
        assert!(credit_url(id).is_none());
    }
}
