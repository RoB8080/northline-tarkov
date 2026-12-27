//! Read-only task evidence. Keep only mode/profile boundaries and typed events in memory.
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs, io, path::{Path, PathBuf}, time::{SystemTime, UNIX_EPOCH},
    os::windows::fs::MetadataExt,
};

type Time = u64;
type Mode = &'static str;
type Identity = [u8; 32];

#[derive(Clone)]
enum Entry {
    Mode(Option<Mode>),
    Profile(Identity),
    Create(bool, String),
    Task(String, u8, Time),
}

fn id(s: &str) -> bool {
    s.len() == 24 && s.bytes().all(|v| v.is_ascii_hexdigit())
}

fn application(msg: &str) -> Option<Entry> {
    if let Some(raw) = msg.strip_prefix("Session mode:") {
        return Some(Entry::Mode(match raw.trim().to_ascii_lowercase().as_str() {
            "pve" => Some("pve"),
            "regular" | "pvp" => Some("regular"),
            "pvpseason" | "pvp-season" => Some("pvp-season"),
            _ => None,
        }));
    }
    let (profile,rest) = msg.split_once("ProfileId:")?.1.split_once("AccountId:")?;
    let profile = profile.trim();
    if !id(profile) { return None; }
    let account = rest.split_whitespace().next()?.parse::<u64>().ok()?;
    use sha2::{Digest, Sha256};
    Some(Entry::Profile(Sha256::digest(format!("{profile}:{account}")).into()))
}

fn creation(msg: &str) -> Option<Entry> {
    let (prefix, url) = msg.split_once("]: URL: https://")?;
    let (_, path) = url.split_once('/')?;
    if path.split([',', '.', '?', ' ']).next()? != "client/game/profile/create" {return None;}
    let (kind, seq) = prefix.split_once(" HTTPS, id [")?;
    let request = match kind.split_whitespace().last()? {
        "Request" => true, "Response" => false, _ => return None,
    };
    seq.parse::<u64>().ok()?;
    Some(Entry::Create(request,seq.to_owned()))
}

fn message(body: &str, at: Time) -> Option<Entry> {
    let data: Value = serde_json::from_str(body).ok()?;
    let m = data.get("message")?;
    let ty = m.get("type")?.as_u64()?;
    let suffix = match ty {
        10 => "description", 11 => "failMessageText", 12 => "successMessageText",
        _ => return None,
    };
    let (uid, kind) = m.get("templateId")?.as_str()?.split_once(' ')?;
    let sent = m.get("dt")?.as_u64()?.checked_mul(1000)?;
    if !id(uid) || kind != suffix || at.abs_diff(sent) > 6000 {return None;}
    Some(Entry::Task(uid.to_ascii_lowercase(),ty as u8,sent))
}

