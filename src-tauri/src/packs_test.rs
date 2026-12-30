use super::*;
#[cfg(feature = "slim-maps")]
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};

#[test]
fn no_placeholder_or_remote_cleartext() {
    for url in [
        "",
        "http://assets.host.net",
        "https://example.com",
        "https://x.invalid",
        "https://example.org/x",
        "https://user@assets.host.net",
        "file:///tmp",
        "https://host.dev?a",
    ] {
        assert_eq!(base(url), None)
    }
    assert_eq!(
        base("http://127.0.0.1:9865/").unwrap(),
        "http://127.0.0.1:9865"
    );
    assert_eq!(
        base("https://assets.host.net/game/").unwrap(),
        "https://assets.host.net/game"
    );
}

#[test]
#[cfg(feature = "slim-maps")]
fn release_cdn() {
    let Ok(dir) = std::env::var("NORTHLINE_TEST_CDN") else {
        return;
    };
    let sandbox = PathBuf::from(dir);
    assert!(sandbox.join("test-only").is_file() && local().is_empty());
    assert_eq!(
        sandbox,
        PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap())
    );
    let root = cache().unwrap();
    let cdn = PathBuf::from(std::env::var_os("NORTHLINE_TEST_PACKS").unwrap());
    let count = Arc::new(AtomicUsize::new(0));
    let get = |key: &str| {
        let n = count.clone();
        pack_get(
            key.into(),
            key.into(),
            false,
            Channel::new(move |body| {
                if let tauri::ipc::InvokeResponseBody::Json(data) = body {
                    let msg: Value = serde_json::from_str(&data).unwrap();
                    assert!(msg["bytes"].as_u64().unwrap() <= msg["total"].as_u64().unwrap());
                    n.fetch_add(1, Ordering::Relaxed);
                }
                Ok(())
            }),
        )
    };
    tauri::async_runtime::block_on(async {
        pack_check().await.unwrap();
        get("customs").await.unwrap();
        let before = count.load(Ordering::Relaxed);
        assert!(before > 3);
        get("customs").await.unwrap();
        assert_eq!(before, count.load(Ordering::Relaxed));
        let handles: Vec<_> = BOOK.maps.keys().map(|k| tokio::spawn(get(k))).collect();
        for h in handles {
            h.await.unwrap().unwrap()
        }
        let rows = pack_list().await.unwrap();
        assert!(rows["rows"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["ready"] == true));
        println!(
            "14 packs verified, {} IPC events",
            count.load(Ordering::Relaxed)
        );
        for p in BOOK.maps.values() {
            for f in &p.files {
                assert_eq!(digest(&resolve(&f.name, None).unwrap()), f.sha256)
            }
        }
        let id = "customs";
        let p = &BOOK.maps[id];
        let old = active(&root, id).0;
        let mut next = BOOK.clone();
        next.maps.get_mut(id).unwrap().files[0].sha256 = "a".repeat(64);
        write_json(&root.join("checked.json"), &json!({"at":1,"index":next})).unwrap();
        assert!(inventory().unwrap()["rows"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["key"] == id && r["update"] == true));
        get(id).await.unwrap();
        assert_eq!(active(&root, id).0, old);
        assert!(install(id, true, |_| {}).await.is_err());
        assert_eq!(active(&root, id).0, old);
        pack_check().await.unwrap();
        pack_delete(id.into()).await.unwrap();
        assert!(!old.exists());
        let stage = work(&root, id, p);
        directory(&stage).unwrap();
        fs::write(stage.join(format!("{}.part", p.files[0].name)), b"test").unwrap();
        assert!(inventory().unwrap()["cleanupBytes"].as_u64().unwrap() >= 4);
        pack_clean(None).await.unwrap();
        assert!(!stage.exists());
        offline::import(
            &cdn.join("releases/Northline-map-customs.zip"),
            &root,
            |_| {},
        )
        .unwrap();
        assert!(active(&root, id).0.is_dir());
        let prior = active(&root, id).0;
        assert!(offline::import(&sandbox.join("bad.zip"), &root, |_| {}).is_err());
        assert_eq!(active(&root, id).0, prior);
        offline::import(&cdn.join("releases/Northline-maps.zip"), &root, |_| {}).unwrap();
        assert!(!prior.exists());
        let raw = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("dist/maps");
        offline::import(&raw, &root, |_| {}).unwrap();
        for (k, p) in &BOOK.maps {
            let folder = active(&root, k).0;
            assert!(p
                .files
                .iter()
                .all(|f| valid(&folder, f) && external(std::slice::from_ref(&raw), f)));
        }
        println!(
            "Verified ZIP, full ZIP, raw directory, stale cleanup, failed update preservation"
        );
    });
}

#[test]
fn protect_external_sources_and_reject_unknown_names() {
    let dir = std::env::temp_dir().join(format!("nl-maps-{}-{}", std::process::id(), now()));
    fs::create_dir(&dir).unwrap();
    let source = dir.join("customs.json");
    fs::write(&source, b"sample").unwrap();
    let map = Pack {
        keys: vec!["customs".into()],
        files: vec![FileSpec {
            name: "customs.json".into(),
            bytes: 6,
            sha256: digest(b"sample"),
        }],
    };
    let dirs = std::slice::from_ref(&dir);
    assert_eq!(external_bytes(dirs, &map.files), 6);
    assert_eq!(guard_map(&map, dirs), Err("external"));
    assert!(guard_map(&map, &[]).is_ok());
    assert!(protect(&dir, dirs).is_err());
    assert!(protect(&dir.join("cache"), dirs).is_err());
    assert!(protect(dir.parent().unwrap(), dirs).is_err());
    for bad in ["..", "../customs", "data", "customs.json", "C:/tmp"] {
        assert!(id_for(bad).is_err())
    }
    assert_eq!(fs::read(&source).unwrap(), b"sample");
    fs::remove_file(source).unwrap();
    fs::remove_dir(dir).unwrap()
}
#[test]
#[cfg(all(
    feature = "custom-protocol",
    not(any(feature = "iso-store", feature = "slim-maps"))
))]
fn embedded_map_inventory_is_not_an_empty_stub() {
    assert_eq!(BOOK.maps.len(), 14);
    validate(&BOOK).unwrap();
    assert_eq!(id_for("night-factory"), id_for("factory"));
    assert!(BOOK.maps.values().all(|p| total(p) > 0));
}
