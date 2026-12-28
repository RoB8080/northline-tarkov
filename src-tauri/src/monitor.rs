//! Read-only session reducer and screenshot metadata, independent of Tauri.
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

#[derive(Default)]
pub struct Session {
    pub pve: bool,
    pvp: bool,
    pub scene: String,
    pub active: bool,
    pub start: String,
    profile: Option<u64>,
    listed: Option<u64>,
}

fn timestamp(s: &str) -> Option<u64> {
    let mut n = 0;
    for (a, b) in [(0, 4), (5, 7), (8, 10), (11, 13), (14, 16), (17, 19)] {
        let v = s.get(a..b)?.parse::<u64>().ok()?;
        n = n * 100 + v;
    }
    Some(n)
}
// Application timestamps are local wall time. File modified times are UTC.
pub(crate) fn game_started(stamp: &str) -> Option<SystemTime> {
    use windows_sys::Win32::{Foundation::{FILETIME,SYSTEMTIME},System::Time::{TzSpecificLocalTimeToSystemTime,SystemTimeToFileTime}};
    if stamp.len()!=23 || [4,7,10,13,16,19].map(|i|stamp.as_bytes()[i])!=*b"-- ::." {return None}
    let part=|a,b|stamp.get(a..b)?.parse::<u16>().ok();
    let local=SYSTEMTIME{wYear:part(0,4)?,wMonth:part(5,7)?,wDay:part(8,10)?,wDayOfWeek:0,
        wHour:part(11,13)?,wMinute:part(14,16)?,wSecond:part(17,19)?,wMilliseconds:part(20,23)?};
    let mut utc=SYSTEMTIME::default();
    let mut ft=FILETIME::default();
    unsafe {
        if TzSpecificLocalTimeToSystemTime(std::ptr::null(),&local,&mut utc)==0 ||
            SystemTimeToFileTime(&utc,&mut ft)==0 {return None}
    }
    let ticks=((ft.dwHighDateTime as u64)<<32)|ft.dwLowDateTime as u64;
    let ms=(ticks/10_000).checked_sub(11_644_473_600_000)?;
    SystemTime::UNIX_EPOCH.checked_add(Duration::from_millis(ms))
}

pub fn region(scene:&str)->Option<&'static str>{
    match scene.to_ascii_lowercase().as_str() {
        "factory4_day" | "factory4_day.bundle" | "factory4_day_preset.bundle" => Some("factory"),
        "factory4_night" | "factory4_night.bundle" | "factory4_night_preset.bundle" => Some("night-factory"),
        "sandbox" | "sandbox.bundle" => Some("ground-zero"),
        "sandbox_high" | "sandbox_high.bundle" => Some("ground-zero-21"),
        "factory_day_preset.bundle" => Some("factory"),
        "factory_night_preset.bundle" => Some("night-factory"),
        "shopping_mall.bundle" => Some("interchange"),
        "shoreline_preset.bundle" => Some("shoreline"),
        "rezerv_base_preset.bundle" => Some("reserve"),
        "laboratory_preset.bundle" => Some("the-lab"),
        "end_of_line_preset.bundle" => Some("end-of-the-line"),
        "terminal" | "terminal_preset.bundle" => Some("terminal"),
        "icebreaker" | "icebreaker.bundle" => Some("icebreaker"),
        "labyrinth_preset.bundle" => Some("the-labyrinth"),
        "city_preset.bundle" => Some("streets-of-tarkov"),
        "woods_preset.bundle" => Some("woods"),
        "customs_preset.bundle" => Some("customs"),
        "sandbox_preset.bundle" => Some("ground-zero"),
        "sandbox_high_preset.bundle" => Some("ground-zero-21"),
        "lighthouse_preset.bundle" => Some("lighthouse"),
        _=>None,
    }
}
#[test]
fn bundled_maps_resolve(){
 let catalog:serde_json::Value=serde_json::from_str(include_str!("../../maps/manifest.json")).unwrap();
 for entry in catalog["maps"].as_array().unwrap(){
    assert_eq!(region(entry["scene"].as_str().unwrap()), entry["key"].as_str());
 }
 assert_eq!(region("unknown.bundle"),None);
 for (raw,key) in [("factory4_day","factory"),("factory4_night","night-factory"),("Sandbox","ground-zero"),("Sandbox_high","ground-zero-21")] {
    assert_eq!(region(raw),Some(key));
 }
}

