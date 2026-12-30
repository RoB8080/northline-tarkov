#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod desktop;
mod perf;
mod feedback;
mod pin_export;
mod packs;
mod prices;
#[cfg_attr(not(any(test,feature="custom-protocol")),allow(dead_code))]
mod map_assets;
mod credits;
mod updates;
mod paths;
mod monitor;
mod missions;
mod overlay;
mod hotkeys;
fn main() {
    updates::portable::startup();
    desktop::launch()
}
mod displays;

mod stash;
#[tauri::command]
async fn stash_request(data:serde_json::Value)->Result<serde_json::Value,String>{
 tauri::async_runtime::spawn_blocking(move||stash::request(&paths::home().join("scanner"),data)).await.map_err(|_|"runtime".to_owned())?.map_err(str::to_owned)
}
