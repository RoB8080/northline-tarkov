//! Only signed descriptors can address blobs. The active set is a single atomic pointer file.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::signature::{UnparsedPublicKey, ED25519};
use std::collections::BTreeSet;

#[derive(Clone, Serialize, Deserialize)]
struct Signed {
    payload: String,
    signature: String,
}
#[derive(Deserialize)]
struct Head {
    schema: u8,
    id: String,
    keys: Vec<String>,
    generation: String,
    files: Vec<FileSpec>,
}
type IndexSet = BTreeMap<String, Signed>;
type Heads = BTreeMap<String, Head>;
#[derive(Default, Serialize, Deserialize)]
struct State {
    active: IndexSet,
    index: IndexSet,
    at: u64,
}
#[derive(Deserialize)]
struct Seed {
    index: IndexSet,
    ids: Vec<String>,
}
pub(super) struct Store {
    root: PathBuf,
    origin: Option<String>,
    key: Vec<u8>,
}
fn sha(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}
fn blob(f: &FileSpec) -> FileSpec {
    FileSpec {
        name: f.sha256.clone(),
        ..f.clone()
    }
}
fn head_bytes(h: &Head) -> u64 {
    h.files.iter().map(|f| f.bytes).sum()
}
fn named<'a>(heads: &'a Heads, key: &str) -> Result<&'a Head> {
    heads
        .values()
        .find(|h| h.id == key || h.keys.iter().any(|k| k == key))
        .ok_or("version")
}
static READERS: std::sync::RwLock<()> = std::sync::RwLock::new(());
pub(super) fn open() -> Result<Store> {
    if !cfg!(feature = "iso-store") {
        return Err("version");
    }
    let root = crate::paths::home().join("store");
    protect(&root, &local())?;
    directory(&root.join("blobs"))?;
    let origin = if std::env::var_os("NORTHLINE_CDN_BASE").is_none()
        && std::env::var_os("NORTHLINE_OFFLINE").is_none()
    {
        Some("https://dl.imsjj.xyz".into())
    } else {
        origin()
    };
    let key = STANDARD
        .decode(option_env!("NORTHLINE_STORE_PUBLIC_KEY").ok_or("version")?)
        .map_err(|_| "version")?;
    Ok(Store { root, origin, key })
}
impl Store {
    pub(super) fn root_path(self) -> PathBuf {
        self.root
    }
    fn verify(&self, index: &IndexSet) -> Result<Heads> {
        let verifier = UnparsedPublicKey::new(&ED25519, &self.key);
        let mut heads = Heads::new();
        for (id, s) in index {
            let sig = STANDARD.decode(&s.signature).map_err(|_| "version")?;
            verifier
                .verify(s.payload.as_bytes(), &sig)
                .map_err(|_| "version")?;
            let h: Head = serde_json::from_str(&s.payload).map_err(|_| "version")?;
            if h.schema != 1
                || h.id != *id
                || digest(&serde_json::to_vec(&h.files).map_err(|_| "version")?) != h.generation
                || h.files.is_empty()
                || h.files.len() > 256
                || h.files.iter().any(|f| {
                    !sha(&f.sha256)
                        || f.bytes == 0
                        || f.bytes > 128 * 1024 * 1024
                        || !f
                            .name
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b))
                        || f.name == "progress.json"
                })
                || (id != "data" && h.keys.is_empty())
            {
                return Err("version");
            }
            heads.insert(id.clone(), h);
        }
        Ok(heads)
    }
    fn check_index(&self, index: &IndexSet) -> Result<Heads> {
        if index.len() != 15 || !index.contains_key("data") {
            return Err("version");
        }
        self.verify(index)
    }
    fn state(&self) -> Result<State> {
        let mut s: State = if self.root.join("state.json").exists() {
            serde_json::from_slice(&lookup(self.root.clone(), "state.json").ok_or("disk")?)
                .map_err(|_| "version")?
        } else {
            State::default()
        };
        if let Some(bytes) = lookup(self.root.clone(), "seed.json") {
            let seed: Seed = serde_json::from_slice(&bytes).map_err(|_| "version")?;
            self.check_index(&seed.index)?;
            for id in seed.ids {
                s.active
                    .entry(id.clone())
                    .or_insert(seed.index.get(&id).ok_or("version")?.clone());
            }
            if s.index.is_empty() {
                s.index = seed.index
            }
        }
        if !s.index.is_empty() {
            self.check_index(&s.index)?;
        }
        self.verify(&s.active)?;
        Ok(s)
    }
    fn blobs(&self) -> PathBuf {
        self.root.join("blobs")
    }
    fn publish(&self, s: &State) -> Result<()> {
        let _guard = READERS.write().map_err(|_| "busy")?;
        let heads = self.verify(&s.active)?;
        write_json(&self.root.join("state.json"), &json!(s))?;
        if self.root.join("seed.json").exists() {
            fs::remove_file(self.root.join("seed.json")).map_err(|_| "disk")?;
        }
        let live: BTreeSet<_> = heads
            .values()
            .flat_map(|h| h.files.iter().map(|f| f.sha256.as_str()))
            .collect();
        for entry in fs::read_dir(self.blobs()).map_err(|_| "disk")?.flatten() {
            let n = entry.file_name().to_string_lossy().into_owned();
            if sha(&n) && !live.contains(n.as_str()) && clean_meta(&entry.path()).is_some() {
                fs::remove_file(entry.path()).map_err(|_| "disk")?;
            }
        }
        Ok(())
    }
    fn url(&self, tail: &str) -> Result<String> {
        Ok(format!(
            "{}/data/v1/{tail}",
            self.origin.as_ref().ok_or("offline")?
        ))
    }
    async fn check(&self) -> Result<()> {
        let mut r = client()?
            .get(self.url("manifest.json")?)
            .header("Cache-Control", "no-cache")
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(|_| "network")?;
        if !r.status().is_success() {
            return Err("network");
        }
        let mut buf = Vec::new();
        while let Some(c) = r.chunk().await.map_err(|_| "network")? {
            if buf.len() + c.len() > 524288 {
                return Err("version");
            }
            buf.extend(c)
        }
        let index: IndexSet = serde_json::from_slice(&buf).map_err(|_| "version")?;
        self.check_index(&index)?;
        let mut s = self.state()?;
        s.index = index;
        s.at = (now() / 1_000_000) as u64;
        self.publish(&s)
    }
    fn ready(&self, h: &Head) -> bool {
        h.files.iter().all(|f| valid(&self.blobs(), &blob(f)))
    }
    pub(super) async fn get(
        &self,
        key: &str,
        update: bool,
        report: impl Fn(Value) + Send + Sync,
    ) -> Result<()> {
        // Retry the whole signed group, never mix generations or replace an
        // active group until every file in its replacement has been verified.
        match self.fetch_group(key, update, &report).await {
            Err("missing_blob") => {
                self.check().await?;
                match self.fetch_group(key, true, &report).await {
                    Err("missing_blob") => Err("version"),
                    result => result,
                }
            }
            result => result,
        }
    }
    async fn fetch_group(
        &self,
        key: &str,
        update: bool,
        report: &(impl Fn(Value) + Send + Sync),
    ) -> Result<()> {
        let mut s = self.state()?;
        if s.index.is_empty() {
            self.check().await?;
            s = self.state()?
        }
        let available = self.check_index(&s.index)?;
        let target = named(&available, key)?;
        let id = &target.id;
        if id != "data" && update && external_bytes(&local(), &target.files) > 0 {
            return Err("external");
        }
        if id != "data"
            && local().iter().any(|dir| {
                target
                    .files
                    .iter()
                    .filter(|f| !f.name.starts_with("nav-"))
                    .all(|f| dir.join(&f.name).is_file())
            })
        {
            return Ok(());
        }
        let signed = if update {
            &s.index[id]
        } else {
            s.active.get(id).unwrap_or(&s.index[id])
        }
        .clone();
        let active = self.verify(&s.active)?;
        let h = if update {
            target
        } else {
            active.get(id).unwrap_or(target)
        };
        let total = head_bytes(h);
        let mut done = 0;
        if !update
            && s.active.contains_key(id.as_str())
            && self.ready(h)
            && !self.root.join("seed.json").exists()
        {
            return Ok(());
        }
        let http = client()?;
        for f in &h.files {
            let spec = blob(f);
            let redownload = update
                && id != "data"
                && active
                    .get(id)
                    .is_some_and(|old| old.generation == h.generation);
            if redownload || !valid(&self.blobs(), &spec) {
                let url = self.url(&format!("blobs/{}", f.sha256))?;
                transfer::fetch(&http, &url, &spec, &self.blobs(), |mut p| {
                    p["bytes"] = json!(done + p["bytes"].as_u64().unwrap_or(0));
                    p["total"] = json!(total);
                    report(p)
                })
                .await?;
            }
            done += f.bytes;
        }
        s.active.insert(id.clone(), signed);
        self.publish(&s)
    }
    fn read(&self, name: &str, query: Option<&str>) -> Option<Vec<u8>> {
        let _guard = READERS.read().ok()?;
        let heads = self.verify(&self.state().ok()?.active).ok()?;
        let load = |n: &str| {
            let f = heads
                .values()
                .flat_map(|h| &h.files)
                .find(|f| f.name == n)?;
            let bytes = lookup(self.blobs(), &f.sha256)
                .filter(|b| b.len() as u64 == f.bytes && digest(b) == f.sha256)?;
            if !n.ends_with(".json") {
                return Some(bytes);
            }
            use std::io::Read;
            let mut out = Vec::new();
            const LIMIT: u64 = 128 * 1024 * 1024;
            flate2::read::GzDecoder::new(&bytes[..])
                .take(LIMIT + 1)
                .read_to_end(&mut out)
                .ok()?;
            (out.len() as u64 <= LIMIT).then_some(out)
        };
        if name == "navmesh_manifest.json" {
            return load(&format!("nav-{}.json", query?.strip_prefix("pack=")?));
        }
        let bytes = load(name);
        if !name.ends_with(".json") {
            return bytes;
        }
        if let Some(marks) = load(&format!("marks-{name}")) {
            let Some(mut geometry) = bytes else {
                return Some(marks);
            };
            if geometry.pop() != Some(b'}') || marks.first() != Some(&b'{') {
                return None;
            }
            if marks.len() > 2 {
                geometry.push(b',');
                geometry.extend_from_slice(&marks[1..])
            } else {
                geometry.push(b'}')
            }
            return Some(geometry);
        }
        bytes
    }
    pub(super) fn list(&self) -> Result<Value> {
        let s = self.state()?;
        let heads = self.verify(&s.active)?;
        let mut rows = vec![];
        for (id, h) in self.check_index(&s.index)? {
            if id == "data" {
                continue;
            }
            let old = heads.get(&id);
            let external_size = external_bytes(&local(), &h.files);
            let external = local().iter().any(|dir| {
                h.files
                    .iter()
                    .filter(|f| !f.name.starts_with("nav-"))
                    .all(|f| dir.join(&f.name).is_file())
            });
            // Inventory is a size probe. get/read validate content before use.
            let ready = external
                || old.is_some_and(|o| {
                    o.files
                        .iter()
                        .all(|f| size(&self.blobs().join(&f.sha256)) == f.bytes)
                });
            rows.push(json!({"key":h.keys[0],"keys":h.keys,"bytes":head_bytes(&h),"size":if external_size>0{external_size}else{old.map_or(0,|o|o.files.iter().map(|f|size(&self.blobs().join(&f.sha256))).sum())},"ready":ready,"local":external_size>0,"update":external_size==0&&old.is_some_and(|o|o.generation!=h.generation)}))
        }
        Ok(
            json!({"pool":true,"configured":self.origin.is_some(),"version":digest(&serde_json::to_vec(&s.index).unwrap()),"checkedAt":s.at,"cleanupBytes":0,"embedded":false,"rows":rows}),
        )
    }
    pub(super) fn remove(&self, key: Option<&str>) -> Result<()> {
        let mut s = self.state()?;
        if let Some(key) = key {
            let heads = self.check_index(&s.index)?;
            let h = named(&heads, key)?;
            if external_bytes(&local(), &h.files) > 0 {
                return Err("external");
            }
            let id = &h.id;
            if id == "data" {
                return Err("version");
            }
            s.active.remove(id);
        }
        self.publish(&s)
    }
    fn status(&self) -> Result<Value> {
        let s = self.state()?;
        let heads = self.verify(&s.active)?;
        let index = self.verify(&s.index)?;
        let h = heads.get("data");
        Ok(
            json!({"ready":h.is_some_and(|v|self.ready(v)),"generation":h.map(|v|&v.generation),"update":index.get("data").map(|v|&v.generation)!=h.map(|v|&v.generation)}),
        )
    }
}
pub(crate) fn resolve(name: &str, q: Option<&str>) -> Option<Vec<u8>> {
    open().ok()?.read(name, q)
}
#[tauri::command]
pub async fn data_status() -> Result<Value> {
    open()?.status()
}
#[tauri::command]
pub async fn data_check() -> Result<()> {
    let _lock = GATE.write().await;
    open()?.check().await
}
#[tauri::command]
pub async fn data_get() -> Result<()> {
    let _lock = GATE.write().await;
    open()?.get("data", true, |_| {}).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_lowercase_digests() {
        assert!(sha(&"b".repeat(64)));
        for value in ["../progress.json", &"A".repeat(64), &"f".repeat(63)] {
            assert!(!sha(value))
        }
    }
    #[test]
    #[ignore = "run via npm run test:store with isolated HTTP origin"]
    fn signed_pool_lifecycle() {
        let path = PathBuf::from(std::env::var_os("ISO_TEST_ROOT").unwrap());
        assert!(path.ends_with("NorthlineData/store"));
        let url = std::env::var("ISO_TEST_URL").unwrap();
        assert!(url.starts_with("http://127.0.0.1:"));
        let store = Store {
            root: path,
            origin: Some(url),
            key: STANDARD
                .decode(std::env::var("ISO_TEST_PUB").unwrap())
                .unwrap(),
        };
        tauri::async_runtime::block_on(async {
            let initial = store.state().unwrap();
            let old = store.verify(&initial.active).unwrap();
            assert_eq!(old.len(), 12);
            assert_eq!(store.list().unwrap()["rows"].as_array().unwrap().len(), 14);
            for h in old.values() {
                assert!(store.ready(h))
            }
            for id in ["end_of_line", "labs", "labyrinth"] {
                assert!(!old.contains_key(id))
            }
            let read = |name| store.read(name, None).unwrap();
            let map: Value = serde_json::from_slice(&read("customs.json")).unwrap();
            assert!(map["marksByMode"].is_object());
            for name in [
                "regular.pack",
                "pve.pack",
                "pvp-season.pack",
                "shared.pack",
                "tasks.json",
                "customs.loot.json",
                "loot-tables.json",
            ] {
                assert!(!read(name).is_empty())
            }
            let before = store.status().unwrap()["generation"].clone();
            store.check().await.unwrap();
            assert_eq!(store.status().unwrap()["generation"], before);
            for key in ["data", "customs"] {
                store.get(key, true, |_| {}).await.unwrap()
            }
            assert_ne!(store.status().unwrap()["generation"], before);
            let changed: Value = serde_json::from_slice(&read("tasks.json")).unwrap();
            assert_eq!(changed[0]["name"], "Updated test task");
            let changed: Value = serde_json::from_slice(&read("customs.json")).unwrap();
            assert_eq!(changed["testGeneration"], 2);
            let active = store.verify(&store.state().unwrap().active).unwrap();
            let live: BTreeSet<_> = active
                .values()
                .flat_map(|h| h.files.iter().map(|f| &f.sha256))
                .collect();
            assert_eq!(fs::read_dir(store.blobs()).unwrap().count(), live.len());
            let mut removed = 0;
            for h in old.values() {
                for f in &h.files {
                    if !live.contains(&f.sha256) {
                        removed += 1;
                        assert!(!store.blobs().join(&f.sha256).exists())
                    }
                }
            }
            assert_eq!(removed, 2);
            let path = store.blobs().join(&active["customs"].files[0].sha256);
            fs::remove_file(&path).unwrap();
            store.get("customs", false, |_| {}).await.unwrap();
            assert!(store.ready(&active["customs"]));
            let missing = &active["data"]
                .files
                .iter()
                .find(|f| f.name == "shared.pack")
                .unwrap()
                .sha256;
            fs::remove_file(store.blobs().join(missing)).unwrap();
            assert_eq!(store.status().unwrap()["ready"], false);
            store.get("data", true, |_| {}).await.unwrap();
            assert_eq!(store.status().unwrap()["ready"], true);
            assert!(store.remove(Some("../customs")).is_err());
            assert!(store.remove(Some("data")).is_err());
            store.get("customs", true, |_| {}).await.unwrap();
            store.remove(Some("customs")).unwrap();
            assert!(store.read("customs-v3.bin", None).is_none());
            assert!(store.read("tasks.json", None).is_some());
            store.get("customs", false, |_| {}).await.unwrap();
            assert!(store.ready(&active["customs"]));
            let snapshot = fs::read(store.root.join("state.json")).unwrap();
            assert_eq!(store.check().await, Err("version"));
            assert_eq!(snapshot, fs::read(store.root.join("state.json")).unwrap());
            println!("starter=11 + data, changed=2, gc={removed}, live={}, repaired=2, bad signature rejected",live.len());
        })
    }
}