impl Session {
    fn end(&mut self) {
        self.scene.clear();
        self.active = false;
        self.start.clear();
        self.profile = None;
        self.listed = None;
    }
    pub fn consume(&mut self, line: &str) {
        let mut fields = line.splitn(5, '|');
        let Some(ts) = fields.next() else { return };
        let Some(at) = timestamp(ts) else { return };
        let Some(channel) = fields.nth(2) else { return };
        let Some(msg) = fields.next() else { return };
        if channel == "application" {
            if let Some(mode) = msg.strip_prefix("Session mode: ") {
                self.end();
                self.pve = mode.trim().eq_ignore_ascii_case("pve");
                self.pvp = matches!(mode.trim().to_ascii_lowercase().as_str(),"regular"|"pvp"|"pvpseason");
                return;
            }
            if !self.pve && !self.pvp {
                return;
            }
            if let Some(raw) = msg.strip_prefix("scene preset path:maps/") {
                self.end();
                let name = raw.split_whitespace().next().unwrap_or("");
                if (name.ends_with(".bundle") || region(name).is_some())
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
                {
                    self.scene = name.to_ascii_lowercase();
                }
            } else if msg.starts_with("GameStarted:") && !self.scene.is_empty() {
                self.start = ts.to_string();
                self.active = true;
            } else if self.active && msg.starts_with("PrepareSelectedProfileLocally") {
                self.profile = Some(at);
            }
        } else if channel == "backend" && self.active && msg.starts_with("<--- Response HTTPS") {
            if msg.contains("/client/match/local/end") {
                self.end()
            } else if msg.contains("/client/game/profile/list") {
                self.listed = Some(at)
            }
        }
        if let (Some(a), Some(b)) = (self.profile, self.listed) {
            // Same date and hour, or adjacent minute. Fail closed across date boundaries.
            let sec = |v: u64| v % 100 + (v / 100 % 100) * 60 + (v / 10000 % 100) * 3600;
            if a / 1_000_000 == b / 1_000_000 && sec(a).abs_diff(sec(b)) < 30 {
                self.end()
            }
        }
    }
}

fn vector<const N: usize>(s: &str) -> Option<[f64; N]> {
    let v: Vec<f64> = s
        .split(',')
        .map(|p| p.trim().parse())
        .collect::<Result<_, _>>()
        .ok()?;
    if v.iter().any(|n| !n.is_finite()) {
        return None;
    }
    v.try_into().ok()
}
pub fn parse_name(name: &str) -> Option<[f64; 4]> {
    let (base, ext) = name.rsplit_once('.')?;
    if !["png", "jpg", "jpeg"].contains(&ext.to_ascii_lowercase().as_str()) {
        return None;
    }
    let mut chunks = base.split(" (").next()?.split('_');
    let stamp = chunks.next()?;
    if stamp.len() != 17 || !stamp.ends_with(']') || stamp.as_bytes()[10] != b'[' {
        return None;
    }
    let [x, y, z] = vector::<3>(chunks.next()?)?;
    let [a, b, c, d] = vector::<4>(chunks.next()?)?;
    let norm = a * a + b * b + c * c + d * d;
    if !(0.7..=1.3).contains(&norm) || x.abs() > 5000. || z.abs() > 5000. || y.abs() > 2000. {
        return None;
    }
    Some([
        x,
        y,
        z,
        (2. * (a * c + d * b)).atan2(norm - 2. * (a * a + b * b)),
    ])
}

