use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

fn credit_url(id: &str) -> Option<&'static str> {
    match id {
        "data" => Some("https://tarkov.dev"),
        "wiki" => Some("https://escapefromtarkov.fandom.com/wiki/Escape_from_Tarkov_Wiki"),
        _ => None,
    }
}

fn support_url(id: &str) -> Option<String> {
    let prefix = match id {
        "afdian" => "https://afdian.com/a/",
        "coffee" => "https://www.buymeacoffee.com/",
        "kofi" => "https://ko-fi.com/",
        _ => return None,
    };
    let config: serde_json::Value = serde_json::from_str(include_str!("../../support.json")).ok()?;
    let url = config[id].as_str()?;
    let slug = url.strip_prefix(prefix)?;
    (!slug.is_empty() && slug.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-')))
        .then(|| url.to_string())
}

fn eftask_url(id: &str) -> Option<String> {
    (id.len() == 24 && id.bytes().all(|c| c.is_ascii_hexdigit()))
        .then(|| format!("https://www.eftarkov.com/task/{id}"))
}

#[tauri::command]
pub fn open_credit(window: tauri::WebviewWindow, id: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("仅主窗口可打开链接".into());
    }
    let url = match id.strip_prefix("wiki:") {
        Some(slug) if valid_slug(slug) => wiki_url(slug)?,
        _ if id.starts_with("eftask:") => eftask_url(&id[7..]).ok_or("invalid")?,
        _ if id.starts_with("issue:") => crate::feedback::issue_link(&id[6..]).ok_or("invalid")?,
        _ if id=="recovery" => crate::packs::recovery().ok_or("offline")?,
        _ => credit_url(&id).map(String::from).or_else(|| support_url(&id)).ok_or("未知来源")?,
    };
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
    assert!(eftask_url("aabbccddeeff001122334455").is_some());
    assert!(eftask_url("aabbccddeeff00112233/../").is_none());
    assert!(eftask_url("").is_none());
    assert!(support_url("afdian").unwrap().starts_with("https://afdian.com/a/"));
    assert!(support_url("afdian/..").is_none());
    assert_eq!(credit_url("data"), Some("https://tarkov.dev"));
    assert_eq!(credit_url("wiki"), Some("https://escapefromtarkov.fandom.com/wiki/Escape_from_Tarkov_Wiki"));
    for id in ["", "file:///x", "data/other", "https://example.com"] {
        assert!(credit_url(id).is_none());
    }
}

fn valid_slug(s: &str) -> bool {
    !s.is_empty() && s.len() <= 180 && !s.starts_with('.') && !s.split('/').any(|part| matches!(part,"."|".."))
        && !s.starts_with('/') && !s.contains("//")
        && s.chars().all(|c| c.is_ascii_alphanumeric() || "_-!().',?/’".contains(c))
}

fn wiki_url(slug: &str) -> Result<String, String> {
    let mut url = reqwest::Url::parse("https://escapefromtarkov.fandom.com/wiki").unwrap();
    url.path_segments_mut().unwrap().push(slug);
    Ok(url.to_string())
}

#[tauri::command]
pub async fn wiki_api(window: tauri::WebviewWindow, slug: String, section: Option<u32>, files: Option<Vec<String>>) -> Result<String, ()> {
    if window.label() != "main" || !valid_slug(&slug) { return Err(()); }
    let mut url = reqwest::Url::parse("https://escapefromtarkov.fandom.com/api.php?format=json&formatversion=2").map_err(|_| ())?;
    {
        let mut query = url.query_pairs_mut();
        if let Some(names) = files {
            if names.is_empty() || names.len()>20 || names.iter().any(|s| s.len()>180 || s.contains('|') || !s.starts_with("File:")) { return Err(()); }
            query.append_pair("action","query").append_pair("titles",&names.join("|"))
                .append_pair("prop","imageinfo").append_pair("iiprop","url|size").append_pair("iiurlwidth","640");
        } else {
            query.append_pair("action","parse").append_pair("page",&slug).append_pair("redirects","1");
            if let Some(n)=section {
                query.append_pair("section",&n.to_string()).append_pair("prop","text|images");
            } else { query.append_pair("prop","sections"); }
        }
    }
    let client=reqwest::Client::builder().timeout(std::time::Duration::from_secs(6))
        .redirect(reqwest::redirect::Policy::none()).user_agent("Northline/0.1 (EFT quest guide)").build().map_err(|_| ())?;
    let mut res=client.get(url).send().await.map_err(|_| ())?;
    if !res.status().is_success() {return Err(());}
    let mut bytes=Vec::new();
    while let Some(chunk)=res.chunk().await.map_err(|_| ())? {
        if bytes.len()+chunk.len()>1048576 {return Err(());}
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| ())
}

fn allowed_document(id: &str) -> bool {
    id.len() == 24 && id.bytes().all(|b| b.is_ascii_hexdigit())
        && serde_json::from_str::<Vec<&str>>(include_str!("../../overrides/document-ids.json"))
            .is_ok_and(|ids| ids.contains(&id))
}

#[tauri::command]
pub async fn document_icon(id: String) -> Result<tauri::ipc::Response, ()> {
    if !allowed_document(&id) { return Err(()); }
    fetch_icon(format!("https://assets.tarkov.dev/{id}-base-image.webp?v=1400"), false).await
}

#[tauri::command]
pub async fn boss_portrait(slug: String) -> Result<tauri::ipc::Response, ()> {
    match slug.as_str() {
        "reshala" => fetch_icon("https://assets.tarkov.dev/reshala-portrait.webp".into(), false).await,
        "glukhar" | "killa" | "tagilla" | "shturman" | "sanitar" | "knight" |
        "zryachiy" | "kaban" | "kollontay" | "partisan" =>
            fetch_icon(format!("https://tarkov.dev/images/bosses/{slug}-portrait.png"), true).await,
        _ => Err(()),
    }
}

async fn fetch_icon(url: String, png: bool) -> Result<tauri::ipc::Response, ()> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .redirect(reqwest::redirect::Policy::none()).build().map_err(|_| ())?;
    let mut res = client.get(url)
        .send().await.map_err(|_| ())?;
    if res.status() != reqwest::StatusCode::OK { return Err(()); }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| ())? {
        if bytes.len() + chunk.len() > 131072 { return Err(()); }
        bytes.extend_from_slice(&chunk);
    }
    if png {
        if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") { return Err(()); }
    } else if !bytes.starts_with(b"RIFF") || bytes.get(8..12) != Some(b"WEBP") { return Err(()); }
    Ok(tauri::ipc::Response::new(bytes))
}

#[test]
fn document_allowlist_is_closed() {
    assert!(allowed_document("6a3182b72fd891345e047eef"));
    assert!(!allowed_document("000000000000000000000000"));
    assert!(!allowed_document("../6a3182b72fd891345e047eef"));
}

#[test]
fn wiki_only_accepts_page_names() {
    assert!(valid_slug("First_in_Line"));
    for s in ["..","//example.org","%2e%2e","bad#x","a:b","a\nb"] { assert!(!valid_slug(s)); }
}
