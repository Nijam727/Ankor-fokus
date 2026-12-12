//! Minimal iCalendar (ICS) reader for meeting reminders.
//!
//! Handles what Google Calendar and Outlook publish for everyday meetings: UTC times
//! (`...Z`), local/TZID times (read as local wall-clock time), daily and weekly RRULEs with
//! INTERVAL / COUNT / UNTIL / BYDAY, EXDATE, moved instances (RECURRENCE-ID) and cancelled
//! events. All-day events are skipped: they are not meetings to stop work for.

use std::collections::HashSet;

use chrono::{Datelike, Duration, Local, NaiveDate, NaiveDateTime, TimeZone, Utc, Weekday};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CalEvent {
    pub uid: String,
    pub title: String,
    pub start: NaiveDateTime,
    pub end: NaiveDateTime,
}

impl CalEvent {
    /// Stable key for "already warned about this instance".
    pub fn key(&self) -> String {
        format!("{}@{}", self.uid, self.start.format("%Y%m%dT%H%M"))
    }
}

#[derive(Default)]
struct Raw {
    uid: String,
    summary: String,
    start: Option<NaiveDateTime>,
    end: Option<NaiveDateTime>,
    all_day: bool,
    rrule: String,
    exdates: Vec<NaiveDateTime>,
    recurrence_id: Option<NaiveDateTime>,
    cancelled: bool,
}

fn unfold(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for raw in text.split('\n') {
        let line = raw.trim_end_matches('\r');
        if (line.starts_with(' ') || line.starts_with('\t')) && !lines.is_empty() {
            lines.last_mut().unwrap().push_str(&line[1..]);
        } else {
            lines.push(line.to_string());
        }
    }
    lines
}

fn unescape(v: &str) -> String {
    v.replace("\\n", " ").replace("\\N", " ").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\")
}

/// Returns (datetime in local time, is_all_day).
fn parse_dt(params: &str, value: &str) -> Option<(NaiveDateTime, bool)> {
    let v = value.trim();
    if params.contains("VALUE=DATE") && !params.contains("VALUE=DATE-TIME") || (v.len() == 8 && !v.contains('T')) {
        let d = NaiveDate::parse_from_str(v, "%Y%m%d").ok()?;
        return Some((d.and_hms_opt(0, 0, 0)?, true));
    }
    if let Some(utc) = v.strip_suffix('Z') {
        let naive = NaiveDateTime::parse_from_str(utc, "%Y%m%dT%H%M%S").ok()?;
        let local = Utc.from_utc_datetime(&naive).with_timezone(&Local).naive_local();
        return Some((local, false));
    }
    // TZID=... or floating: read as local wall-clock time (no tz database here).
    NaiveDateTime::parse_from_str(v, "%Y%m%dT%H%M%S").ok().map(|d| (d, false))
}

fn split_prop(line: &str) -> Option<(String, String, String)> {
    let (head, value) = line.split_once(':')?;
    let (name, params) = match head.split_once(';') {
        Some((n, p)) => (n, p),
        None => (head, ""),
    };
    Some((name.to_ascii_uppercase(), params.to_ascii_uppercase(), value.to_string()))
}

fn weekday(code: &str) -> Option<Weekday> {
    // BYDAY may carry an ordinal ("1MO", "-1FR"); only the day matters for WEEKLY.
    let c = code.trim_start_matches(|ch: char| ch == '-' || ch == '+' || ch.is_ascii_digit());
    Some(match c {
        "MO" => Weekday::Mon,
        "TU" => Weekday::Tue,
        "WE" => Weekday::Wed,
        "TH" => Weekday::Thu,
        "FR" => Weekday::Fri,
        "SA" => Weekday::Sat,
        "SU" => Weekday::Sun,
        _ => return None,
    })
}

