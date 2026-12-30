//! Override only flat data assets. No IPC file reader, no arbitrary resource URLs.
use std::{borrow::Cow,fs,io::Read,path::PathBuf};
use tauri::http::{Response,header};

pub(crate) fn asset(path:&str)->Option<&str>{
 let name=path.strip_prefix("/maps/")?;
 let (stem,ext)=name.split_once('.')?;
 if stem.is_empty() || name.len()>128 || !stem.bytes().all(|b|b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b,b'-'|b'_')) {return None}
 if matches!(stem,"con"|"prn"|"aux"|"nul") || (stem.len()==4 && (stem.starts_with("com")||stem.starts_with("lpt"))&&stem.as_bytes()[3].is_ascii_digit()){return None}
 matches!(ext,"json"|"loot.json"|"bin"|"relief.bin"|"gz"|"bin.gz"|"relief.bin.gz"|"json.gz").then_some(name)
}
const LIMIT:u64=128*1024*1024;
pub(crate) fn lookup(root:PathBuf,name:&str)->Option<Vec<u8>>{
 if !root.is_absolute(){return None}
 let root=root.canonicalize().ok()?;
 let path=root.join(name);
 let meta=fs::symlink_metadata(&path).ok()?;
 if !meta.is_file() || meta.len()==0 || meta.len()>LIMIT || path.canonicalize().ok()?.parent()!=Some(root.as_path()){return None}
 #[cfg(windows)]
 let file={
  use std::os::windows::fs::OpenOptionsExt;
  fs::OpenOptions::new().read(true).custom_flags(0x00200000).open(path).ok()? // FILE_FLAG_OPEN_REPARSE_POINT
 };
 #[cfg(not(windows))]
 let file=fs::File::open(path).ok()?;
 let mut data=Vec::with_capacity(meta.len() as usize);
 file.take(LIMIT+1).read_to_end(&mut data).ok()?;
 (data.len() as u64==meta.len()).then_some(data)
}
#[cfg(test)]
fn apply(path:&str,response:&mut Response<Cow<'static,[u8]>>,mut roots:impl Iterator<Item=PathBuf>){
 respond(path,response,|name|roots.find_map(|root|lookup(root,name)))
}
fn respond(path:&str,response:&mut Response<Cow<'static,[u8]>>,resolve:impl FnOnce(&str)->Option<Vec<u8>>){
 let Some(name)=asset(path).or_else(||{
  if !cfg!(feature="iso-store"){return None}
  let n=path.strip_prefix("/catalog/").or_else(||path.strip_prefix("/data/"))?;
  matches!(n,"shared.pack"|"regular.pack"|"pve.pack"|"pvp-season.pack"|"seasonal-s1.json"|"content-en.json"|"objective-text.json"|"loot-tables.json").then_some(n)
 }) else{return};
 response.headers_mut().insert(header::CACHE_CONTROL,"no-store".parse().unwrap());
 if let Some(bytes)=resolve(name){
  *response.status_mut()=tauri::http::StatusCode::OK;
  let headers=response.headers_mut();
  for h in [header::CONTENT_LENGTH,header::CONTENT_ENCODING,header::ETAG,header::LAST_MODIFIED]{headers.remove(h);}
  headers.insert(header::CONTENT_TYPE,if name.ends_with(".json"){"application/json"}else{"application/octet-stream"}.parse().unwrap());
  headers.insert(header::X_CONTENT_TYPE_OPTIONS,"nosniff".parse().unwrap());
  *response.body_mut()=Cow::Owned(bytes);
 } else if cfg!(feature="iso-store") {
  *response.status_mut()=tauri::http::StatusCode::NOT_FOUND;
  *response.body_mut()=Cow::Borrowed(b"");
 }
}
#[cfg(feature="custom-protocol")]
pub fn serve(req:tauri::http::Request<Vec<u8>>,res:&mut Response<Cow<'static,[u8]>>){
 if req.method()==tauri::http::Method::GET{
 respond(req.uri().path(),res,|name|if req.uri().path().starts_with("/maps/"){crate::packs::resolve(name,req.uri().query())}else{crate::packs::pool::resolve(name,None)})
 }
}

#[cfg(test)]
mod tests{
 use super::*;
 #[test]
 fn flat_paths_only(){
  for path in ["/maps/../private.json","/maps/%2e%2e/a.bin","/maps/a\\b.json","/maps//a.bin","/maps/C:a.bin","/maps/a.js","/maps/x.html.json","/maps/x.bin:ads","/maps/nul.json","/maps/aux.bin","/maps/a.b.exe.gz","/maps/index.html","/other/manifest.json"]{assert_eq!(asset(path),None)}
  for name in ["manifest.json","ground-zero-21.loot.json","customs.relief.bin","woods.bin.gz","navmesh_manifest.json","end_of_line_v3_navmesh.bin.gz"]{assert_eq!(asset(&format!("/maps/{name}")),Some(name))}
 }
 #[test]
 fn navigation_overrides_keep_raw_gzip_bytes(){
  let dir=std::env::temp_dir().join(format!("northline-nav-{}",std::process::id()));
  fs::create_dir_all(&dir).unwrap();
  let name="reserve_v3_navmesh.bin.gz";
  let path=dir.join(name);
  for version in [1,2]{
   let bytes=[0x1f,0x8b,8,version];
   fs::write(&path,bytes).unwrap();
   let mut res=Response::new(Cow::Borrowed(&b"embedded"[..]));
   res.headers_mut().insert(header::CONTENT_ENCODING,"gzip".parse().unwrap());
   apply(&format!("/maps/{name}"),&mut res,std::iter::once(dir.clone()));
   assert_eq!(res.headers()[header::CACHE_CONTROL],"no-store");
   assert!(!res.headers().contains_key(header::CONTENT_ENCODING));
   assert_eq!(res.body().as_ref(),bytes);
  }
  fs::remove_file(path).unwrap();
  fs::remove_dir(dir).unwrap();
 }
 #[test]
 fn reads_fresh_in_order_and_respects_store_boundary(){
  let base=std::env::temp_dir().join(format!("northline-asset-test-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
  fs::create_dir(&base).unwrap();
  let alt=base.join("alt");
  fs::create_dir(&alt).unwrap();
  let read=||{
   let mut res=Response::new(Cow::Borrowed(&b"embedded"[..]));
   apply("/maps/test.bin",&mut res,[base.clone(),alt.clone()].into_iter());
   assert_eq!(res.headers()[header::CACHE_CONTROL],"no-store");
   res.into_body()
  };
  if cfg!(feature="iso-store"){
   assert!(read().is_empty());
   let mut res=Response::new(Cow::Borrowed(&b"embedded"[..]));
   apply("/maps/test.json",&mut res,std::iter::empty());
   assert_eq!(res.status(),tauri::http::StatusCode::NOT_FOUND);
  }else{assert_eq!(read().as_ref(),b"embedded");}
  fs::write(alt.join("test.bin"),b"local").unwrap();
  assert_eq!(read().as_ref(),b"local");
  for text in ["env","changed"]{fs::write(base.join("test.bin"),text).unwrap();assert_eq!(read().as_ref(),text.as_bytes());}
  fs::remove_file(base.join("test.bin")).unwrap();
  fs::remove_file(alt.join("test.bin")).unwrap();
  fs::remove_dir(alt).unwrap();fs::remove_dir(base).unwrap();
 }
}
