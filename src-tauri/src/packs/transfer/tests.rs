use super::*;
use std::{
    io::{BufRead, BufReader},
    net::TcpListener,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    thread,
};

struct Fixture {
    dir: PathBuf,
    spec: FileSpec,
    client: Client,
}

impl Fixture {
    fn new() -> Self {
        static SERIAL: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "northline-transfer-{}-{}",
            std::process::id(),
            SERIAL.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        Self {
            dir,
            spec: FileSpec {
                name: "map.bin".into(),
                bytes: 4,
                sha256: hex(&Sha256::digest(b"good")),
            },
            client: Client::builder()
                .no_proxy()
                .timeout(Duration::from_secs(3))
                .build()
                .unwrap(),
        }
    }

    fn seed(&self, url: &str) {
        Paths::new(&self.dir, &self.spec.name)
            .unwrap()
            .begin(&self.spec, url, Some("\"v1\"".into()))
            .unwrap()
            .write_all(b"go")
            .unwrap();
    }

    fn installed(&self) {
        assert_eq!(fs::read(self.dir.join("map.bin")).unwrap(), b"good");
        assert_eq!(fs::read_dir(&self.dir).unwrap().count(), 1);
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

const CUT: &str = "200 OK\r\nContent-Length: 4\r\nETag: \"v1\"\r\n\r\ngo";
const PART: &str = "206 Partial Content\r\nContent-Range: bytes 2-3/4\r\nContent-Length: 2\r\nETag: \"v1\"\r\n\r\nod";
const FULL: &str = "200 OK\r\nContent-Length: 4\r\nETag: \"v2\"\r\n\r\ngood";

fn serve(responses: Vec<&'static str>) -> (String, thread::JoinHandle<Vec<String>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/map.bin", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        let mut requests = Vec::new();
        for response in responses {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = String::new();
            let mut reader = BufReader::new(&stream);
            while reader.read_line(&mut request).unwrap() > 0 && !request.ends_with("\r\n\r\n") {}
            requests.push(request.to_ascii_lowercase());
            write!(stream, "HTTP/1.1 {response}").unwrap();
        }
        requests
    });
    (url, server)
}

#[test]
fn truncated_body_resumes_on_retry() {
    tauri::async_runtime::block_on(async {
        let t = Fixture::new();
        let (url, server) = serve(vec![CUT, PART]);
        let events = Mutex::new(Vec::new());
        fetch(&t.client, &url, &t.spec, &t.dir, |v| {
            events.lock().unwrap().push(v)
        })
        .await
        .unwrap();
        let requests = server.join().unwrap();
        assert!(requests[1].contains("range: bytes=2-\r\n"));
        assert!(requests[1].contains("if-range: \"v1\"\r\n"));
        let events = events.into_inner().unwrap();
        assert!(events
            .iter()
            .any(|v| v["state"] == "retrying" && v["retry"] == 1));
        assert!(events.iter().any(|v| v["resumed"] == true
            && v["bytes"] == 4
            && v["eta"] == 0
            && v["speed"].as_u64().unwrap() > 0));
        t.installed();
    });
}

#[test]
fn restart_rejects_changed_validator_or_wrong_range() {
    tauri::async_runtime::block_on(async {
        for response in [
            "416 Range Not Satisfiable\r\nContent-Length: 0\r\n\r\n",
            "206 Partial Content\r\nContent-Range: bytes 2-3/4\r\nETag: \"v2\"\r\nContent-Length: 2\r\n\r\nod",
            "206 Partial Content\r\nContent-Range: bytes 1-2/4\r\nETag: \"v1\"\r\nContent-Length: 2\r\n\r\nod",
            FULL,
        ] {
            let t=Fixture::new();
            let (url,server)=serve(if response==FULL {vec![FULL]} else {vec![response,FULL]});
            t.seed(&url);
            fetch(&t.client,&url,&t.spec,&t.dir,|_|{}).await.unwrap();
            let requests=server.join().unwrap();
            assert!(requests[0].contains("range: bytes=2-"));
            if response!=FULL {assert!(!requests[1].contains("range:"));}
            t.installed();
        }
    });
}

