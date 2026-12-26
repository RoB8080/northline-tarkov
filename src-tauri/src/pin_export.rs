use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    io::{self, Write},
    os::windows::fs::MetadataExt,
    path::{Component, Path, PathBuf, Prefix},
    time::{SystemTime, UNIX_EPOCH},
};

fn configured() -> Option<PathBuf> {
    std::env::var_os("NORTHLINE_QA_DIR")
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

// Reject UNC/device paths and junctions, including those above the export folder.
fn directory(root: &Path, create: bool) -> io::Result<()> {
    let mut parts = root.components();
    if !root.is_absolute() || !matches!(parts.next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_))) ||
 !matches!(parts.next(),Some(Component::RootDir)) || root.parent().is_none() ||
 !parts.all(|c|matches!(c,Component::Normal(n) if !n.to_string_lossy().contains(':') && !n.to_string_lossy().ends_with([' ','.']))){
  return Err(io::ErrorKind::InvalidInput.into())
 }
    for p in root.ancestors().collect::<Vec<_>>().into_iter().rev() {
        match fs::symlink_metadata(p) {
            Ok(meta) if meta.is_dir() && meta.file_attributes() & 0x400 == 0 => (),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                if create {
                    fs::create_dir(p)?
                }
            }
            _ => return Err(io::ErrorKind::PermissionDenied.into()),
        }
    }
    Ok(())
}

#[tauri::command]
pub fn qa_enabled() -> bool {
    configured().is_some_and(|p| directory(&p, false).is_ok())
}

fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = fs::File::create_new(path)?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .inspect_err(|_| {
            let _ = fs::remove_file(path);
        })
}

fn save(
    mut data: Value,
    agent: bool,
    qa: Option<PathBuf>,
    home: PathBuf,
) -> Result<String, &'static str> {
    let root = if agent {
        qa.ok_or("disabled")?
    } else {
        home.join("exports")
    };
    let id = data["mapId"].as_str().ok_or("map")?.to_owned();
    let manifest: Value =
        serde_json::from_str(include_str!("../../maps/manifest.json")).map_err(|_| "manifest")?;
    if id.is_empty()
        || !id
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        || !manifest["maps"]
            .as_array()
            .ok_or("manifest")?
            .iter()
            .any(|m| m["key"] == id)
        || data["version"] != 1
    {
        return Err("map");
    }
    let images = data.as_object_mut().ok_or("input")?.remove("images");
    let rows = data["annotations"].as_array_mut().ok_or("rows")?;
    if rows.is_empty() || rows.len() > if agent { 128 } else { 1000 } {
        return Err("count");
    }
    let mut seen = HashSet::new();
    for row in rows.iter_mut() {
        let n = row["id"].as_u64().ok_or("id")?;
        if !(1..=9007199254740991).contains(&n)
            || !seen.insert(n)
            || row["mapId"] != id
            || row["note"].as_str().ok_or("note")?.encode_utf16().count() > 240
            || ![
                &row["scene"],
                &row["world"],
                &row["camera"]["position"],
                &row["camera"]["target"],
            ]
            .iter()
            .all(|p| ["x", "y", "z"].iter().all(|k| p[*k].is_number()))
            || !row["floor"].is_number()
            || !row["cut"].is_object()
        {
            return Err("pin");
        }
        row["image"] = json!(format!("pin_{n:02}.png"));
    }
    let body = serde_json::to_vec_pretty(&json!({"version":1,"mapId":id,"annotations":rows}))
        .map_err(|_| "json")?;
    if body.len() > 3_000_000 {
        return Err("limit");
    }
    let mut files = Vec::new();
    if agent {
        let images = images.as_ref().and_then(Value::as_array).ok_or("images")?;
        if images.len() != rows.len() {
            return Err("images");
        }
        let mut total = body.len();
        for (row, image) in rows.iter().zip(images) {
            let encoded = image.as_str().ok_or("png")?;
            total += encoded.len();
            if total > 48 * 1024 * 1024 {
                return Err("limit");
            }
            let bytes = STANDARD.decode(encoded).map_err(|_| "png")?;
            if bytes.len() > 4 * 1024 * 1024
                || !bytes.starts_with(b"\x89PNG\r\n\x1a\n")
                || !bytes.ends_with(b"IEND\xaeB\x60\x82")
            {
                return Err("png");
            }
            files.push((row["image"].as_str().ok_or("name")?, bytes));
        }
    }
    directory(&root, true).map_err(|_| "directory")?;
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "clock")?;
    let stem = format!("{id}-{}", time.as_millis());
    if !agent {
        let path = root.join(format!("northline-qa-{stem}.json"));
        write_new(&path, &body).map_err(|_| "write")?;
        return Ok(path.display().to_string());
    }
    let path = root.join(format!("{stem}-{:06x}", time.as_nanos() & 0xffffff));
    fs::create_dir(&path).map_err(|_| "directory")?;
    let result = (|| -> io::Result<()> {
        directory(&path, false)?;
        for (name, b) in &files {
            write_new(&path.join(name), b)?
        }
        write_new(&path.join("annotations.json"), &body)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&path);
        return Err("write");
    }
    Ok(path.display().to_string())
}

#[tauri::command]
pub async fn export_pins(data: Value, agent: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        save(data, agent, configured(), crate::paths::home())
    })
    .await
    .map_err(|_| "runtime".to_string())?
    .map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> Value {
        let xyz = json!({"x":1,"y":2,"z":3});
        json!({"mapId":"customs","version":1,"annotations":[{"mapId":"customs","id":1,"note":"test","floor":1,"cut":{"mode":"D"},"camera":{"position":xyz,"target":xyz},"scene":xyz,"world":xyz,"image":"../../bad.png"}],"images":["iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="]})
    }
    #[test]
    fn agent_disabled_without_root() {
        assert_eq!(save(sample(), true, None, PathBuf::new()), Err("disabled"));
    }
    #[test]
    fn reject_unsafe_exports() {
        for s in [
            r"..\outside",
            r"E:\qa\..\outside",
            r"\\server\share",
            r"E:\",
            r"E:\folder:bad",
        ] {
            assert!(directory(Path::new(s), false).is_err())
        }
        let root = std::env::temp_dir();
        for (key, value) in [
            ("mapId", json!("../customs")),
            ("images", json!(["bad"])),
            ("images", json!([])),
        ] {
            let mut data = sample();
            data[key] = value;
            assert!(save(data, true, Some(root.clone()), root.clone()).is_err())
        }
    }
    #[test]
    fn export_roundtrip() {
        let root = std::env::temp_dir().join(format!("nl-export-{}", std::process::id()));
        let a = sample();
        let path = PathBuf::from(save(a.clone(), false, None, root.clone()).unwrap());
        assert_eq!(path.parent().unwrap(), root.join("exports"));
        let folder =
            PathBuf::from(save(a.clone(), true, Some(root.join("qa")), root.clone()).unwrap());
        let raw = fs::read(folder.join("annotations.json")).unwrap();
        assert_eq!(raw, fs::read(path).unwrap());
        let data: Value = serde_json::from_slice(&raw).unwrap();
        assert_eq!(data["annotations"][0]["image"], "pin_01.png");
        assert_eq!(
            data["annotations"][0]["camera"],
            a["annotations"][0]["camera"]
        );
        assert_eq!(
            fs::read(folder.join("pin_01.png")).unwrap(),
            STANDARD.decode(a["images"][0].as_str().unwrap()).unwrap()
        );
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);
        fs::remove_dir_all(root).unwrap();
    }
}
