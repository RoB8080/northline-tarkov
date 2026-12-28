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
fn download_transaction() {
    use std::{
        io::{BufRead, BufReader},
        net::TcpListener,
    };
    let root = std::env::temp_dir().join(format!("northline-packs-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let file = FileSpec {
        name: "trial-v3.bin".into(),
        bytes: 4,
        sha256: digest(b"good"),
    };
    let pack = Pack {
        keys: vec!["trial".into(), "night".into()],
        files: vec![file.clone()],
    };
    let index = Index {
        schema: 1,
        version: "a".into(),
        maps: BTreeMap::from([("trial".into(), pack)]),
    };
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let cdn = Some(format!("http://{}", listener.local_addr().unwrap()));
    let manifest = format!(
        r#"{{"schema":1,"version":"a","maps":{{"trial":{{"keys":["trial","night"],"files":[{{"name":"trial-v3.bin","bytes":4,"sha256":"{}"}}]}}}}}}"#,
        file.sha256
    );
    let server = std::thread::spawn(move || {
        for data in ["{}", manifest.as_str(), "fail", manifest.as_str(), "good"] {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = String::new();
            BufReader::new(&stream).read_line(&mut request).unwrap();
            assert!(request.starts_with(if data.len() == 4 {
                "GET /packs/a/trial-v3.bin "
            } else {
                "GET /packs/manifest.json "
            }));
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                data.len(),
                data
            )
            .unwrap();
        }
    });
    let path = root.join(&file.name);
    fs::write(&path, b"prev").unwrap();
    tauri::async_runtime::block_on(async {
        let get = || download(&index, &[], &root, cdn.clone(), "night", false, |_, _| {});
        assert_eq!(
            download(&index, &[], &root, None, "night", false, |_, _| {}).await,
            Err("offline")
        );
        assert_eq!(get().await, Err("version"));
        assert_eq!(get().await, Err("hash"));
        assert_eq!(fs::read(&path).unwrap(), b"prev");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
        get().await.unwrap();
        server.join().unwrap();
        get().await.unwrap();
        assert!(valid(&root, &file));
        assert_eq!(
            download(&index, &[], &root, cdn, "night", true, |_, _| {}).await,
            Err("network")
        );
        assert!(delete(&index, "../trial", &root).is_err());
        delete(&index, "trial", &root).unwrap();
    });
    fs::remove_dir(root).unwrap();
}

#[cfg(feature = "slim-maps")]
#[test]
fn release_cdn() {
    let Some(path) = std::env::var_os("NORTHLINE_TEST_CDN") else {
        return;
    };
    let sandbox = PathBuf::from(path);
    assert_eq!(cache().unwrap(), sandbox.join("Northline/maps"));
    assert!(sandbox.join("test-only").is_file() && local().is_empty());
    let root = cache().unwrap();
    let first = "customs";
    let count = Arc::new(AtomicUsize::new(0));
    let get = |key: &str| {
        let n = count.clone();
        pack_get(
            "run".into(),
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
        assert_eq!(BOOK.maps.len(), 14);
        assert_eq!(get(first).await, Err("network"));
        let pending = tokio::spawn(get(first));
        tokio::time::sleep(Duration::from_millis(120)).await;
        pack_cancel("run".into());
        assert_eq!(pending.await.unwrap(), Err("cancel"));
        assert!(!root.exists() || fs::read_dir(&root).unwrap().next().is_none());
        get(first).await.unwrap();
        assert!(count.load(Ordering::Relaxed) > 3);
        for f in &BOOK.maps[first].files {
            let mut res = tauri::http::Response::new(std::borrow::Cow::Borrowed(&b"stub"[..]));
            crate::map_assets::serve(
                tauri::http::Request::get(format!("/maps/{}", f.name))
                    .body(vec![])
                    .unwrap(),
                &mut res,
            );
            assert_eq!(digest(res.body()), f.sha256);
        }
        let before = count.load(Ordering::Relaxed);
        get(first).await.unwrap();
        assert_eq!(before, count.load(Ordering::Relaxed));
        get("*").await.unwrap();
        let report = pack_list().await.unwrap();
        assert!(report["rows"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["ready"] == true));
        println!(
            "14 maps, {} progress events, {} bytes",
            count.load(Ordering::Relaxed),
            report["rows"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v["size"].as_u64().unwrap())
                .sum::<u64>()
        );
        let portable = sandbox.join("maps");
        fs::rename(&root, &portable).unwrap();
        download(
            &BOOK,
            std::slice::from_ref(&portable),
            &root,
            None,
            "*",
            false,
            |_, _| panic!("unexpected request"),
        )
        .await
        .unwrap();
        fs::rename(portable, &root).unwrap();
        pack_delete(first.into()).await.unwrap();
        assert!(BOOK.maps[first]
            .files
            .iter()
            .all(|f| !root.join(&f.name).exists()));
        get(first).await.unwrap();
    });
}
