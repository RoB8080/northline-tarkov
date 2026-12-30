fn main() {
    println!("cargo:rerun-if-changed=../dist/packs.json");
    let out=std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    let book=std::fs::read("../dist/packs.json").unwrap_or_else(|_|{
        assert!(!cfg!(feature="custom-protocol") || cfg!(any(feature="iso-store",feature="slim-maps")), "Run npm run build before building the embedded application");
        br#"{"schema":1,"version":"embedded","maps":{}}"#.to_vec()
    });
    std::fs::write(out.join("embedded-index.json"),book).unwrap();
    println!("cargo:rerun-if-env-changed=NORTHLINE_SLIM_DIST");
    println!("cargo:rerun-if-env-changed=NORTHLINE_FEEDBACK_ENDPOINT");
    println!("cargo:rerun-if-env-changed=NORTHLINE_CDN_BASE");
    if cfg!(feature = "iso-store") {
        assert!(!cfg!(feature = "slim-maps"));
        let mut cfg: serde_json::Value =
            serde_json::from_str(&std::env::var("TAURI_CONFIG").unwrap_or_else(|_| "{}".into()))
                .unwrap();
        cfg["build"]["frontendDist"] = serde_json::json!("../.local/iso-shell");
        std::env::set_var("TAURI_CONFIG", cfg.to_string());
        println!("cargo:rustc-env=TAURI_CONFIG={cfg}");
        println!("cargo:rerun-if-changed=../.local/iso-shell");
    }
    if cfg!(feature = "slim-maps") {
        let root = std::path::PathBuf::from(
            std::env::var_os("NORTHLINE_SLIM_DIST").expect("Run npm run export:cdn"),
        );
        let base = std::path::Path::new(".").canonicalize().unwrap();
        let root = root.canonicalize().unwrap();
        let stage = root
            .strip_prefix(base.parent().unwrap().join(".local").join("map-release"))
            .expect("Invalid staging directory");
        assert!(root.join("packs.json").is_file() && stage.components().count() == 1);
        let mut cfg: serde_json::Value =
            serde_json::from_str(&std::env::var("TAURI_CONFIG").unwrap_or_else(|_| "{}".into()))
                .unwrap();
        cfg["build"]["frontendDist"] =
            serde_json::json!(std::path::Path::new("../.local/map-release").join(stage));
        std::env::set_var("TAURI_CONFIG", cfg.to_string());
        println!("cargo:rustc-env=TAURI_CONFIG={cfg}");
        println!("cargo:rerun-if-changed={}", root.display());
    }
    cc::Build::new()
        .file("src/stash/ortbridge.c")
        .warnings(false)
        .compile("stash_ort");
    tauri_build::build()
}
