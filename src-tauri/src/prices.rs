//! Public market data only. Neither the host nor a player identifier comes from the WebView.
use flate2::read::GzDecoder;
use std::{io::Read, time::Duration};

const MAX: usize = 4 * 1024 * 1024;

fn endpoint(game: &str, traders: bool) -> Result<String, ()> {
    match game {
        "regular" | "pve" | "pvp-season" if traders => {
            Ok(format!("https://dl.imsjj.xyz/prices/v1/{game}/traders"))
        }
        "regular" | "pve" | "pvp-season" => Ok(format!("https://json.tarkov.dev/{game}/prices")),
        _ => Err(()),
    }
}

fn decode(bytes: Vec<u8>, encoding: &str) -> Result<Vec<u8>, ()> {
    let data = match encoding {
        "gzip" => {
            let mut data = Vec::new();
            GzDecoder::new(bytes.as_slice())
                .take(MAX as u64 + 1)
                .read_to_end(&mut data)
                .map_err(|_| ())?;
            data
        }
        "" | "identity" => bytes,
        _ => return Err(()),
    };
    if data.is_empty() || data.len() > MAX {
        return Err(());
    }
    Ok(data)
}

#[tauri::command]
pub async fn item_prices(game: String, traders: bool) -> Result<tauri::ipc::Response, ()> {
    let url = endpoint(&game, traders)?;
    let mut response = crate::packs::client()
        .map_err(|_| ())?
        .get(url)
        .header("Accept-Encoding", "gzip")
        .header("Cache-Control", "no-cache")
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .map_err(|_| ())?;
    if response.status() != reqwest::StatusCode::OK {
        return Err(());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if bytes.len() + chunk.len() > MAX {
            return Err(());
        }
        bytes.extend_from_slice(&chunk);
    }
    let encoding = response
        .headers()
        .get("content-encoding")
        .map(|h| h.to_str())
        .transpose()
        .map_err(|_| ())?
        .unwrap_or("");
    Ok(tauri::ipc::Response::new(decode(bytes, encoding)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_price_feeds() {
        for mode in ["regular", "pve", "pvp-season"] {
            assert_eq!(
                endpoint(mode, false).unwrap(),
                format!("https://json.tarkov.dev/{mode}/prices")
            );
        }
        for mode in ["pvp", "../items", "pve?x=1", "https://example.org"] {
            assert!(endpoint(mode, false).is_err());
            assert!(endpoint(mode, true).is_err());
        }
    }
    #[test]
    fn bounded_gzip_and_identity() {
        use flate2::{write::GzEncoder, Compression};
        use std::io::Write;
        let raw = br#"{"data":{"prices":{}}}"#;
        let gzip = |buf: &[u8]| {
            let mut writer = GzEncoder::new(Vec::new(), Compression::fast());
            writer.write_all(buf).unwrap();
            writer.finish().unwrap()
        };
        assert_eq!(decode(gzip(raw), "gzip").unwrap(), raw);
        assert_eq!(decode(raw.to_vec(), "").unwrap(), raw);
        assert!(decode(raw.to_vec(), "gzip").is_err());
        assert!(decode(gzip(&vec![0; MAX + 1]), "gzip").is_err());
    }
}
