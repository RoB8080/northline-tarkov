use super::*;
use std::os::windows::fs::MetadataExt;
pub(super) fn now() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}
fn hash(s: &str, n: usize) -> bool {
    s.len() == n
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}
pub(super) fn validate(book: &Index) -> Result<()> {
    if book.schema != 2
        || !hash(&book.version, 20)
        || book.maps.len() != BOOK.maps.len()
        || book.navigation["schema"] != "NNV1"
        || !hash(book.navigation["version"].as_str().unwrap_or(""), 64)
    {
        return Err("version");
    }
    for (id, p) in &book.maps {
        let a = BOOK.maps.get(id).ok_or("version")?;
        if a.keys != p.keys || a.files.len() != p.files.len() {
            return Err("version");
        }
        for (f, b) in p.files.iter().zip(&a.files) {
            if f.name != b.name || !(1..=134217728).contains(&f.bytes) || !hash(&f.sha256, 64) {
                return Err("version");
            }
            if f.name.ends_with(".gz") {
                let n = &book.navigation["maps"][id];
                if n["file"] != f.name || n["gzip_bytes"] != f.bytes || n["gzip_sha256"] != f.sha256
                {
                    return Err("version");
                }
            }
        }
    }
    Ok(())
}
pub(super) fn id_for(key: &str) -> Result<&'static str> {
    BOOK.maps
        .iter()
        .find(|(id, p)| **id == key || p.keys.iter().any(|k| k == key))
        .map(|(id, _)| id.as_str())
        .ok_or("version")
}
pub(super) fn clean_meta(path: &Path) -> Option<fs::Metadata> {
    fs::symlink_metadata(path)
        .ok()
        .filter(|m| m.file_attributes() & 0x400 == 0)
}
pub(super) fn size(path: &Path) -> u64 {
    clean_meta(path)
        .filter(|m| m.is_file())
        .map_or(0, |m| m.len())
}
pub(super) fn write_json(path: &Path, v: &Value) -> Result<()> {
    let tmp = path.with_extension(format!("{:x}.tmp", now()));
    let mut f = fs::File::create_new(&tmp).map_err(|_| "disk")?;
    f.write_all(&serde_json::to_vec(v).map_err(|_| "version")?)
        .and_then(|_| f.sync_all())
        .map_err(|_| "disk")?;
    drop(f);
    fs::rename(&tmp, path).map_err(|_| "disk")
}
fn index_at(root: &Path, name: &str) -> Option<(Index, Value)> {
    if size(&root.join(name)) > 262144 {
        return None;
    }
    let mut v: Value = serde_json::from_slice(&lookup(root.into(), name)?).ok()?;
    let index = serde_json::from_value(v["index"].take()).ok()?;
    validate(&index).ok()?;
    Some((index, v))
}
pub(super) fn checked(root: &Path) -> (Index, u64) {
    index_at(root, "checked.json")
        .map(|(i, v)| (i, v["at"].as_u64().unwrap_or(0)))
        .unwrap_or_else(|| (BOOK.clone(), 0))
}
fn pointer(id: &str) -> String {
    format!("{id}-active.json")
}
pub(super) fn active(root: &Path, id: &str) -> (PathBuf, Index) {
    if let Some((idx, v)) = index_at(root, &pointer(id)) {
        if let Some(g) = v["generation"].as_str().filter(|s| hash(s, 16)) {
            let path = root.join(format!("pack-{id}-{g}"));
            if clean_meta(&path).is_some_and(|m| m.is_dir()) {
                return (path, idx);
            }
        }
    }
    (root.into(), BOOK.clone())
}
pub(super) fn work(root: &Path, id: &str, p: &Pack) -> PathBuf {
    root.join(format!(
        "work-{id}-{}",
        &digest(&serde_json::to_vec(p).unwrap())[..16]
    ))
}
pub(super) fn total(p: &Pack) -> u64 {
    p.files.iter().map(|f| f.bytes).sum()
}
pub(super) fn partial(dir: &Path, p: &Pack) -> u64 {
    if !clean_meta(dir).is_some_and(|m| m.is_dir()) {
        return 0;
    }
    p.files
        .iter()
        .map(|f| {
            size(&dir.join(&f.name))
                .max(size(&dir.join(format!("{}.part", f.name))))
                .min(f.bytes)
        })
        .sum()
}
fn remove(path: &Path, erase: bool) -> Result<u64> {
    let n = size(path);
    if erase && clean_meta(path).is_some_and(|m| m.is_file()) {
        fs::remove_file(path).map_err(|_| "disk")?
    }
    Ok(n)
}
// Delete only known payloads and transfer sidecars in our own generated directories.
pub(super) fn sweep(root: &Path, id: &str, erase: bool, only_work: bool) -> Result<u64> {
    let current = active(root, id).0;
    let mut bytes = 0;
    let pack = &BOOK.maps[id];
    if current != root && !only_work {
        for f in &pack.files {
            bytes += remove(&root.join(&f.name), erase)?
        }
    }
    if !root.exists() {
        return Ok(bytes);
    }
    for ent in fs::read_dir(root).map_err(|_| "disk")?.flatten() {
        let path = ent.path();
        let n = ent.file_name();
        let s = n.to_string_lossy();
        if current == path
            || !["work", "import", "pack"].iter().any(|k| {
                s.strip_prefix(&format!("{k}-{id}-"))
                    .is_some_and(|g| hash(g, 16))
            })
            || !clean_meta(&path).is_some_and(|m| m.is_dir())
        {
            continue;
        }
        if only_work && !s.starts_with("work-") {
            continue;
        }
        for f in &pack.files {
            for suffix in ["", ".part", ".part.json"] {
                bytes += remove(&path.join(format!("{}{suffix}", f.name)), erase)?
            }
        }
        if erase {
            let _ = fs::remove_dir(path);
        }
    }
    Ok(bytes)
}
pub(super) fn publish(root: &Path, id: &str, stage: &Path, index: &Index) -> Result<()> {
    let g = format!("{:016x}", now());
    let dest = root.join(format!("pack-{id}-{g}"));
    fs::rename(stage, dest).map_err(|_| "disk")?;
    write_json(
        &root.join(pointer(id)),
        &json!({"index":index,"generation":g}),
    )?;
    let _ = sweep(root, id, true, false);
    Ok(())
}
pub(super) fn delete(root: &Path, id: &str) -> Result<()> {
    for f in &BOOK.maps[id].files {
        remove(&root.join(&f.name), true)?;
    }
    remove(&root.join(pointer(id)), true)?;
    sweep(root, id, true, false)?;
    Ok(())
}
pub(super) fn inventory() -> Result<Value> {
    let root = cache()?;
    directory(&root)?;
    let (index, at) = checked(&root);
    let dirs = local();
    let mut rows = vec![];
    let mut reclaim = 0;
    for (id, p) in &index.maps {
        let (folder, installed) = active(&root, id);
        let old = &installed.maps[id];
        let external_size = external_bytes(&dirs, &p.files);
        let local = external_size > 0;
        let cached = old.files.iter().all(|f| valid(&folder, f));
        let builtin = EMBEDDED && !cached;
        let ready = builtin || cached || p.files.iter().all(|f| external(&dirs, f));
        let stored: u64 = old.files.iter().map(|f| size(&folder.join(&f.name))).sum();
        let bytes = if local {
            external_size
        } else if builtin {
            total(&BOOK.maps[id])
        } else {
            stored
        };
        let current = if builtin { &BOOK.maps[id] } else { old };
        let target = if at == 0 && folder != root { old } else { p };
        let saved = partial(&work(&root, id, target), target);
        reclaim += sweep(&root, id, false, false)?;
        rows.push(json!({"key":p.keys[0],"keys":p.keys,"bytes":total(target),"size":bytes,"stored":stored,"builtin":builtin,"ready":ready,"local":local,"partial":saved,"update":!local&&ready&&at>0&&current!=p}));
    }
    Ok(
        json!({"configured":origin().is_some(),"recovery":recovery().is_some(),"version":index.version,"checkedAt":at,"cleanupBytes":reclaim,"rows":rows,"embedded":EMBEDDED}),
    )
}
