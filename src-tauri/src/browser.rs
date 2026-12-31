//! The privileged toolbar is a local Tauri webview. The child is a separate
//! WebView2 controller with no Tauri initialization, protocol or IPC handler.
use crate::paths::home;
use serde_json::{json, Value};
use std::{cell::RefCell, fs};
use tauri::{AppHandle, Manager, WebviewWindow, WindowEvent};
use webview2_com::{
    LaunchingExternalUriSchemeEventHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2_18,
};
use windows::core::{Interface, PWSTR};
use wry::{WebView, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};
const LABEL: &str = "reference";
const HEIGHT: f64 = 52.;
type Result<T> = std::result::Result<T, String>;
fn failed(_: impl std::fmt::Display) -> String {
    "Browser unavailable".into()
}

fn https(raw: &str) -> Option<String> {
    if raw.len() > 8192
        || !raw.get(..8)?.eq_ignore_ascii_case("https://")
        || raw.chars().any(|c| c.is_control() || c == '\\')
    {
        return None;
    }
    let url = reqwest::Url::parse(raw).ok()?;
    let host = url.host_str()?.trim_end_matches('.');
    if host.is_empty()
        || host == "localhost"
        || host.ends_with(".localhost")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    Some(url.into())
}
pub fn permitted(label: &str, cmd: &str) -> bool {
    match label {
        LABEL => cmd == "browser_control",
        "main" => cmd != "browser_control",
        "minimap" => !matches!(cmd, "browser_control" | "open_inapp_browser"),
        _ => false,
    }
}
fn bounds(window: &WebviewWindow) -> Result<wry::Rect> {
    let size = window.inner_size().map_err(failed)?;
    let top = (HEIGHT * window.scale_factor().map_err(failed)?).round() as u32;
    Ok(wry::Rect {
        position: wry::dpi::PhysicalPosition::new(0, top as i32).into(),
        size: wry::dpi::PhysicalSize::new(
            size.width.max(1),
            size.height.saturating_sub(top).max(1),
        )
        .into(),
    })
}
thread_local! {
    static CHILD: RefCell<Option<WebView>> = const { RefCell::new(None) };
}
fn with_child<T>(f: impl FnOnce(&WebView) -> Result<T>) -> Result<T> {
    CHILD.with(|cell| {
        f(cell
            .try_borrow()
            .map_err(failed)?
            .as_ref()
            .ok_or("Not ready")?)
    })
}
fn content(window: &WebviewWindow) -> Result<WebView> {
    let mut context = wry::WebContext::new(Some(home().join("ReferenceWebView2")));
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_bounds(bounds(window)?)
        .with_incognito(true)
        .with_additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI")
        .with_default_context_menus(false)
        .with_browser_accelerator_keys(false)
        .with_general_autofill_enabled(false)
        .with_devtools(false)
        .with_navigation_handler(|s| https(&s).is_some())
        .with_permission_handler(|_| wry::PermissionResponse::Deny)
        .with_download_started_handler(|_, _| false)
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .build_as_child(window)
        .map_err(failed)?;
    // Fail closed before navigating, including custom URI launches handled by Windows.
    unsafe {
        let web = view.webview();
        let settings = web.Settings().map_err(failed)?;
        settings.SetIsWebMessageEnabled(false).map_err(failed)?;
        settings.SetAreHostObjectsAllowed(false).map_err(failed)?;
        settings
            .SetAreDefaultScriptDialogsEnabled(false)
            .map_err(failed)?;
        let mut token = 0;
        web.add_FrameNavigationStarting(
            &webview2_com::NavigationStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    let mut uri = PWSTR::null();
                    args.Uri(&mut uri)?;
                    args.SetCancel(https(&webview2_com::take_pwstr(uri)).is_none())?;
                }
                Ok(())
            })),
            &mut token,
        )
        .map_err(failed)?;
        web.cast::<ICoreWebView2_18>()
            .map_err(failed)?
            .add_LaunchingExternalUriScheme(
                &LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
                    if let Some(a) = args {
                        a.SetCancel(true)?
                    }
                    Ok(())
                })),
                &mut token,
            )
            .map_err(failed)?;
    }
    Ok(view)
}
fn restore(window: &WebviewWindow) {
    let Some(r @ [x, y, w, h]) = fs::read(home().join("reference-window.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<[i32; 4]>(&b).ok())
    else {
        return;
    };
    if window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .any(|m| {
            let a = m.position();
            let b = m.size();
            crate::desktop::visible_on(r, [a.x, a.y, b.width as i32, b.height as i32])
        })
    {
        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
        let _ = window.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
    }
}
fn remember(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(true) || window.is_maximized().unwrap_or(true) {
        return;
    }
    if let (Ok(p), Ok(s)) = (window.outer_position(), window.inner_size()) {
        let _ = fs::write(
            home().join("reference-window.json"),
            json!([p.x, p.y, s.width, s.height]).to_string(),
        );
    }
}
fn reuse(existing: bool, ready: bool) -> Result<bool> {
    if existing && !ready {
        return Err("Opening browser".into());
    }
    Ok(existing)
}
fn show(app: &AppHandle, url: String) -> Result<()> {
    let original = app.get_webview_window(LABEL);
    let window = if reuse(original.is_some(), with_child(|_| Ok(())).is_ok())? {
        let window = original.unwrap();
        with_child(|child| child.load_url(&url).map_err(failed))?;
        window
    } else {
        let window = tauri::WebviewWindowBuilder::new(
            app,
            LABEL,
            tauri::WebviewUrl::App("index.html".into()),
        )
        .title("Northline / Web")
        .inner_size(920., 740.)
        .min_inner_size(480., 340.)
        .center()
        .visible(false)
        .data_directory(home().join("WebView2"))
        .initialization_script("window.__NORTHLINE_REFERENCE__=true")
        .on_navigation(|u| {
            matches!(
                (u.scheme(), u.host_str()),
                ("http" | "https", Some("tauri.localhost")) | ("tauri", Some("localhost"))
            ) && matches!(u.path(), "/" | "/index.html")
        })
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build()
        .map_err(failed)?;
        restore(&window);
        let result = content(&window).and_then(|child| {
            child.load_url(&url).map_err(failed)?;
            CHILD.with(|c| c.replace(Some(child)));
            Ok(())
        });
        if let Err(e) = result {
            let _ = window.destroy();
            return Err(e);
        }
        let w = window.clone();
        window.on_window_event(move |event| match event {
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                let _ = with_child(|child| child.set_bounds(bounds(&w)?).map_err(failed));
            }
            WindowEvent::CloseRequested { .. } => remember(&w),
            WindowEvent::Destroyed => {
                CHILD.with(|c| c.take());
            }
            _ => {}
        });
        window
    };
    window.unminimize().map_err(failed)?;
    window.show().map_err(failed)?;
    window.set_focus().map_err(failed)
}
async fn on_ui<T: Send + 'static>(
    app: AppHandle,
    op: impl FnOnce(&AppHandle) -> Result<T> + Send + 'static,
) -> Result<T> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let a = app.clone();
    app.run_on_main_thread(move || {
        let _ = tx.send(op(&a));
    })
    .map_err(failed)?;
    rx.await.map_err(failed)?
}
#[tauri::command]
pub async fn open_inapp_browser(window: WebviewWindow, url: String) -> Result<()> {
    if window.label() != "main" {
        return Err("Denied".into());
    }
    let url = https(&url).ok_or("HTTPS required")?;
    on_ui(window.app_handle().clone(), move |a| show(a, url)).await
}
#[derive(serde::Deserialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    State,
    Back,
    Forward,
    Reload,
    External,
}
#[tauri::command]
pub async fn browser_control(window: WebviewWindow, action: Action) -> Result<Value> {
    if window.label() != LABEL {
        return Err("Denied".into());
    }
    on_ui(window.app_handle().clone(), move |_| {
        with_child(|v| navigate(v, action))
    })
    .await
}

