#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod desktop;
mod perf;
mod feedback;
mod pin_export;
mod packs;
mod prices;
#[cfg_attr(not(any(test,feature="custom-protocol")),allow(dead_code))]
mod map_assets;
mod browser;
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
