#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod desktop;
mod credits;
mod updates;
mod paths;
mod monitor;
mod overlay;
mod hotkeys;
fn main() {
    desktop::launch()
}
mod displays;