fn navigate(v: &WebView, action: Action) -> Result<Value> {
    let current = || v.url().ok().and_then(|s| https(&s));
    match action {
        Action::State => {}
        Action::Back => v.go_back().map_err(failed)?,
        Action::Forward => v.go_forward().map_err(failed)?,
        Action::Reload => v.reload().map_err(failed)?,
        Action::External => crate::credits::system_open(&current().ok_or("No page")?)?,
    }
    let mut title = PWSTR::null();
    unsafe {
        v.webview().DocumentTitle(&mut title).map_err(failed)?;
    }
    let title = webview2_com::take_pwstr(title);
    Ok(
        json!({"url":current(),"title":title.chars().take(240).collect::<String>(),"back":v.can_go_back().unwrap_or(false),"forward":v.can_go_forward().unwrap_or(false)}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_https_documents() {
        for bad in [
            "file:///C:/x",
            "javascript:alert(1)",
            "data:text/plain,hi",
            "http://tarkov.dev",
            "https://ipc.localhost/x",
            "https://tauri.localhost./x",
            "https://name@tarkov.dev",
            "https://a\nb",
            "//host/path",
            "mailto:a@b",
            "blob:https://example.org/id",
        ] {
            assert!(https(bad).is_none(), "{bad}")
        }
        assert_eq!(
            https("https://tarkov.dev/tasks?q=1#info").as_deref(),
            Some("https://tarkov.dev/tasks?q=1#info")
        )
    }
    #[test]
    fn one_window_and_scoped_commands() {
        assert!(!reuse(false, false).unwrap());
        assert!(reuse(true, true).unwrap());
        assert!(reuse(true, false).is_err());
        assert!(permitted("main", "open_inapp_browser"));
        assert!(permitted(LABEL, "browser_control"));
        for cmd in [
            "open_credit",
            "open_inapp_browser",
            "pack_delete",
            "path_settings",
            "stash_request",
        ] {
            assert!(!permitted(LABEL, cmd));
        }
        assert!(!permitted("remote", "browser_control"));
        for action in ["back", "forward", "reload", "external", "state"] {
            assert!(serde_json::from_value::<Action>(json!(action)).is_ok())
        }
        for action in ["navigate", "eval", "open", "invoke"] {
            assert!(serde_json::from_value::<Action>(json!(action)).is_err())
        }
    }
}
