//! Download the user's ICS feed. Runs on the calendar thread, never under the state lock.

use std::time::Duration;

use focus_anchor_core::calendar::{parse_ics, CalEvent};
use focus_anchor_core::store::local_now;

/// Events overlapping the next 48 hours.
pub fn fetch(url: &str) -> Result<Vec<CalEvent>, String> {
    let url = url.trim();
    let url = match url.strip_prefix("webcal://") {
        Some(rest) => format!("https://{rest}"),
        None => url.to_string(),
    };
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("the address must start with https://".into());
    }
    let body = ureq::get(&url)
        .timeout(Duration::from_secs(20))
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(code, _) => format!("HTTP {code}"),
            other => other.to_string(),
        })?
        .into_string()
        .map_err(|e| e.to_string())?;
    if !body.contains("BEGIN:VCALENDAR") {
        return Err("not an iCal (ICS) file".into());
    }
    Ok(parse_ics(&body, local_now(), 48))
}