/// Expand one event into instances that overlap `[from, to)`.
fn expand(raw: &Raw, from: NaiveDateTime, to: NaiveDateTime, overridden: &HashSet<(String, NaiveDateTime)>) -> Vec<CalEvent> {
    let Some(start) = raw.start else { return Vec::new() };
    let dur = raw.end.map(|e| e - start).filter(|d| *d > Duration::zero()).unwrap_or(Duration::minutes(30));
    let make = |s: NaiveDateTime| CalEvent { uid: raw.uid.clone(), title: raw.summary.clone(), start: s, end: s + dur };
    let keep = |s: &NaiveDateTime| {
        *s + dur > from && *s < to && !raw.exdates.contains(s) && !overridden.contains(&(raw.uid.clone(), *s))
    };

    if raw.rrule.is_empty() || raw.recurrence_id.is_some() {
        return if keep(&start) { vec![make(start)] } else { Vec::new() };
    }

    let mut freq = String::new();
    let mut interval: i64 = 1;
    let mut count: Option<usize> = None;
    let mut until: Option<NaiveDateTime> = None;
    let mut byday: Vec<Weekday> = Vec::new();
    for part in raw.rrule.split(';') {
        let Some((k, v)) = part.split_once('=') else { continue };
        match k.to_ascii_uppercase().as_str() {
            "FREQ" => freq = v.to_ascii_uppercase(),
            "INTERVAL" => interval = v.parse::<i64>().unwrap_or(1).max(1),
            "COUNT" => count = v.parse().ok(),
            "UNTIL" => until = parse_dt("", v).map(|(d, all_day)| if all_day { d + Duration::days(1) } else { d }),
            "BYDAY" => byday = v.split(',').filter_map(weekday).collect(),
            _ => {}
        }
    }
    let past_end = |s: &NaiveDateTime, n: usize| until.map(|u| *s > u).unwrap_or(false) || count.map(|c| n >= c).unwrap_or(false);

    let mut out = Vec::new();
    let mut n = 0usize;
    match freq.as_str() {
        "DAILY" => {
            let mut s = start;
            // Long-running series without COUNT: jump close to the window instead of walking years.
            if count.is_none() {
                let gap = (from.date() - start.date()).num_days();
                if gap > interval {
                    s += Duration::days((gap / interval - 1) * interval);
                }
            }
            for _ in 0..5000 {
                if past_end(&s, n) || s >= to {
                    break;
                }
                if byday.is_empty() || byday.contains(&s.weekday()) {
                    n += 1;
                    if keep(&s) {
                        out.push(make(s));
                    }
                }
                s += Duration::days(interval);
            }
        }
        "WEEKLY" => {
            let days = if byday.is_empty() { vec![start.weekday()] } else { byday.clone() };
            let week0 = start.date() - Duration::days(start.weekday().num_days_from_monday() as i64);
            let mut week = week0;
            if count.is_none() {
                let gap_weeks = (from.date() - week0).num_days() / 7;
                if gap_weeks > interval {
                    week += Duration::weeks((gap_weeks / interval - 1) * interval);
                }
            }
            'weeks: for _ in 0..2000 {
                let mut in_week: Vec<NaiveDateTime> = days
                    .iter()
                    .map(|d| (week + Duration::days(d.num_days_from_monday() as i64)).and_time(start.time()))
                    .filter(|s| *s >= start)
                    .collect();
                in_week.sort();
                for s in in_week {
                    if past_end(&s, n) || s >= to {
                        break 'weeks;
                    }
                    n += 1;
                    if keep(&s) {
                        out.push(make(s));
                    }
                }
                week += Duration::weeks(interval);
            }
        }
        _ => {
            // MONTHLY / YEARLY and anything exotic: only the first instance.
            if keep(&start) {
                out.push(make(start));
            }
        }
    }
    out
}

