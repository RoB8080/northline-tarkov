//! Public market data only. Neither the host nor a player identifier comes from the WebView.
use flate2::read::GzDecoder;
use std::{io::Read, time::Duration};

const MAX: usize = 4 * 1024 * 1024;

fn endpoint(game: &str, traders: bool) -> Result<String, ()> {
    match game {
        "regular" | "pve" | "pvp-season" if traders => {
            Ok(format!("https://json.tarkov.dev/{game}/items"))
        }
        "regular" | "pve" | "pvp-season" => Ok(format!("https://json.tarkov.dev/{game}/prices")),
        _ => Err(()),
    }
}

fn decode(bytes: Vec<u8>, encoding: &str, limit: usize) -> Result<Vec<u8>, ()> {
    let data = match encoding {
        "gzip" => {
            let mut data = Vec::new();
            GzDecoder::new(bytes.as_slice())
                .take(limit as u64 + 1)
                .read_to_end(&mut data)
                .map_err(|_| ())?;
            data
        }
        "" | "identity" => bytes,
        _ => return Err(()),
    };
    if data.is_empty() || data.len() > limit {
        return Err(());
    }
    Ok(data)
}

// Restrict conditional headers to the quoted digest returned by the static feed.
fn valid_tag(tag: &str) -> bool {
    let raw = tag.strip_prefix("W/").unwrap_or(tag);
    raw.len() == 34
        && raw.starts_with('"')
        && raw.ends_with('"')
        && raw.as_bytes()[1..33].iter().all(u8::is_ascii_hexdigit)
}

#[derive(serde::Deserialize)]
struct Envelope {
    data: Items,
}
#[derive(serde::Deserialize)]
struct Items {
    items: std::collections::HashMap<String, Item>,
}
#[derive(serde::Deserialize)]
struct Item {
    #[serde(rename = "sellToTrader")]
    offers: Option<Vec<Offer>>,
}
#[derive(serde::Deserialize)]
struct Offer {
    #[serde(rename = "priceRUB")]
    price: Option<f64>,
}

fn project(raw: &[u8], etag: Option<String>) -> Result<Vec<u8>, ()> {
    let envelope: Envelope = serde_json::from_slice(raw).map_err(|_| ())?;
    let mut sell = std::collections::BTreeMap::new();
    for (id, item) in envelope.data.items {
        let price = item
            .offers
            .into_iter()
            .flatten()
            .filter_map(|o| o.price)
            .fold(0.0, f64::max);
        if price > 0.0 && id.len() == 24 && id.bytes().all(|b| b.is_ascii_hexdigit()) {
            sell.insert(id, price);
        }
    }
    if sell.is_empty() {
        return Err(());
    }
    serde_json::to_vec(&serde_json::json!({"sell":sell,"etag":etag})).map_err(|_| ())
}

#[tauri::command]
pub async fn item_prices(
    game: String,
    traders: bool,
    etag: Option<String>,
) -> Result<tauri::ipc::Response, ()> {
    let url = endpoint(&game, traders)?;
    let mut request = crate::packs::client()
        .map_err(|_| ())?
        .get(url)
        .header("Accept-Encoding", "gzip")
        .header("Cache-Control", "no-cache")
        .timeout(Duration::from_secs(if traders { 45 } else { 12 }));
    let conditional = etag.filter(|tag| traders && valid_tag(tag));
    if let Some(tag) = &conditional {
        request = request.header("If-None-Match", tag);
    }
    let mut response = request.send().await.map_err(|_| ())?;
    if response.status() == reqwest::StatusCode::NOT_MODIFIED && conditional.is_some() {
        return Ok(tauri::ipc::Response::new(br#"{"unchanged":true}"#.to_vec()));
    }
    let tag = response
        .headers()
        .get("etag")
        .and_then(|v| v.to_str().ok())
        .filter(|v| valid_tag(v))
        .map(str::to_owned);
    let limit = if traders { 32 * 1024 * 1024 } else { MAX };
    if response.status() != reqwest::StatusCode::OK {
        return Err(());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if bytes.len() + chunk.len() > limit {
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
    let encoding = encoding.to_owned();
    let result = tokio::task::spawn_blocking(move || {
        let raw = decode(bytes, &encoding, limit)?;
        if traders {
            project(&raw, tag)
        } else {
            Ok(raw)
        }
    })
    .await
    .map_err(|_| ())??;
    Ok(tauri::ipc::Response::new(result))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_price_feeds() {
        for mode in ["regular", "pve", "pvp-season"] {
            assert_eq!(
                endpoint(mode, true).unwrap(),
                format!("https://json.tarkov.dev/{mode}/items")
            );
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
    fn merchant_prices_only_and_etag_validation() {
        let tag = r#"W/"10299468ced101ef203cfec1892d5dd6""#;
        assert!(valid_tag(tag) && valid_tag(&tag[2..]));
        assert!(!valid_tag("*") && !valid_tag("arbitrary"));
        let raw=br#"{"data":{"items":{"aaaaaaaaaaaaaaaaaaaaaaaa":{"sellToTrader":[{"priceRUB":25},{"priceRUB":42},{"price":99}]},"bbbbbbbbbbbbbbbbbbbbbbbb":{"sellToTrader":null}}}}"#;
        let doc: serde_json::Value =
            serde_json::from_slice(&project(raw, Some(tag.to_owned())).unwrap()).unwrap();
        assert_eq!(
            doc,
            serde_json::json!({"sell":{"aaaaaaaaaaaaaaaaaaaaaaaa":42.0},"etag":tag})
        );
        assert!(project(br#"{"data":{"items":{}}}"#, None).is_err());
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
        assert_eq!(decode(gzip(raw), "gzip", MAX).unwrap(), raw);
        assert_eq!(decode(raw.to_vec(), "", MAX).unwrap(), raw);
        assert!(decode(raw.to_vec(), "gzip", MAX).is_err());
        assert!(decode(gzip(&vec![0; MAX + 1]), "gzip", MAX).is_err());
    }
}
