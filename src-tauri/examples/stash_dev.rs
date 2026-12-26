#[path = "../src/stash/mod.rs"]
mod stash;
fn main() {
    let input: serde_json::Value = serde_json::from_reader(std::io::stdin().lock()).unwrap();
    let dir = std::env::current_exe()
        .unwrap()
        .with_file_name("NorthlineData")
        .join("scanner");
    match stash::request(&dir, input) {
        Ok(q) => println!("{q}"),
        Err(e) => println!("{}", serde_json::json!({"error":e})),
    }
}
