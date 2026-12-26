mod grid;
use serde_json::{json, Value};
use std::{fs, path::Path, time::Instant};
pub struct Image {
    w: usize,
    h: usize,
    rgb: Vec<u8>,
}
impl Image {
    fn load(file: &[u8]) -> Self {
        let mut d = png::Decoder::new(std::io::Cursor::new(file));
        d.set_transformations(png::Transformations::normalize_to_color8());
        let mut r = d.read_info().unwrap();
        assert!(
            (32..=8192).contains(&r.info().width)
                && (12..=4320).contains(&r.info().height)
                && r.info().width * r.info().height <= 18000000
        );
        let mut rgb = vec![0; r.output_buffer_size().unwrap()];
        let f = r.next_frame(&mut rgb).unwrap();
        rgb.truncate(f.buffer_size());
        match f.color_type {
            png::ColorType::Rgba => {
                rgb = rgb
                    .chunks_exact(4)
                    .flat_map(|a| a[..3].iter().copied())
                    .collect()
            }
            png::ColorType::Rgb => (),
            _ => panic!("RGB PNG required"),
        }
        Self {
            w: f.width as usize,
            h: f.height as usize,
            rgb,
        }
    }
    fn at(&self, x: usize, y: usize) -> [u8; 3] {
        let i = (y * self.w + x) * 3;
        [self.rgb[i], self.rgb[i + 1], self.rgb[i + 2]]
    }
}

