//! Only the configured HTTPS endpoint can receive feedback. No credentials in the client.
use serde_json::Value;
use std::time::Duration;

fn route(explicit: Option<String>, cdn: Option<String>) -> Option<String> {
    let s =
        explicit.or_else(|| cdn.map(|s| format!("{}/api/feedback", s.trim_end_matches('/'))))?;
    let url = crate::packs::base(&s)?;
    url.ends_with("/api/feedback").then_some(url)
}
fn endpoint() -> Option<String> {
    if std::env::var("NORTHLINE_OFFLINE").is_ok_and(|s| matches!(s.as_str(), "1" | "yes" | "true"))
    {
        return None;
    }
    route(
        std::env::var("NORTHLINE_FEEDBACK_ENDPOINT")
            .ok()
            .or_else(|| option_env!("NORTHLINE_FEEDBACK_ENDPOINT").map(String::from)),
        std::env::var("NORTHLINE_CDN_BASE")
            .ok()
            .or_else(|| option_env!("NORTHLINE_CDN_BASE").map(String::from)),
    )
}
pub fn issue_link(id: &str) -> Option<String> {
    if id != "new"
        && !(id.len() <= 16
            && id.bytes().all(|b| b.is_ascii_digit())
            && id.parse::<u64>().ok()? > 0)
    {
        return None;
    }
    let conf: Value = serde_json::from_str(include_str!("../tauri.conf.json")).ok()?;
    let repo = conf["plugins"]["updater"]["endpoints"].as_array()?.iter()
        .filter_map(Value::as_str).find(|s| s.starts_with("https://github.com/"))?
        .strip_suffix("/releases/latest/download/latest.json")?;
    repo.starts_with("https://github.com/")
        .then(|| format!("{repo}/issues/{id}"))
}
#[tauri::command]
pub fn feedback_enabled(window: tauri::WebviewWindow) -> bool {
    window.label() == "main" && endpoint().is_some()
}
#[tauri::command]
pub async fn feedback_submit(window: tauri::WebviewWindow, payload: Value) -> Result<Value, u16> {
    if window.label() != "main" {
        return Err(403);
    }
    let url = endpoint().ok_or(503u16)?;
    let body = serde_json::to_vec(&payload).map_err(|_| 400u16)?;
    if body.len() > 700000 {
        return Err(413);
    }
    let mut response = crate::packs::client()
        .map_err(|_| 503u16)?
        .post(url)
        .header("Content-Type", "application/json")
        .header("Origin", "http://tauri.localhost")
        .timeout(Duration::from_secs(32))
        .body(body)
        .send()
        .await
        .map_err(|_| 502u16)?;
    if response.status().as_u16() != 201 {
        return Err(response.status().as_u16());
    }
    let mut bytes = vec![];
    while let Some(chunk) = response.chunk().await.map_err(|_| 502u16)? {
        if bytes.len() + chunk.len() > 2048 {
            return Err(502);
        }
        bytes.extend(chunk)
    }
    let result: Value = serde_json::from_slice(&bytes).map_err(|_| 502u16)?;
    let id = result["number"].as_u64().ok_or(502u16)?;
    if result["url"] != issue_link(&id.to_string()).ok_or(502u16)? {
        return Err(502);
    }
    Ok(serde_json::json!({"number":id,"url":result["url"]}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn endpoints() {
        for s in [
            "https://cdn.example.com/api/feedback",
            "http://remote.net/api/feedback",
            "https://x.org/api/feedback?a",
            "https://x.org/api/private",
        ] {
            assert!(route(Some(s.into()), None).is_none())
        }
        assert_eq!(
            route(None, Some("http://127.0.0.1:8123/".into())).unwrap(),
            "http://127.0.0.1:8123/api/feedback"
        );
        assert!(route(None, None).is_none());
        assert!(issue_link("1").unwrap().ends_with("/issues/1"));
        assert!(issue_link("new").is_some());
        for s in ["0", "1?x", "../2", "1/2", "-1"] {
            assert!(issue_link(s).is_none())
        }
    }
}
