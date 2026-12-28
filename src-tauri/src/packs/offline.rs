use super::*;
use std::{collections::BTreeSet, io::Read};
pub(super) fn import(path: &Path, root: &Path, report: impl Fn(Value)) -> Result<()> {
    let meta = clean_meta(path).ok_or("disk")?;
    let mut archive = if meta.is_dir() {
        None
    } else {
        if !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("zip"))
            || meta.len() > 1073741824
        {
            return Err("version");
        }
        Some(
            zip::ZipArchive::new(fs::File::open(path).map_err(|_| "disk")?)
                .map_err(|_| "version")?,
        )
    };
    let mut names = BTreeSet::new();
    let mut doc = Vec::new();
    if let Some(z) = &mut archive {
        if z.len() > 128 {
            return Err("version");
        }
        for i in 0..z.len() {
            let mut f = z.by_index(i).map_err(|_| "version")?;
            if !f.is_file()
                || f.is_symlink()
                || !names.insert(f.name().map_err(|_| "version")?.into_owned())
                || f.size() > 134217728
            {
                return Err("version");
            }
            if f.name().map_err(|_| "version")? == "manifest.json" {
                if f.size() > 196608 {
                    return Err("version");
                }
                f.read_to_end(&mut doc).map_err(|_| "hash")?;
            }
        }
    } else {
        for e in fs::read_dir(path).map_err(|_| "disk")? {
            let e = e.map_err(|_| "disk")?;
            if !clean_meta(&e.path()).is_some_and(|m| m.is_file()) {
                return Err("version");
            }
            let name = e.file_name().into_string().map_err(|_| "version")?;
            if matches!(
                name.as_str(),
                "boss-spawns.json"
                    | "progress.json"
                    | "tasks.json"
                    | "transit.json"
                    | "raid-minutes.json"
                    | "navmesh_manifest.json"
                    | "v3-manifest.json"
                    | "the-lab.-1.webp"
                    | "the-lab.1.webp"
                    | "the-lab.2.webp"
                    | "the-labyrinth.1.webp"
            ) {
                continue;
            }
            names.insert(name);
        }
        doc = lookup(path.into(), "manifest.json").ok_or("version")?;
    }
    if !names.remove("manifest.json") || doc.len() > 196608 {
        return Err("version");
    }
    let v: Value = serde_json::from_slice(&doc).map_err(|_| "version")?;
    let mut idx: Index = if archive.is_none() && v["maps"].is_array() {
        BOOK.clone()
    } else {
        serde_json::from_value(v).map_err(|_| "version")?
    };
    if idx.maps.len() == 1 {
        let id = idx.maps.keys().next().unwrap().clone();
        if !BOOK.maps.contains_key(&id) {
            return Err("version");
        }
        for (key, group) in &BOOK.maps {
            if *key != id {
                if group.files.iter().any(|f| names.contains(&f.name)) {
                    return Err("version");
                }
                idx.maps.insert(key.clone(), group.clone());
                idx.navigation
                    .get_mut("maps")
                    .and_then(Value::as_object_mut)
                    .ok_or("version")?
                    .insert(key.clone(), BOOK.navigation["maps"][key].clone());
            }
        }
    }
    validate(&idx)?;
    // Never join archive paths. Only names from the compiled catalogue reach disk.
    let mut stages = vec![];
    let mut bytes = 0;
    let mut all = 0;
    for (id, p) in &idx.maps {
        if p.files.iter().any(|f| names.contains(&f.name)) {
            if !p.files.iter().all(|f| names.remove(&f.name)) {
                return Err("version");
            }
            all += total(p);
            stages.push((id, root.join(format!("import-{id}-{:016x}", now()))));
        }
    }
    if !names.is_empty() || stages.is_empty() {
        return Err("version");
    }
    directory(root)?;
    let mut buf = vec![0u8; 131072];
    for (id, stage) in &stages {
        fs::create_dir(stage).map_err(|_| "disk")?;
        let p = &idx.maps[*id];
        for f in &p.files {
            let mut source: Box<dyn Read + '_> = if let Some(z) = &mut archive {
                let entry = z.by_name(&f.name).map_err(|_| "version")?;
                if entry.size() != f.bytes {
                    return Err("hash");
                }
                Box::new(entry)
            } else {
                Box::new(fs::File::open(path.join(&f.name)).map_err(|_| "disk")?)
            };
            let mut out = fs::File::create_new(stage.join(&f.name)).map_err(|_| "disk")?;
            let mut hash = Sha256::new();
            let mut n = 0;
            loop {
                let count = source.read(&mut buf).map_err(|_| "hash")?;
                if count == 0 {
                    break;
                }
                n += count as u64;
                if n > f.bytes {
                    return Err("hash");
                }
                out.write_all(&buf[..count]).map_err(|_| "disk")?;
                hash.update(&buf[..count]);
                bytes += count as u64;
                if bytes % 1048576 < count as u64 || n == f.bytes {
                    report(json!({"state":"importing","key":p.keys[0],"bytes":bytes,"total":all}))
                }
            }
            if n != f.bytes || hex(&hash.finalize()) != f.sha256 {
                return Err("hash");
            }
            out.sync_all().map_err(|_| "disk")?;
        }
    }
    for (id, stage) in stages {
        publish(root, id, &stage, &idx)?
    }
    Ok(())
}