use sha2::{Digest, Sha256};
use std::io::Read;
unsafe extern "C" {
    fn init_ort(dll: *const u16, mobile: *const u16, ocr: *const u16) -> i32;
    fn infer(i: i32, input: *mut f32, n: i32, w: i32, result: *mut f32, cap: i32) -> i32;
}
fn unpack(file: &Path, b: &[u8]) -> std::path::PathBuf {
    let digest = HASH;
    let dir = file
        .parent()
        .unwrap()
        .join(format!("scanner-{}", &digest[..16]));
    fs::create_dir_all(&dir).unwrap();
    let mut i = 0;
    while b[i..i + 4] == [80, 75, 3, 4] {
        let u16at = |a: usize| u16::from_le_bytes(b[i + a..i + a + 2].try_into().unwrap()) as usize;
        let u32at = |a: usize| u32::from_le_bytes(b[i + a..i + a + 4].try_into().unwrap()) as usize;
        assert!(matches!(u16at(8), 0 | 8));
        let name = std::str::from_utf8(&b[i + 30..i + 30 + u16at(26)]).unwrap();
        assert!(
            name.chars()
                .all(|c| c.is_ascii_alphanumeric() || "_-.".contains(c))
                && !name.starts_with('.')
        );
        let start = i + 30 + u16at(26) + u16at(28);
        let end = start + u32at(18);
        let mut data = Vec::new();
        if u16at(8) == 0 {
            data.extend_from_slice(&b[start..end])
        } else {
            flate2::read::DeflateDecoder::new(&b[start..end])
                .read_to_end(&mut data)
                .unwrap();
        }
        assert_eq!(crc32fast::hash(&data), u32at(14) as u32);
        let p = dir.join(name);
        if !p.exists() {
            fs::write(&p, &data).unwrap()
        }
        assert!(fs::read(p).unwrap() == data, "pack cache mismatch");
        i = end;
    }
    dir.canonicalize().unwrap()
}
struct Db {
    items: Vec<Value>,
    mask: Vec<i8>,
    mobile: Vec<i8>,
    letters: Vec<String>,
    buckets: std::collections::HashMap<(usize, usize), Vec<usize>>,
    norms: Vec<(f32, f32)>,
}
fn norm(a: &[i8]) -> f32 {
    (a.iter().map(|&x| (x as i32).pow(2)).sum::<i32>() as f32)
        .sqrt()
        .max(1.)
}
fn dot(a: &[i8], b: &[i8]) -> f32 {
    a.iter()
        .zip(b)
        .map(|(&x, &y)| x as i32 * y as i32)
        .sum::<i32>() as f32
}
fn quant(a: &[f32]) -> Vec<i8> {
    let k = 127. / a.iter().map(|v| v.abs()).fold(1e-8, f32::max);
    a.iter().map(|v| (k * v).round() as i8).collect()
}
impl Db {
    fn open(dir: &Path) -> Self {
        let wide = |n: &str| {
            dir.join(n)
                .to_string_lossy()
                .encode_utf16()
                .chain([0])
                .collect::<Vec<_>>()
        };
        assert_eq!(
            unsafe {
                init_ort(
                    wide("onnxruntime.dll").as_ptr(),
                    [0u16].as_ptr(),
                    wide("ocr.onnx").as_ptr(),
                )
            },
            0
        );
        let bytes = |n: &str| fs::read(dir.join(n)).unwrap();
        let mut items: Vec<Value> = serde_json::from_slice(&bytes("items.json")).unwrap();
        let cat: Value = serde_json::from_reader(flate2::read::GzDecoder::new(
            &include_bytes!("catalog.json.gz")[..],
        ))
        .unwrap();
        for i in &mut items {
            let m = &cat[i["id"].as_str().unwrap()];
            i["en"] = m[0].clone();
            i["category"] = m[1].clone();
            i["price"] = m[2].clone();
        }
        let letters = serde_json::from_slice(&bytes("charset.json")).unwrap();
        let weights = |n: &str| bytes(n).into_iter().map(|x| x as i8).collect::<Vec<_>>();
        let (mask, mobile) = (weights("mask.i8"), Vec::<i8>::new());
        let mut buckets = std::collections::HashMap::new();
        for (i, item) in items.iter().enumerate() {
            buckets
                .entry((
                    item["w"].as_u64().unwrap() as usize,
                    item["h"].as_u64().unwrap() as usize,
                ))
                .or_insert_with(Vec::new)
                .push(i)
        }
        let norms = mask
            .chunks_exact(1024)
            .enumerate()
            .map(|(i, a)| {
                (
                    norm(a),
                    if mobile.is_empty() {
                        1.
                    } else {
                        norm(&mobile[i * 576..i * 576 + 576])
                    },
                )
            })
            .collect();
        Self {
            items,
            letters,
            mask,
            mobile,
            buckets,
            norms,
        }
    }
    fn rank(&self, w: usize, h: usize, feat: &[f32], emb: &[f32]) -> Vec<(usize, f32, f32, f32)> {
        let (m, e) = (quant(feat), quant(emb));
        let (n, v) = (norm(&m), norm(&e));
        let mut r = vec![];
        if let Some(ids) = self.buckets.get(&(w, h)) {
            for &i in ids {
                let a = dot(&m, &self.mask[i * 1024..i * 1024 + 1024]) / (n * self.norms[i].0);
                if self.mobile.is_empty() {
                    r.push((i, a, 0., a));
                    continue;
                }
                let b = dot(&e, &self.mobile[i * 576..i * 576 + 576]) / (v * self.norms[i].1);
                r.push((i, a, b, 0.77 * a + 0.23 * b));
            }
        }
        r.sort_unstable_by(|x, y| y.3.total_cmp(&x.3));
        r
    }
}
fn run(i: i32, input: &mut [f32], w: usize) -> Vec<f32> {
    let size = w * 3 * if i == 0 { 96 } else { 48 };
    assert_eq!(input.len() % size, 0);
    let mut result = vec![];
    for batch in input.chunks_mut(16 * size) {
        let n = batch.len() / size;
        let mut dst = vec![0.; n * 576];
        let count = unsafe {
            infer(
                i,
                batch.as_mut_ptr(),
                n as i32,
                w as i32,
                dst.as_mut_ptr(),
                dst.len() as i32,
            )
        };
        assert!(count < 0);
        dst.truncate((-count) as usize);
        result.extend(dst)
    }
    result
}
fn ocr(db: &Db, regions: &[Vec<f32>]) -> Vec<(String, f32)> {
    let mut tensor = regions.concat();
    let result = run(1, &mut tensor, 128);
    if result.is_empty() {
        return vec![];
    }
    result
        .chunks_exact(result.len() / regions.len())
        .map(|line| {
            let (mut prev, mut n, mut score, mut text) = (0, 0, 0., String::new());
            for pair in line.chunks_exact(2) {
                let id = pair[0] as usize;
                if id > 0 && id != prev {
                    text.push_str(&db.letters[id]);
                    score += pair[1];
                    n += 1
                }
                prev = id
            }
            (text, score / n.max(1) as f32)
        })
        .collect()
}
mod features;
use features::Tile;
fn ms(t: Instant) -> f64 {
    (t.elapsed().as_secs_f64() * 100000.).round() / 100.
}
fn scan(db: &Db, file: &[u8], manual: Option<[usize; 6]>) -> Value {
    let start = Instant::now();
    let im = Image::load(file);
    let decode = ms(start);
    let t = Instant::now();
    let dense = if manual.is_none() {
        grid::dense(&im)
    } else {
        None
    };
    let Some(g) = (if let Some(a) = manual {
        grid::manual(&im, a)
    } else {
        dense.or_else(|| grid::locate(&im))
    }) else {
        return json!({"error":"grid_needs_calibration"});
    };
    let boxes = grid::boxes(&im, g, dense.is_some());
    let grid_ms = ms(t);
    let t = Instant::now();
    let tiles: Vec<_> = boxes
        .iter()
        .map(|&[x, y, w, h]| Tile {
            im: &im,
            x: g.x + g.p * x,
            y: g.y + g.p * y,
            w: w * g.p,
            h: h * g.p,
            step: g.p,
        })
        .collect();
    let mut tensor = Vec::with_capacity(if db.mobile.is_empty() { 0 } else { 1 });
    let desc: Vec<_> = tiles.iter().map(|q| q.describe(&mut tensor)).collect();
    let feat_ms = ms(t);
    let t = Instant::now();
    let vecs = if db.mobile.is_empty() {
        vec![0.; 576 * tiles.len()]
    } else {
        run(0, &mut tensor, 96)
    };
    let mobile_ms = ms(t);
    let t = Instant::now();
    let ranks: Vec<_> = boxes
        .iter()
        .enumerate()
        .map(|(i, &[_, _, w, h])| db.rank(w, h, &desc[i], &vecs[i * 576..i * 576 + 576]))
        .collect();
    let rank_ms = ms(t);
    let t = Instant::now();
    let mut regions = vec![];
    let mut jobs = vec![];
    let mut labels = vec![[String::new(), String::new(), String::new()]; tiles.len()];
    let mut conf = vec![[0.; 3]; tiles.len()];
    for (i, r) in ranks.iter().enumerate() {
        if r.is_empty() {
            continue;
        }
        let top = r.iter().map(|a| a.1).fold(-1., f32::max);
        let twin = r
            .iter()
            .any(|a| a.1 >= top - 0.17 && !db.items[a.0]["group"].is_null());
        for j in 0..3 {
            if j == 2 && !twin {
                continue;
            }
            if j == 0 && !twin && top > 0.81 && r.iter().filter(|a| a.1 >= top - 0.09).count() == 1
            {
                continue;
            }
            if j == 1
                && !r
                    .iter()
                    .filter(|v| v.1 >= top - 0.11)
                    .any(|v| db.items[v.0]["stack"].as_u64().unwrap_or(1) > 1)
            {
                continue;
            }
            if let Some(b) = tiles[i].band(j == 1, j == 2) {
                regions.push(b);
                jobs.push((i, j))
            }
        }
    }
    for ((i, j), (s, c)) in jobs.iter().zip(ocr(db, &regions)) {
        labels[*i][*j] = s;
        conf[*i][*j] = c
    }
    let ocr_ms = ms(t);
    let t = Instant::now();
    let mut items = vec![];

    for (i, &[x, y, w, h]) in boxes.iter().enumerate() {
        let r = &ranks[i];
        let f = tiles[i].fir();
        let mut q = json!({"x":x,"y":y,"w":w,"h":h,"fir":if f>0.50{Some(true)}else if f<0.41{Some(false)}else{None},"fir_score":f,"status":"candidates","id":null,"stack":null,"ocr":labels[i],"confidence":0.0,"candidates":[]});
        if let Some(best) = r.first() {
            let number = labels[i][1]
                .trim()
                .parse::<u64>()
                .ok()
                .filter(|v| *v > 0 && conf[i][1] >= 0.8);
            let mut matches = vec![];
            for j in [0, 2] {
                let label = token(&labels[i][j]);
                if (label.chars().count() < 2 && label.is_ascii()) || conf[i][j] < 0.80 {
                    continue;
                }
                for a in r.iter().take_while(|q| q.3 > best.3 - 0.115) {
                    let item = &db.items[a.0];
                    if named(item, &label)
                        && number.map_or(true, |n| n <= item["stack"].as_u64().unwrap_or(1))
                    {
                        matches.push((a, label.clone()))
                    }
                }
            }
            let text = !matches.is_empty()
                && matches
                    .iter()
                    .all(|(a, _)| db.items[a.0]["id"] == db.items[matches[0].0 .0]["id"]);
            let pick = if text { matches[0].0 } else { best };
            let it = &db.items[pick.0];
            let twin = !it["group"].is_null();
            let unresolved = twin
                && (!text
                    || db.items.iter().any(|other| {
                        other["group"] == it["group"]
                            && other["id"] != it["id"]
                            && named(other, &matches[0].1)
                    }));
            q["twin_group"] = it["group"].clone();
            let margin = best.3 - r.get(1).map_or(0., |a| a.3);
            let duplicate = r.iter().take_while(|a| a.3 >= pick.3 - 0.015).any(|a| {
                db.items[a.0]["id"] != it["id"]
                    && a.3 >= pick.3 - 0.015
                    && (!text || db.items[a.0]["n"] == it["n"])
            });
            let suspicious = it["ammo"] == true && !labels[i][1].is_empty() && number.is_none();
            q["rejected_detail"] = json!(if it["preset"] == true {
                "weapon"
            } else if suspicious {
                "occlusion"
            } else if unresolved {
                "twin"
            } else {
                ""
            });
            let ok = !suspicious
                && it["preset"] != true
                && !unresolved
                && !duplicate
                && (!twin || text)
                && ((text && pick.3 > 0.65) || (margin > 0.055 && pick.3 > 0.83 && pick.1 > 0.79));
            q["confidence"] = json!(pick.3);
            q["name"] = it["n"].clone();
            q["margin"] = json!(margin);
            if ok {
                q["status"] = json!("confirmed");
                q["id"] = it["id"].clone()
            }
            q["mask_top"] =
                db.items[r.iter().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0]["id"].clone();
            if !db.mobile.is_empty() {
                q["mobile_top"] =
                    db.items[r.iter().max_by(|a, b| a.2.total_cmp(&b.2)).unwrap().0]["id"].clone();
            }
            q["visual_top"] = db.items[best.0]["id"].clone();
            q["fusion_top"] = it["id"].clone();
            q["candidates"] = json!(std::iter::once(pick)
                .chain(r.iter().filter(|a| a.0 != pick.0))
                .take(3)
                .map(|a| json!([db.items[a.0]["id"], db.items[a.0]["n"], a.3]))
                .collect::<Vec<_>>());
            let max = it["stack"].as_u64().unwrap_or(1);
            if (max > 1 || r.iter().take(8).any(|a| db.items[a.0]["ammo"] == true))
                && conf[i][1] >= 0.8
            {
                if let Ok(v) = labels[i][1].trim().parse::<u64>() {
                    if v > 0
                        && v <= if ok {
                            max
                        } else {
                            r.iter()
                                .take(8)
                                .filter_map(|a| db.items[a.0]["stack"].as_u64())
                                .max()
                                .unwrap_or(1)
                        }
                    {
                        q["stack"] = json!(v)
                    }
                }
            }
        }
        items.push(q)
    }
    let post = ms(t);
    json!({"grid":{"x":g.x,"y":g.y,"cell_px":g.p,"cols":g.cols,"rows":g.rows},"items":items,"timing_ms":{"png":decode,"grid":grid_ms,"features":feat_ms,"embedding":mobile_ms,"rank":rank_ms,"ocr":ocr_ms,"post":post,"total":ms(start)},"ocr_crops":jobs.len()})
}
fn token(s: &str) -> String {
    s.split_whitespace().collect::<String>().to_lowercase()
}
fn named(it: &Value, label: &str) -> bool {
    ["n", "short", "zh"]
        .iter()
        .any(|k| token(it[k].as_str().unwrap_or("")) == label)
}
#[test]
fn suffixes() {
    assert_ne!(token("M855"), token("M855A1"));
    assert_ne!(token("PS12"), token("PS12B"));
    assert_ne!(token("A-1"), token("A1"))
}
#[test]
fn chinese() {
    assert!(named(&json!({"short":"箭形弹"}), "箭形弹"))
}

#[test]
fn contrast_grid_empty() {
    let im = Image {
        w: 800,
        h: 600,
        rgb: vec![42; 800 * 600 * 3],
    };
    assert!(grid::dense(&im).is_none())
}

const HASH: &str = "032b2d1221eac12351a285c7cd395a4dfd29d41cae9024086dfc426e4b117e2e";

mod plan;
mod runtime;
pub use runtime::request;