// Keep only clock fields. The WebView and Vite both pair these in raid-clock.ts.
pub type ClockRow = (String, &'static str, String);
fn clock_row(line: &str) -> Option<ClockRow> {
    let mut parts = line.splitn(5, '|');
    let ts = parts.next()?;
    let channel = parts.nth(2)?;
    let msg = parts.next()?;
    // Emit only typed facts, never the group ID, network address or payload.
    let (kind, value) = match channel {
        "application" if msg.starts_with("Matching with group id") => ("matching", ""),
        "application" if msg.starts_with("MatchingCompleted") => ("matched", ""),
        "application" if msg.starts_with("Transit reconnect") => ("transit", ""),
        "application" if msg.starts_with("TRACE-NetworkGameCreate") && msg.contains("RaidMode: Online") => ("online", ""),
        "application" | "network" if msg.starts_with("Disconnected") => ("end", ""),
        "backend" if msg.contains("userMatchOver") => ("end", ""),
        "backend" if msg.starts_with("<--- Response HTTPS") && msg.contains("/client/match/local/start") => ("local", ""),
        "output" => {
            let fields = msg.strip_prefix("GameTimer ")?;
            if fields.len() > 320 { return None; }
            ("timer", fields)
        }
        "application" => {
            if let Some(mode) = msg.strip_prefix("Session mode: ") {
                ("mode", mode.trim())
            } else if let Some(scene) = msg.strip_prefix("scene preset path:maps/") {
                let name = scene.split_whitespace().next()?;
                if !name.ends_with(".bundle") && region(name).is_none() { return None; }
                ("scene", name)
            } else if msg.starts_with("GameStarted:") {
                let real = msg.split_once("real:").and_then(|(_, tail)| tail.split(['(', ' ']).next())
                    .filter(|s| s.parse::<f64>().is_ok_and(|v| (0.0..21600.0).contains(&v))).unwrap_or("");
                ("start", real)
            } else if msg.starts_with("PrepareSelectedProfileLocally") {
                ("profile", "")
            } else { return None; }
        }
        "backend" if msg.starts_with("<--- Response HTTPS") => {
            if msg.contains("/client/match/local/end") { ("end", "") }
            else if msg.contains("/client/game/profile/list") { ("list", "") }
            else { return None; }
        }
        _ => return None,
    };
    Some((ts.to_owned(), kind, value.to_owned()))
}

#[derive(Default)]
struct Tail {
    file: PathBuf,
    offset: u64,
}
impl Tail {
    fn lines(&mut self) -> Vec<String> {
        let Ok(mut f) = File::open(&self.file) else {
            return vec![];
        };
        let Ok(meta) = f.metadata() else {
            return vec![];
        };
        if meta.len() < self.offset {
            self.offset = 0
        }
        if meta.len() == self.offset || f.seek(SeekFrom::Start(self.offset)).is_err() {
            return vec![];
        }
        let mut buf = Vec::new();
        if f.take(16 * 1024 * 1024).read_to_end(&mut buf).is_err() {
            return vec![];
        }
        let Some(end) = buf.iter().rposition(|b| *b == b'\n') else {
            return vec![];
        };
        self.offset += (end + 1) as u64;
        let output = self.file.file_name().is_some_and(|f| f.to_string_lossy().contains(" output_"));
        String::from_utf8_lossy(&buf[..=end])
            .lines()
            .filter(|s| !output || s.contains("|output|GameTimer "))
            .filter(|s| timestamp(s).is_some())
            .map(String::from)
            .collect()
    }
}
fn entries(p: &Path) -> impl Iterator<Item = fs::DirEntry> {
    fs::read_dir(p)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|d| d.file_type().is_ok_and(|t| !t.is_symlink()))
}
pub struct Watch {
    roots: Vec<PathBuf>,
    screens: PathBuf,
    folder: PathBuf,
    last_scan: Option<Instant>,
    tails: Vec<Tail>,
    pub session: Session,
    pub clock: Vec<ClockRow>,
    cutoff: Option<SystemTime>,
    latest_image: Option<SystemTime>,
    pub position: Option<[f64; 4]>,
    pub status: &'static str,
}
impl Watch {
    pub fn new(roots: Vec<PathBuf>, screens: PathBuf) -> Self {
        Self {
            roots,
            screens,
            folder: PathBuf::new(),
            last_scan: None,
            tails: vec![],
            session: Session::default(),
            clock: vec![],
            cutoff: None,
            latest_image: None,
            position: None,
            status: "只读监听，等待新截图",
        }
    }
    pub fn captured_ms(&self)->Option<u64>{
        let t=self.latest_image?.duration_since(SystemTime::UNIX_EPOCH).ok()?;
        Some(t.as_millis() as u64)
    }
    fn scan(&mut self) {
        let folder = self
            .roots
            .iter()
            .flat_map(|r| entries(r))
            .filter(|d| d.file_name().to_string_lossy().starts_with("log_") && d.path().is_dir())
            .max_by_key(|d| d.metadata().ok().and_then(|m| m.created().ok()))
            .map(|d| d.path());
        let Some(path) = folder else { return };
        if path != self.folder {
            self.tails.clear();
            self.clock.clear();
            self.session = Session::default();
            self.folder = path;
            self.position = None;
            self.cutoff = None;
            self.latest_image = None;
        }
        for d in entries(&self.folder) {
            let file = d.path();
            let n = d.file_name().to_string_lossy().to_lowercase();
            if (n.contains(" application_") || n.contains(" backend_") || n.contains(" output_"))
                && n.ends_with(".log")
                && !self.tails.iter().any(|f| f.file == file)
            {
                self.tails.push(Tail { file, offset: 0 });
            }
        }
    }
    pub fn poll(&mut self, read_screens: bool) {
        if self
            .last_scan
            .is_none_or(|t| t.elapsed() > Duration::from_secs(4))
        {
            self.scan();
            self.last_scan = Some(Instant::now());
        }
        let previous = self.session.start.clone();
        let mut rows = self
            .tails
            .iter_mut()
            .flat_map(Tail::lines)
            .collect::<Vec<_>>();
        rows.sort_by(|a, b| a.get(..23).cmp(&b.get(..23)));
        for row in rows {
            if let Some(event) = clock_row(&row) {
                self.clock.push(event);
                if self.clock.len() > 512 { self.clock.remove(0); }
            }
            self.session.consume(&row)
        }
        if previous != self.session.start {
            self.position = None;
            self.cutoff = game_started(&self.session.start);
            self.latest_image = None;
            self.status = "等待本局截图";
        }
        if !read_screens || !self.session.active {return}
        let Some(start)=self.cutoff else {return};
        // The desktop observation timer is the only throttle. Use metadata only and
        // ignore unrelated images without losing the last valid fix.
        let latest = entries(&self.screens)
            .filter_map(|d| {
                let meta=d.metadata().ok()?;
                let at=meta.modified().ok()?;
                if !meta.is_file() || at<start || self.latest_image.is_some_and(|t|at<=t) {return None}
                let point=parse_name(d.file_name().to_str()?)?;
                Some((at,point))
            })
            .max_by_key(|(at,_)| *at);
        if let Some((at, point)) = latest {
            self.latest_image = Some(at);
            self.position = Some(point);
            self.status = "上次截图位置";
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn line(s: &mut Session, time: &str, c: &str, m: &str) {
        s.consume(&format!("2026-12-23 {time}.020|1.3|Info|{c}|{m}"))
    }
    fn game() -> Session {
        let mut s = Session::default();
        for m in [
            "Session mode: Pve",
            "scene preset path:maps/customs_preset.bundle rcid:abc",
            "GameStarted:4",
        ] {
            line(&mut s, "10:00:00", "application", m)
        }
        s
    }
    #[test]
    fn raid() {
        let mut s = game();
        assert!(s.active);
        assert_eq!(s.scene, "customs_preset.bundle");
        line(
            &mut s,
            "11:00:00",
            "backend",
            "---> Request HTTPS /client/match/local/end",
        );
        assert!(s.active);
        line(
            &mut s,
            "11:00:02",
            "backend",
            "<--- Response HTTPS /client/match/local/end",
        );
        assert!(!s.active);
    }
    #[test]
    fn mode() {
        let mut s = game();
        for m in [
            "Session mode: Pvp",
            "scene preset path:maps/customs_preset.bundle",
            "GameStarted:4",
        ] {
            line(&mut s, "11:00:00", "application", m)
        }
        assert!(s.active && !s.pve && s.pvp);
        line(&mut s,"11:01:00","application","Session mode: unknown");
        assert!(!s.active && !s.pvp && !s.pve);
    }
    #[test]
    fn returned() {
        let mut s = game();
        line(
            &mut s,
            "11:00:58",
            "application",
            "PrepareSelectedProfileLocally",
        );
        assert!(s.active);
        line(
            &mut s,
            "11:01:05",
            "backend",
            "<--- Response HTTPS /client/game/profile/list",
        );
        assert!(!s.active)
    }
    #[test]
    fn transit() {
        let mut s = game();
        line(
            &mut s,
            "11:00:00",
            "application",
            "scene preset path:maps/shopping_mall.bundle",
        );
        assert!(!s.active);
        assert_eq!(s.scene, "shopping_mall.bundle")
    }
    #[test]
    fn coordinates() {
        let v = parse_name("2021-07-04[00-27]_90.1, -2.6, -18.7_0.3, -0.6, 0.2, 0.7_10.22 (0).png")
            .unwrap();
        assert_eq!(&v[..3], &[90.1, -2.6, -18.7]);
        assert_eq!(
            parse_name("2021-05-29[23-43]_-2.0, 1.5, 9.4_0.0, 0.0, 0.0, 1.0 (0).png").unwrap()[3],
            0.
        );
        assert!(parse_name("2021-07-24[22-07] (0).png").is_none());
        assert!(parse_name("2021-07-24[22-07]_NaN,0,0_0,0,0,1.png").is_none())
    }
    #[test]
    fn partial_line() {
        let p = std::env::temp_dir().join(format!("northline-{}.log", std::process::id()));
        let mut t = Tail {
            file: p.clone(),
            offset: 0,
        };
        fs::write(&p, "2026-12-23 10:00:00.000|x|Info|application|Game").unwrap();
        assert!(t.lines().is_empty());
        fs::write(
            &p,
            "2026-12-23 10:00:00.000|x|Info|application|GameStarted:1\n",
        )
        .unwrap();
        assert_eq!(t.lines().len(), 1);
        assert!(t.lines().is_empty());
        fs::remove_file(p).unwrap();
    }

    #[test]
    fn recorded_raid_pair() {
        let Some(fixture) = std::env::var_os("NORTHLINE_RAID_FIXTURE") else { return };
        let folder = Path::new(&fixture);
        if !folder.is_dir() {
            return;
        }
        let mut rows = Vec::new();
        for d in entries(folder) {
            let p = d.path();
            let name = p.file_name().unwrap().to_string_lossy();
            if name.ends_with(" application_000.log") || name.ends_with(" backend_000.log") {
                rows.extend(Tail { file: p, offset: 0 }.lines());
            }
        }
        rows.sort_by(|a, b| a.get(..23).cmp(&b.get(..23)));
        let mut s = Session::default();
        let mut starts = vec![];
        let mut exits = 0;
        for row in rows {
            let old = s.active;
            s.consume(&row);
            if old && !s.active {
                exits += 1
            }
            if !old && s.active {
                starts.push(s.scene.clone())
            }
        }
        assert_eq!(starts, ["rezerv_base_preset.bundle", "city_preset.bundle"]);
        assert_eq!(exits, 2);
    }
    #[test]
    fn screenshot_watermark_is_session_local_and_replays_only_valid_images(){
        let root=std::env::temp_dir().join(format!("northline-cutoff-{}",std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let start=game_started("2026-12-24 18:11:00.123").unwrap();
        assert!(game_started("not-a-date").is_none());
        assert_eq!(start.duration_since(game_started("2026-12-24 18:11:00.000").unwrap()).unwrap().as_millis(),123);
        let shot=|name:&str,at:SystemTime|{
            let p=root.join(name);
            File::create(&p).unwrap().set_modified(at).unwrap();
            p
        };
        let old=shot("2026-12-24[18-10]_1,1,1_0,0,0,1.png",start-Duration::from_millis(1));
        let mut w=Watch::new(vec![],root.clone());
        w.session.active=true;
        w.cutoff=Some(start);
        w.poll(true);
        assert_eq!(w.position,None);
        let first=shot("2026-12-24[18-11]_2,2,2_0,0,0,1.png",start);
        w.poll(true);
        assert_eq!(w.position,Some([2.,2.,2.,0.]));
        let next=shot("2026-12-24[18-11]_3,2,1_0,1,0,0.png",start+Duration::from_millis(100));
        let invalid=shot("bad.png",start+Duration::from_secs(1));
        w.poll(false);
        assert_eq!(w.position,Some([2.,2.,2.,0.]));
        w.poll(true);
        assert_eq!(w.position,Some([3.,2.,1.,std::f64::consts::PI]));
        for p in [old,first,next,invalid]{fs::remove_file(p).unwrap()}
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn incremental_live_watch() {
        let root = std::env::temp_dir().join(format!("northline-watch-{}", std::process::id()));
        let dir = root.join("log_2026.12.24_demo");
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("demo application_000.log");
        let img = root.join("2026-12-24[18-12]_173,4,176_0,0,0,1 (0).png");
        fs::write(&path,"2026-12-24 18:10:00.000|1|Info|application|Session mode: Pve\n2026-12-24 18:10:10.000|1|Info|application|scene preset path:maps/customs_preset.bundle\n2026-12-24 18:11:00.000|1|Info|application|GameStarted:10\n").unwrap();
        let mut w = Watch::new(vec![root.clone()], root.clone());
        w.poll(false);
        assert!(w.session.active);
        std::thread::sleep(Duration::from_millis(30));
        File::create(&img).unwrap().set_modified(game_started("2026-12-24 18:12:00.000").unwrap()).unwrap();
        w.poll(false);
        assert!(w.position.is_none());
        w.poll(true);
        assert_eq!(w.position.unwrap(), [173., 4., 176., 0.]);
        // Rebuilding after a path change must replay the existing screenshot.
        let mut second=Watch::new(vec![root.clone()],root.clone());
        second.poll(true);
        assert_eq!(second.position,w.position);
        assert_eq!(second.captured_ms(),Some(game_started("2026-12-24 18:12:00.000").unwrap().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_millis() as u64));
        fs::remove_file(path).unwrap();
        fs::remove_file(img).unwrap();
        fs::remove_dir(dir).unwrap();
        fs::remove_dir(root).unwrap();
    }
}

#[test]
fn timer_events_are_isolated() {
    let prefix = "2026-12-23 10:01:02.345|x|Info|";
    let timer = format!("{prefix}output|GameTimer utcNow:12/23/2026 02:01:02");
    let row = clock_row(&timer).unwrap();
    assert_eq!(row.1, "timer");
    assert_eq!(row.2, "utcNow:12/23/2026 02:01:02");
    assert!(clock_row(&format!("{prefix}output|application|GameStarted:5")).is_none());
    assert_eq!(clock_row(&format!("{prefix}application|GameStarted:5")).unwrap().1, "start");
    assert_eq!(clock_row(&format!("{prefix}backend|<--- Response HTTPS /client/match/local/end")).unwrap().2, "");
}

#[test]
fn raid_metadata_is_allowlisted() {
    let row = |msg: &str| clock_row(&format!("2026-12-28 01:12:10.200|1|Info|{msg}")).unwrap();
    for (msg, kind) in [
        ("application|TRACE-NetworkGameCreate server=private RaidMode: Online","online"),
        ("application|Matching with group id private","matching"),
        ("application|MatchingCompleted real:8.81","matched"),
        ("application|Transit reconnect location:bigmap","transit"),
        ("backend|<--- Response HTTPS /client/match/local/start","local"),
        ("backend|WebSocketSharp userMatchOver private","end"),
        ("application|Disconnected private","end")
    ] {
        let (_, tag, value) = row(msg);
        assert_eq!((tag,value.as_str()),(kind,""));
    }
    assert_eq!(row("application|GameStarted:68.65(11) real:88.17(12.04) diff:19.51").2,"88.17");
}