#[test]
fn abort_during_backoff_preserves_checkpoint() {
    tauri::async_runtime::block_on(async {
        let t = Fixture::new();
        let (url, server) = serve(vec![CUT, PART]);
        let (signal, ready) = tokio::sync::oneshot::channel();
        let signal = Mutex::new(Some(signal));
        let (client, src, spec, dir) =
            (t.client.clone(), url.clone(), t.spec.clone(), t.dir.clone());
        let task = tokio::spawn(async move {
            fetch(&client, &src, &spec, &dir, |v| {
                if v["state"] == "retrying" {
                    if let Some(tx) = signal.lock().unwrap().take() {
                        let _ = tx.send(());
                    }
                }
            })
            .await
        });
        ready.await.unwrap();
        task.abort();
        assert!(task.await.unwrap_err().is_cancelled());
        assert_eq!(fs::read(t.dir.join("map.bin.part")).unwrap(), b"go");
        fetch(&t.client, &url, &t.spec, &t.dir, |_| {})
            .await
            .unwrap();
        assert!(server.join().unwrap()[1].contains("range: bytes=2-"));
        t.installed();
    });
}

#[test]
fn retry_budget_keeps_existing_bytes() {
    tauri::async_runtime::block_on(async {
        let t = Fixture::new();
        let (url, server) = serve(vec!["503 Unavailable\r\nContent-Length: 0\r\n\r\n"; 4]);
        t.seed(&url);
        assert_eq!(
            fetch(&t.client, &url, &t.spec, &t.dir, |_| {}).await,
            Err("network")
        );
        assert_eq!(server.join().unwrap().len(), 4);
        assert_eq!(fs::read(t.dir.join("map.bin.part")).unwrap(), b"go");
    });
}

#[test]
fn unsafe_paths_and_oversize_bodies_are_rejected() {
    tauri::async_runtime::block_on(async {
        let t = Fixture::new();
        for name in ["..", "../map", "a\\b", "A:stream", "NUL.bin"] {
            assert!(Paths::new(&t.dir, name).is_err());
        }
        let (url, server) = serve(vec!["200 OK\r\nContent-Length: 5\r\n\r\ngoods"]);
        assert_eq!(
            fetch(&t.client, &url, &t.spec, &t.dir, |_| {}).await,
            Err("hash")
        );
        server.join().unwrap();
        assert_eq!(fs::read_dir(&t.dir).unwrap().count(), 0);
    });
}

#[test]
fn stale_sidecar_and_bad_hash_leave_old_installation_intact() {
    tauri::async_runtime::block_on(async {
        let t = Fixture::new();
        t.seed("http://127.0.0.1/old/map.bin");
        let dest = t.dir.join(&t.spec.name);
        fs::write(&dest, b"prev").unwrap();
        let (url, server) = serve(vec!["200 OK\r\nContent-Length: 4\r\n\r\nfail"]);
        assert_eq!(
            fetch(&t.client, &url, &t.spec, &t.dir, |_| {}).await,
            Err("hash")
        );
        assert!(!server.join().unwrap()[0].contains("range:"));
        assert_eq!(fs::read(dest).unwrap(), b"prev");
        assert_eq!(fs::read_dir(&t.dir).unwrap().count(), 1);
    });
}

#[test]
fn complete_checkpoint_installs_offline() {
    tauri::async_runtime::block_on(async {
        let t = Fixture::new();
        let url = "http://127.0.0.1:0/map.bin";
        t.seed(url);
        fs::write(t.dir.join("map.bin.part"), b"good").unwrap();
        fetch(&t.client, url, &t.spec, &t.dir, |event| {
            assert!(event["state"] == "verifying" || event["state"] == "installing");
        })
        .await
        .unwrap();
        t.installed();
    });
}
