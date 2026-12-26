use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::sync::{Mutex, OnceLock};

static DB: OnceLock<Db> = OnceLock::new();
static GATE: Mutex<()> = Mutex::new(());
fn valid(b: &[u8]) -> bool {
    b.len() == 26905757
        && Sha256::digest(b)
            .iter()
            .map(|x| format!("{x:02x}"))
            .collect::<String>()
            == HASH
}
fn attachments(base: &str, ids: &[&str]) -> Vec<String> {
    static SLOTS: OnceLock<std::collections::HashMap<String, Vec<String>>> = OnceLock::new();
    let slots = SLOTS.get_or_init(|| {
        serde_json::from_reader(flate2::read::GzDecoder::new(
            &include_bytes!("slots.json.gz")[..],
        ))
        .unwrap()
    });
    let mut seen = std::collections::HashSet::from([base.to_string()]);
    let mut todo = vec![base.to_string()];
    let mut parts = Vec::new();
    while let Some(item) = todo.pop() {
        if let Some(allowed) = slots.get(&item) {
            for id in ids {
                if allowed.binary_search_by(|k| k.as_str().cmp(id)).is_ok()
                    && seen.insert(id.to_string())
                {
                    parts.push(id.to_string());
                    todo.push(id.to_string())
                }
            }
        }
    }
    parts
}
#[test]
fn slot_gate() {
    let items = ["5c0e2ff6d174af02a1659d4a", "57347cd0245977445a2d6ff1"];
    assert_eq!(
        attachments("5447a9cd4bdc2dbd208b4567", &items),
        vec![items[0]]
    );
    assert!(attachments("6ac4cfbc99bdd7779608792f", &items).is_empty());
}
fn details(db: &Db, im: Image) -> Value {
    // Segment bright text bands in a player-selected tooltip crop. No fuzzy auto-accept.
    let mut lines = vec![];
    let mut start = None;
    for y in 0..=im.h {
        let lit = y < im.h && (0..im.w).filter(|&x| im.at(x, y)[1] > 142).take(3).count() >= 3;
        if lit {
            start.get_or_insert(y);
        } else if let Some(a) = start.take() {
            if y - a >= 6 && y - a <= 96 {
                lines.push((a, y))
            }
        }
    }
    if lines.is_empty() && im.h <= 120 {
        lines.push((0, im.h))
    }
    let mut result = vec![];
    let mut ids = vec![];
    let mut title = None;
    for (a, b) in lines.into_iter().take(32) {
        let mut left = im.w;
        let mut right = 0;
        for y in a..b {
            for x in 0..im.w {
                if im.at(x, y)[1] > 142 {
                    left = left.min(x);
                    right = right.max(x + 1)
                }
            }
        }
        if right <= left {
            continue;
        }
        let (l, r, top, end) = (
            left.saturating_sub(3),
            (right + 3).min(im.w),
            a.saturating_sub(3),
            (b + 3).min(im.h),
        );
        let w = (((r - l) * 48 / (end - top)).clamp(48, 960) + 7) / 8 * 8;
        let mut input = vec![0.; w * 48 * 3];
        for y in 0..48 {
            for x in 0..w {
                let c = im.at(l + x * (r - l) / w, top + y * (end - top) / 48);
                for k in 0..3 {
                    input[(k * 48 + y) * w + x] = c[2 - k] as f32 / 127.5 - 1.
                }
            }
        }
        let mut dst = vec![0.; w * 2];
        let count = unsafe {
            infer(
                1,
                input.as_mut_ptr(),
                1,
                w as i32,
                dst.as_mut_ptr(),
                dst.len() as i32,
            )
        };
        if count >= 0 {
            continue;
        }
        let (mut prev, mut n, mut score, mut text) = (0, 0, 0., String::new());
        for pair in dst[..(-count) as usize].chunks_exact(2) {
            let id = pair[0] as usize;
            if id > 0 && id != prev {
                text.push_str(&db.letters[id]);
                score += pair[1];
                n += 1
            }
            prev = id
        }
        if n < 2 {
            continue;
        }
        let label = token(&text);
        if score / n as f32 >= 0.92 {
            let hits = db
                .items
                .iter()
                .filter(|q| named(q, &label) || token(q["en"].as_str().unwrap_or("")) == label)
                .filter_map(|q| q["id"].as_str())
                .collect::<std::collections::BTreeSet<_>>();
            if hits.len() == 1 {
                let id = *hits.first().unwrap();
                if result.is_empty() {
                    title = Some(id)
                }
                ids.push(id)
            }
        }
        result.push(text)
    }
    let parts = title.map(|id| attachments(id, &ids)).unwrap_or_default();
    json!({"lines":result,"ids":ids,"title":title,"parts":parts})
}
#[cfg(test)]
mod validation {
    use super::*;
    #[test]
    fn invalid_pack() {
        assert!(!valid(&[]));
        assert!(!valid(&vec![0; 26905757]))
    }
    #[test]
    fn no_path() {
        assert_eq!(
            request(Path::new("."), json!({"op":"load","path":"anything"})),
            Err("invalid")
        )
    }
}
pub fn request(dir: &Path, data: Value) -> Result<Value, &'static str> {
    let op = data["op"].as_str().ok_or("invalid")?;
    if op == "plan" {
        return plan::plan(data);
    }
    if !matches!(op, "status" | "install" | "scan" | "detail") {
        return Err("invalid");
    }
    let _lock = GATE.lock().unwrap_or_else(|e| e.into_inner());
    let file = dir.join("northline-scanner-pack-poc.zip");
    let bytes = || {
        STANDARD
            .decode(data["bytes"].as_str().ok_or("image")?)
            .map_err(|_| "image")
    };
    if op == "install" {
        let b = bytes()?;
        if !valid(&b) {
            return Err("digest");
        }
        fs::create_dir_all(dir).map_err(|_| "disk")?;
        fs::write(&file, b).map_err(|_| "disk")?;
    }
    let result = std::panic::catch_unwind(|| {
        if DB.get().is_none() || matches!(op, "install" | "status") {
            if fs::metadata(&file).map_err(|_| "missing")?.len() != 26905757 {
                return Err("digest");
            }
            let b = fs::read(&file).map_err(|_| "missing")?;
            if !valid(&b) {
                return Err("digest");
            }
            DB.get_or_init(|| Db::open(&unpack(&file, &b)));
        }
        let db = DB.get().unwrap();
        match op {
            "status" | "install" => {
                let mut seen = std::collections::HashSet::new();
                Ok(
                    json!({"catalog":db.items.iter().filter(|q|seen.insert(q["id"].as_str())).collect::<Vec<_>>()}),
                )
            }
            "scan" => Ok(scan(db, &bytes()?, None)),
            "detail" => Ok(details(db, Image::load(&bytes()?))),
            _ => Err("invalid"),
        }
    });
    result.unwrap_or(Err("decode"))
}
