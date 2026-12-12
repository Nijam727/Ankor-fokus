//! Natural-language quick capture (English + Indonesian).
//!
//! "balas tiket SSL jam 14 #support"  -> title "balas tiket SSL", support, due 14:00
//! "review payment PR 2pm major"      -> title "review payment PR", major, due 14:00
//! "! restart the mail server"         -> interrupt now
//! "write the OJS report besok"       -> Inbox
//!
//! Hashtags and clock times are recognised anywhere. Bare words ("major", "besok",
//! "inbox") only count at the end, so a title like "Review the support plugin" stays intact.
//! Dotted times ("14.30") need a prefix ("jam", "pukul", "at", "@") so "OJS 3.4" is left alone.

use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct QuickParse {
    pub title: String,
    /// "support" | "major" when the text names one.
    pub kind: Option<String>,
    /// "HH:MM"
    pub due_time: Option<String>,
    pub inbox: bool,
    pub sela: bool,
}

const MAJOR: &[&str] = &["major", "besar", "big", "deep"];
const SUPPORT: &[&str] = &["support", "kecil", "quick", "cepat", "small"];
const INBOX: &[&str] = &["inbox", "besok", "tomorrow", "nanti", "later", "someday"];
const SELA: &[&str] = &["sela", "urgent", "now", "sekarang"];
const TIME_PREFIX: &[&str] = &["jam", "pukul", "pkl", "at", "@"];

fn hhmm(h: u32, m: u32) -> Option<String> {
    (h <= 23 && m <= 59).then(|| format!("{h:02}:{m:02}"))
}

/// "14:00", "9:05", "2pm", "2:30pm", "11am", "14.30" (dots only when `allow_dot`).
fn parse_time(raw: &str, allow_dot: bool) -> Option<String> {
    let s = raw.trim_matches(|c: char| c == ',' || c == ';').to_ascii_lowercase();
    let (body, offset) = if let Some(b) = s.strip_suffix("pm") {
        (b.to_string(), Some(12))
    } else if let Some(b) = s.strip_suffix("am") {
        (b.to_string(), Some(0))
    } else {
        (s.clone(), None)
    };
    let body = body.trim_end_matches('.');
    let sep = if body.contains(':') { Some(':') } else if allow_dot && body.contains('.') { Some('.') } else { None };
    let (h, m) = match sep {
        Some(c) => {
            let (h, m) = body.split_once(c)?;
            if m.len() != 2 {
                return None;
            }
            (h.parse::<u32>().ok()?, m.parse::<u32>().ok()?)
        }
        None => {
            // A bare number is a time only with am/pm or a prefix ("jam 14").
            if offset.is_none() && !allow_dot {
                return None;
            }
            (body.parse::<u32>().ok()?, 0)
        }
    };
    if h == 0 && offset.is_none() && sep.is_none() {
        return None;
    }
    let h = match offset {
        Some(12) if h < 12 => h + 12,
        Some(0) if h == 12 => 0,
        Some(_) if h > 12 => return None,
        _ => h,
    };
    hhmm(h, m)
}

fn tag(word: &str) -> Option<&str> {
    word.strip_prefix('#').or_else(|| word.strip_prefix('!')).filter(|w| !w.is_empty())
}