fn stamp(line: &str) -> Option<Time> {
    let raw = line.get(..23)?.replace(',',".");
    let time = crate::monitor::game_started(&raw)?;
    Some(time.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

#[derive(Clone,Copy)]
enum Kind { App, Backend, Push }
fn kind(path: &Path) -> Option<Kind> {
    let name = path.file_name()?.to_str()?.to_ascii_lowercase();
    let stem = name.strip_suffix(".log")?.split_whitespace().last()?;
    match stem.split('_').next()? {
        "application" => Some(Kind::App),
        "backend" => Some(Kind::Backend),
        "notifications" | "push-notifications" => Some(Kind::Push),
        _ => None,
    }
}

fn parse(kind: Kind, text: &str) -> Vec<(Time,Entry)> {
    let mut out = Vec::new();
    let mut pending = None;
    let mut body = String::new();
    for line in text.trim_start_matches('\u{feff}').lines() {
        if line.as_bytes().get(4) != Some(&b'-') || line.as_bytes().get(10) != Some(&b' ') {
            if pending.is_some() && body.len() < 1024*1024 {body.push_str(line);body.push('\n');}
            continue;
        }
        if let Some(at) = pending.take() {
            if let Some(e) = message(&body,at) {out.push((at,e));}
            body.clear();
        }
        let mut parts = line.splitn(5,'|');
        let Some(channel) = parts.nth(3) else {continue};
        let Some(msg) = parts.next() else {continue};
        let event = match (kind, channel) {
            (Kind::App,"application") => application(msg),
            (Kind::Backend,"backend") if msg.contains("/profile/create") => creation(msg),
            (Kind::Push,"notifications"|"push-notifications") if msg.trim_end()=="Got notification | ChatMessageReceived" => {
                pending=stamp(line); None
            },
            _ => None
        };
        if let Some(e) = event {
            if let Some(at) = stamp(line) {out.push((at,e));}
        }
    }
    if let Some(at)=pending {
        if let Some(e)=message(&body,at) {out.push((at,e));}
    }
    out
}

#[derive(Default)]
struct Evidence {
    sessions: usize,
    bindings: BTreeSet<(Time, Identity)>,
    // A creation attempt invalidates older evidence even when the response was lost.
    boundary: Option<(Time,bool)>,
    events: BTreeSet<(Time, Identity, String, u8)>,
}

impl Evidence {
    fn ingest(&mut self, rows: &mut [(Time,Entry)], wanted: &str) {
        rows.sort_by_key(|r| r.0);
        let mut start = None;
        let mut identities = BTreeSet::new();
        let mut request = None;
        let mut found = false;
        for (at, e) in rows.iter() {
            match e {
                Entry::Mode(m) => {
                    start = (m.as_deref()==Some(wanted)).then_some(*at);
                    identities.clear();
                    request = None;
                    found |= start.is_some();
                },
                _ if start.is_none() => continue,
                Entry::Profile(key) => {
                    identities.insert(*key);
                    self.bindings.insert((*at,*key));
                },
                Entry::Create(is_request, seq) => {
                    let matched = !is_request && request == Some(seq);
                    request = is_request.then_some(seq);
                    identities.clear();
                    self.boundary = self.boundary.max(Some((*at,matched)));
                },
                Entry::Task(uid,kind,sent) if identities.len()==1 && Some(*sent)>=start => {
                    self.events.insert((*sent,*identities.first().unwrap(),uid.clone(),*kind));
                },
                _ => (),
            }
        }
        self.sessions += usize::from(found);
    }

    fn report(self, roots:&[PathBuf], folders:usize, errors:usize) -> Value {
        let mut states = BTreeMap::new();
        let mut count=0;
        let mut last=0;
        let cutoff = self.boundary.unwrap_or((0,true));
        if let Some(&(bind,key)) = self.bindings.last() {
            let ambiguous = self.bindings.iter().rev().take(2).filter(|v|v.0==bind).count()>1;
            if !ambiguous && bind>cutoff.0 && cutoff.1 {
                for (at,profile,uid,kind) in self.events {
                    if at<=cutoff.0 || key!=profile {continue;}
                    count+=1;
                    last=at;
                    let row = states.entry(uid).or_insert((at,kind));
                    if row.0==at && row.1!=kind {row.1=0;} else {*row=(at,kind);}
                }
            }
        }
        let list = |kind| states.iter().filter(|(_,(_,k))|*k==kind).map(|(id,_)|id).collect::<Vec<_>>();
        let status = if roots.is_empty() {"missing"} else if errors>0 && folders==0 {"unreadable"}
            else if folders==0 {"empty"} else if self.sessions==0 {"noMode"}
            else if count==0 {"noEvents"} else {"ok"};
        json!({"roots":roots,"status":status,"errors":errors,"sessions":self.sessions,"events":count,
            "active":list(10),"done":list(12),"failed":list(11),"objectives":[],
            "at":if last==0 {json!("")} else {json!(last)} })
    }
}

#[derive(Default)]
pub struct Scanner {
    files: HashMap<PathBuf, Cached>,
}
struct Cached {
    modified:SystemTime, len:u64, rows: Vec<(Time,Entry)>,
}

fn safe(path:&Path)->io::Result<fs::Metadata>{
    let m=fs::symlink_metadata(path)?;
    if m.file_attributes() & 0x400 != 0 {return Err(io::ErrorKind::InvalidInput.into());}
    Ok(m)
}

impl Scanner {
    // The increment is one changed file. Re-read it from byte zero on append,
    // truncation or rotation so a previously incomplete JSON record can finish.
    fn file(&mut self, path:PathBuf, kind:Kind, force:bool)->io::Result<&[(Time,Entry)]>{
        let meta=safe(&path)?;
        let modified=meta.modified()?;
        let len=meta.len();
        if !meta.is_file() || len>256*1024*1024 {return Err(io::ErrorKind::InvalidData.into());}
        if force || !self.files.get(&path).is_some_and(|f|f.modified==modified && f.len==len) {
            let data=fs::read(&path)?;
            let rows=parse(kind,&String::from_utf8_lossy(&data));
            self.files.insert(path.clone(),Cached{modified,len,rows});
        }
        Ok(&self.files[&path].rows)
    }

    pub fn scan(&mut self, roots:&[PathBuf], wanted:&str, force:bool)->Value{
        let mut evidence=Evidence::default();
        let mut seen=BTreeSet::new();
        let (mut errors,mut folders)=(0,0);
        for root in roots {
            let Ok(dirs)=safe(root).and_then(|_|fs::read_dir(root)) else {errors+=1; continue};
            for dir in dirs {
                let Ok(dir)=dir else {errors+=1;continue};
                if !dir.file_name().to_string_lossy().starts_with("log_") {continue;}
                let Ok(files)=safe(&dir.path()).and_then(|_|fs::read_dir(dir.path())) else {errors+=1; continue};
                folders+=1;
                let mut rows=vec![];
                for file in files {
                    let Ok(file)=file else {errors+=1; continue};
                    let path=file.path();
                    let Some(k)=kind(&path) else {continue};
                    seen.insert(path.clone());
                    match self.file(path,k,force) {
                        Ok(events)=>rows.extend_from_slice(events),
                        Err(_)=>errors+=1,
                    }
                }
                evidence.ingest(&mut rows,wanted);
            }
        }
        self.files.retain(|k,_|seen.contains(k));
        evidence.report(roots,folders,errors)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const UID:&str="0123456789abcdef01234567";
    fn line(sec:u8,channel:&str,msg:&str)->String{
        format!("2026-04-07 11:00:{sec:02}.000|1|Info|{channel}|{msg}\n")
    }
    fn app(n:u8,mode:&str,account:u8)->String{
        line(n,"application",&format!("Session mode: {mode}"))+
        &line(n+1,"application",&format!("ProfileId:{UID} AccountId:{account}"))
    }
    fn push(n:u8,ty:u8)->String{
        let suffix=match ty {10=>"description",11=>"failMessageText",_=>"successMessageText"};
        let header=line(n,"push-notifications","Got notification | ChatMessageReceived");
        let dt=stamp(&header).unwrap()/1000;
        header+&json!({"message":{"dt":dt,"type":ty,"templateId":format!("{UID} {suffix}")}}).to_string()+"\n"
    }
    fn fixture()->PathBuf {
        let dir=std::env::temp_dir().join(format!("quest-test-{}-{}",std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&dir).unwrap();
        dir
    }
    #[test]
    fn missing_empty_incremental_and_three_modes(){
        let mut s=Scanner::default();
        let root=fixture();
        let roots=std::slice::from_ref(&root);
        assert_eq!(s.scan(&[],"pve",false)["status"],"missing");
        assert_eq!(s.scan(roots,"pve",true)["status"],"empty");
        let dir=root.join("log_test");
        fs::create_dir(&dir).unwrap();
        let ap=dir.join("a application_000.log");
        let notif=dir.join("a push-notifications_000.log");
        fs::write(&ap,app(1,"Pve",1)).unwrap();
        fs::write(&notif,push(3,10)).unwrap();
        assert_eq!(s.scan(roots,"regular",false)["status"],"noMode");
        assert_eq!(s.scan(roots,"pve",false)["active"][0],UID);
        fs::write(&ap,app(1,"Pve",1)+&app(8,"Regular",1)+&app(15,"PvpSeason",1)).unwrap();
        fs::write(&notif,push(3,10)+&push(3,10)+&push(4,12)+&push(11,11)+&push(20,10)).unwrap();
        let p=s.scan(roots,"pve",false);
        assert_eq!(p["events"],2);
        assert_eq!(p["done"][0],UID);
        assert_eq!(s.scan(roots,"regular",false)["failed"][0],UID);
        assert_eq!(s.scan(roots,"pvp-season",false)["active"][0],UID);
        assert_eq!(s.scan(roots,"pve",true),p);
        fs::write(notif,"").unwrap();
        assert_eq!(s.scan(roots,"pve",false)["status"],"noEvents");
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn no_leak_on_reset_identity_change_or_broken_notification(){
        let mut rows=parse(Kind::App,&(app(1,"Pve",1)+&app(7,"Pve",2)+&app(12,"unknown",2)));
        rows.extend(parse(Kind::Push,&(push(3,12)+&push(9,10)+&push(14,12))));
        let mut ev=Evidence::default();
        ev.ingest(&mut rows,"pve");
        assert_eq!(ev.report(&[],1,0)["events"],1);
        let req=" HTTPS, id [23]: URL: https://example.test/client/game/profile/create";
        rows.extend(parse(Kind::Backend,&(line(10,"backend",&format!("---> Request{req}"))+
            &line(11,"backend",&format!("<--- Response{req}")))));
        let mut ev=Evidence::default();
        ev.ingest(&mut rows,"pve");
        assert_eq!(ev.report(&[],1,0)["events"],0);
        assert!(parse(Kind::Push,&push(3,12).replace("successMessageText","description")).is_empty());
        assert!(parse(Kind::Push,&push(3,12).replace("11:00:03","11:00:14")).is_empty());
        assert_eq!(parse(Kind::Push,&(push(3,12)[..100].to_string()+"\n"+&push(4,10))).len(),1);
    }
    #[test]
    fn reset_selects_new_progress_without_reviving_prior_tasks(){
        let mut rows=parse(Kind::App,&(app(1,"Pve",1)+&app(10,"Pve",1)));
        rows.extend(parse(Kind::Push,&(push(3,12)+&push(13,10))));
        let req=" HTTPS, id [23]: URL: https://example.test/client/game/profile/create";
        rows.extend(parse(Kind::Backend,&(line(5,"backend",&format!("---> Request{req}"))+
            &line(6,"backend",&format!("<--- Response{req}")))));
        let mut ev=Evidence::default();
        ev.ingest(&mut rows,"pve");
        let report=ev.report(&[],1,0);
        assert_eq!(report["events"],1);
        assert_eq!(report["active"][0],UID);
        assert_eq!(report["done"],json!([]));
    }

    #[test]
    fn local_replay_when_configured(){
        let Some(paths)=std::env::var_os("NORTHLINE_TEST_LOGS") else {return};
        let roots=std::env::split_paths(&paths).collect::<Vec<_>>();
        let detected=crate::paths::Paths::load().logs;
        println!("Auto-discovery found {} roots",detected.len());
        let mut scan=Scanner::default();
        for mode in ["pve","regular","pvp-season"]{
            let r=scan.scan(&roots,mode,false);
            println!("{} sessions {} events {} active {} done {} failed {} errors {}",mode,r["sessions"],r["events"],r["active"].as_array().unwrap().len(),r["done"].as_array().unwrap().len(),r["failed"].as_array().unwrap().len(),r["errors"]);
            assert_eq!(r["errors"],0);
            assert_eq!(scan.scan(&roots,mode,false),r);
            if mode=="pve" {assert!(r["events"].as_u64().unwrap()>0);}
        }
    }
}