/// Timed events overlapping `[now - 1 h, now + horizon_hours)`, soonest first.
pub fn parse_ics(text: &str, now: NaiveDateTime, horizon_hours: i64) -> Vec<CalEvent> {
    let mut raws: Vec<Raw> = Vec::new();
    let mut cur: Option<Raw> = None;
    for line in unfold(text) {
        let upper = line.to_ascii_uppercase();
        if upper == "BEGIN:VEVENT" {
            cur = Some(Raw::default());
            continue;
        }
        if upper == "END:VEVENT" {
            if let Some(r) = cur.take() {
                raws.push(r);
            }
            continue;
        }
        let Some(r) = cur.as_mut() else { continue };
        let Some((name, params, value)) = split_prop(&line) else { continue };
        match name.as_str() {
            "UID" => r.uid = value.trim().to_string(),
            "SUMMARY" => r.summary = unescape(value.trim()),
            "DTSTART" => {
                if let Some((d, all_day)) = parse_dt(&params, &value) {
                    r.start = Some(d);
                    r.all_day = all_day;
                }
            }
            "DTEND" => r.end = parse_dt(&params, &value).map(|(d, _)| d),
            "RRULE" => r.rrule = value.trim().to_string(),
            "EXDATE" => r.exdates.extend(value.split(',').filter_map(|v| parse_dt(&params, v).map(|(d, _)| d))),
            "RECURRENCE-ID" => r.recurrence_id = parse_dt(&params, &value).map(|(d, _)| d),
            "STATUS" => r.cancelled = value.trim().eq_ignore_ascii_case("CANCELLED"),
            _ => {}
        }
    }

    // Moved or cancelled single instances replace the matching occurrence of the series.
    let overridden: HashSet<(String, NaiveDateTime)> =
        raws.iter().filter_map(|r| r.recurrence_id.map(|d| (r.uid.clone(), d))).collect();
    let from = now - Duration::hours(1);
    let to = now + Duration::hours(horizon_hours.max(1));
    let mut events: Vec<CalEvent> = raws
        .iter()
        .filter(|r| !r.all_day && !r.cancelled)
        .flat_map(|r| expand(r, from, to, &overridden))
        .collect();
    for e in events.iter_mut() {
        if e.title.trim().is_empty() {
            e.title = "(no title)".into();
        }
    }
    events.sort_by_key(|e| e.start);
    events.dedup_by(|a, b| a.uid == b.uid && a.start == b.start);
    events
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    const ICS: &str = "BEGIN:VCALENDAR\r\n\
BEGIN:VEVENT\r\nUID:one\r\nSUMMARY:Client call\\, SSL\r\nDTSTART;TZID=Asia/Jakarta:20261214T140000\r\nDTEND;TZID=Asia/Jakarta:20261214T143000\r\nEND:VEVENT\r\n\
BEGIN:VEVENT\r\nUID:standup\r\nSUMMARY:Stand\r\n  up\r\nDTSTART:20261201T090000\r\nDTEND:20261201T091500\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR\r\nEXDATE:20261216T090000\r\nEND:VEVENT\r\n\
BEGIN:VEVENT\r\nUID:standup\r\nSUMMARY:Stand up (moved)\r\nRECURRENCE-ID:20261218T090000\r\nDTSTART:20261218T100000\r\nDTEND:20261218T101500\r\nEND:VEVENT\r\n\
BEGIN:VEVENT\r\nUID:allday\r\nSUMMARY:Holiday\r\nDTSTART;VALUE=DATE:20261215\r\nEND:VEVENT\r\n\
BEGIN:VEVENT\r\nUID:gone\r\nSUMMARY:Cancelled\r\nSTATUS:CANCELLED\r\nDTSTART:20261214T150000\r\nEND:VEVENT\r\n\
BEGIN:VEVENT\r\nUID:daily\r\nSUMMARY:Check tickets\r\nDTSTART:20261210T080000\r\nRRULE:FREQ=DAILY;COUNT=3\r\nEND:VEVENT\r\n\
END:VCALENDAR\r\n";

    #[test]
    fn reads_single_recurring_and_moved_events() {
        let ev = parse_ics(ICS, at("2026-12-14 08:00"), 24 * 8);
        let titles: Vec<(String, String)> =
            ev.iter().map(|e| (e.start.format("%a %d %H:%M").to_string(), e.title.clone())).collect();
        assert_eq!(
            titles,
            vec![
                ("Mon 14 09:00".to_string(), "Stand up".to_string()),
                ("Mon 14 14:00".to_string(), "Client call, SSL".to_string()),
                ("Fri 18 10:00".to_string(), "Stand up (moved)".to_string()),
                ("Mon 21 09:00".to_string(), "Stand up".to_string()),
            ]
        );
        assert_eq!(ev[1].end - ev[1].start, Duration::minutes(30));
    }

    #[test]
    fn daily_count_ends_series() {
        let ev = parse_ics(ICS, at("2026-12-11 07:00"), 24);
        assert!(ev.iter().any(|e| e.uid == "daily" && e.start == at("2026-12-11 08:00")));
        let later = parse_ics(ICS, at("2026-12-13 07:00"), 24);
        assert!(!later.iter().any(|e| e.uid == "daily"));
    }

    #[test]
    fn utc_times_convert_to_local() {
        let ics = "BEGIN:VEVENT\nUID:u\nSUMMARY:x\nDTSTART:20261214T070000Z\nEND:VEVENT\n";
        let local = Utc.with_ymd_and_hms(2026, 12, 14, 7, 0, 0).unwrap().with_timezone(&Local).naive_local();
        let ev = parse_ics(ics, local - Duration::hours(2), 24);
        assert_eq!(ev.len(), 1);
        assert_eq!(ev[0].start, local);
    }
}