pub fn parse_quick(text: &str) -> QuickParse {
    let mut out = QuickParse::default();
    let mut text = text.trim();
    if let Some(rest) = text.strip_prefix('!') {
        if rest.is_empty() || rest.starts_with(' ') {
            out.sela = true;
            text = rest.trim();
        }
    }
    let mut words: Vec<String> = Vec::new();
    let tokens: Vec<&str> = text.split_whitespace().collect();
    let mut i = 0;
    while i < tokens.len() {
        let tok = tokens[i];
        let low = tok.to_lowercase();
        // "jam 14", "pukul 9.30", "at 2pm", "@ 14:00"
        if TIME_PREFIX.contains(&low.as_str()) && i + 1 < tokens.len() {
            if let Some(t) = parse_time(tokens[i + 1], true) {
                out.due_time = Some(t);
                i += 2;
                continue;
            }
        }
        if let Some(rest) = low.strip_prefix('@') {
            if let Some(t) = parse_time(rest, true) {
                out.due_time = Some(t);
                i += 1;
                continue;
            }
        }
        if let Some(t) = parse_time(&low, false) {
            out.due_time = Some(t);
            i += 1;
            continue;
        }
        if let Some(word) = tag(&low) {
            let word = word.trim_end_matches(|c: char| !c.is_alphanumeric());
            let mut hit = true;
            if MAJOR.contains(&word) {
                out.kind = Some("major".into());
            } else if SUPPORT.contains(&word) {
                out.kind = Some("support".into());
            } else if INBOX.contains(&word) {
                out.inbox = true;
            } else if SELA.contains(&word) {
                out.sela = true;
            } else {
                hit = false;
            }
            if hit {
                i += 1;
                continue;
            }
        }
        words.push(tok.to_string());
        i += 1;
    }
    // Bare keywords at the end: "... 14:00 support", "... besok".
    while words.len() > 1 {
        let last = words.last().unwrap().to_lowercase();
        let last = last.trim_end_matches(|c: char| !c.is_alphanumeric());
        if out.kind.is_none() && MAJOR.contains(&last) {
            out.kind = Some("major".into());
        } else if out.kind.is_none() && SUPPORT.contains(&last) {
            out.kind = Some("support".into());
        } else if !out.inbox && INBOX.contains(&last) {
            out.inbox = true;
        } else {
            break;
        }
        words.pop();
    }
    out.title = words.join(" ").trim_end_matches(|c: char| c == ',' || c == '-' || c == '—').trim().to_string();
    if out.sela {
        out.inbox = false;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> QuickParse {
        parse_quick(s)
    }

    #[test]
    fn indonesian_time_and_kind() {
        let r = p("balas tiket SSL jam 14 #support");
        assert_eq!(r.title, "balas tiket SSL");
        assert_eq!(r.kind.as_deref(), Some("support"));
        assert_eq!(r.due_time.as_deref(), Some("14:00"));
        assert!(!r.inbox && !r.sela);
    }

    #[test]
    fn english_pm_and_trailing_kind() {
        let r = p("review payment PR 2:30pm major");
        assert_eq!(r.title, "review payment PR");
        assert_eq!(r.kind.as_deref(), Some("major"));
        assert_eq!(r.due_time.as_deref(), Some("14:30"));
    }

    #[test]
    fn versions_and_inner_words_are_not_parsed() {
        let r = p("Upgrade OJS 3.4 support plugin docs");
        assert_eq!(r.title, "Upgrade OJS 3.4 support plugin docs");
        assert_eq!(r.kind, None);
        assert_eq!(r.due_time, None);
        let r = p("Review the support plugin");
        assert_eq!(r.title, "Review the support plugin");
        assert_eq!(r.kind, None);
    }

    #[test]
    fn inbox_and_sela() {
        let r = p("tulis laporan OJS besok");
        assert_eq!(r.title, "tulis laporan OJS");
        assert!(r.inbox);
        let r = p("! restart mail server");
        assert!(r.sela);
        assert_eq!(r.title, "restart mail server");
        let r = p("server down #urgent #inbox");
        assert!(r.sela && !r.inbox);
    }

    #[test]
    fn clock_times() {
        assert_eq!(p("call 09:05").due_time.as_deref(), Some("09:05"));
        assert_eq!(p("call pukul 9.30").due_time.as_deref(), Some("09:30"));
        assert_eq!(p("call @16").due_time.as_deref(), Some("16:00"));
        assert_eq!(p("call 12am").due_time.as_deref(), Some("00:00"));
        assert_eq!(p("call 25:00").due_time, None);
        assert_eq!(p("only major").title, "only");
        assert_eq!(p("major").title, "major");
    }
}
