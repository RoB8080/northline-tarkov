fn main() {
    cc::Build::new()
        .file("src/stash/ortbridge.c")
        .warnings(false)
        .compile("stash_ort");
    tauri_build::build()
}
