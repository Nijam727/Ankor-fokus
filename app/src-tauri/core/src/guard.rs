//! Pure detour-guard state machine: chat windows get a ~2 minute allowance,
//! entertainment ~20 seconds, then the soft interrupt overlay fires once.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WindowInfo {
    pub window_id: i64,
    /// Windows: "<exe name> <window class>" · X11: WM_CLASS
    pub wm_class: String,
    pub title: String,
    pub pid: u32,
}

impl WindowInfo {
    pub fn new(window_id: i64, wm_class: &str, title: &str) -> Self {
        WindowInfo { window_id, wm_class: wm_class.into(), title: title.into(), pid: 0 }
    }

    /// Short app label: the exe name on Windows ("chrome"), the WM_CLASS on X11.
    pub fn app_name(&self) -> String {
        let first = self.wm_class.split_whitespace().next().unwrap_or("");
        let name = first.trim_end_matches(".exe").trim_end_matches(".EXE");
        if name.is_empty() {
            self.title.chars().take(24).collect::<String>().to_lowercase()
        } else {
            name.to_lowercase()
        }
    }

    pub fn searchable_text(&self) -> String {
        format!("{} {}", self.wm_class, self.title).to_lowercase()
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct GuardConfig {
    pub enabled: bool,
    pub chat_detour_seconds: i64,
    pub entertainment_detour_seconds: i64,
    pub chat_keywords: Vec<String>,
    pub entertainment_keywords: Vec<String>,
    /// Seconds allowed outside the active task's app list before the overlay fires.
    pub offtask_detour_seconds: i64,
    /// The active task's allowed app keywords; empty = every non-distracting app is work.
    pub allowed_apps: Vec<String>,
}

impl Default for GuardConfig {
    fn default() -> Self {
        let words = |s: &str| s.split(',').map(String::from).collect();
        GuardConfig {
            enabled: true,
            chat_detour_seconds: 120,
            entertainment_detour_seconds: 20,
            chat_keywords: words("discord,whatsapp,web.whatsapp,telegram,slack"),
            entertainment_keywords: words(
                "youtube,tiktok,instagram,twitter,x.com,reddit,facebook,netflix,twitch,shorts",
            ),
            offtask_detour_seconds: 60,
            allowed_apps: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GuardState {
    Idle,
    Work,
    Detour,
    Snoozed,
    TriggerOverlay,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GuardTick {
    pub state: GuardState,
    /// "" | "chat" | "entertainment" | "offtask"
    pub category: String,
    pub remaining_seconds: i64,
    pub elapsed_seconds: i64,
    pub matched_keyword: String,
    pub window: Option<WindowInfo>,
    pub work_window_changed: bool,
}

impl GuardTick {
    fn idle() -> Self {
        GuardTick {
            state: GuardState::Idle,
            category: String::new(),
            remaining_seconds: 0,
            elapsed_seconds: 0,
            matched_keyword: String::new(),
            window: None,
            work_window_changed: false,
        }
    }
}

#[derive(Debug, Default)]
pub struct DetourGuard {
    pub config: GuardConfig,
    pub last_work_window: Option<WindowInfo>,
    detour_category: String,
    detour_started_at: Option<f64>,
    snooze_until: f64,
    overlay_triggered: bool,
}

impl DetourGuard {
    pub fn new(config: GuardConfig) -> Self {
        DetourGuard { config, ..Default::default() }
    }

    pub fn update_config(&mut self, config: GuardConfig) {
        self.config = config;
    }

    /// Entertainment is checked first so e.g. a YouTube tab is never treated as work.
    pub fn classify(&self, window: &WindowInfo) -> (&'static str, String) {
        let text = window.searchable_text();
        for kw in &self.config.entertainment_keywords {
            if !kw.is_empty() && text.contains(kw.as_str()) {
                return ("entertainment", kw.clone());
            }
        }
        for kw in &self.config.chat_keywords {
            if !kw.is_empty() && text.contains(kw.as_str()) {
                return ("chat", kw.clone());
            }
        }
        let allowed: Vec<&String> = self.config.allowed_apps.iter().filter(|a| !a.is_empty()).collect();
        if !allowed.is_empty() && !allowed.iter().any(|a| text.contains(a.as_str())) {
            return ("offtask", window.app_name());
        }
        ("work", String::new())
    }

    pub fn snooze(&mut self, now: f64, seconds: i64) {
        self.snooze_until = now + seconds.max(5) as f64;
        self.overlay_triggered = false;
    }

    pub fn reset_detour(&mut self) {
        self.detour_category.clear();
        self.detour_started_at = None;
        self.snooze_until = 0.0;
        self.overlay_triggered = false;
    }

    /// `is_own` tells whether the foreground window belongs to Focus Anchor itself.
    pub fn tick(&mut self, now: f64, active: Option<WindowInfo>, is_own: bool, focus_session_active: bool) -> GuardTick {
        let Some(window) = active else { return GuardTick::idle() };
        if is_own {
            return GuardTick::idle();
        }
        let (category, matched) = self.classify(&window);

        if category == "work" {
            let changed = self.last_work_window.as_ref().map(|w| w.window_id) != Some(window.window_id);
            self.last_work_window = Some(window.clone());
            self.reset_detour();
            return GuardTick { state: GuardState::Work, window: Some(window), work_window_changed: changed, ..GuardTick::idle() };
        }

        let base = GuardTick {
            category: category.to_string(),
            matched_keyword: matched,
            window: Some(window),
            ..GuardTick::idle()
        };

        if !self.config.enabled || !focus_session_active {
            self.reset_detour();
            return base;
        }

        if now < self.snooze_until {
            let rem = (self.snooze_until - now).round().max(0.0) as i64;
            return GuardTick { state: GuardState::Snoozed, remaining_seconds: rem, ..base };
        }

        if self.detour_category != category || self.detour_started_at.is_none() {
            self.detour_category = category.to_string();
            self.detour_started_at = Some(now);
            self.overlay_triggered = false;
        }

        let limit = match category {
            "chat" => self.config.chat_detour_seconds,
            "offtask" => self.config.offtask_detour_seconds,
            _ => self.config.entertainment_detour_seconds,
        };
        let elapsed = (now - self.detour_started_at.unwrap_or(now)).max(0.0) as i64;
        let remaining = (limit - elapsed).max(0);

        if elapsed >= limit && !self.overlay_triggered {
            self.overlay_triggered = true;
            return GuardTick { state: GuardState::TriggerOverlay, elapsed_seconds: elapsed, ..base };
        }
        GuardTick { state: GuardState::Detour, remaining_seconds: remaining, elapsed_seconds: elapsed, ..base }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wins() -> (WindowInfo, WindowInfo, WindowInfo) {
        (
            WindowInfo::new(0x100, "code Code", "app.py - Visual Studio Code"),
            WindowInfo::new(0x200, "google-chrome", "WhatsApp — Google Chrome"),
            WindowInfo::new(0x300, "google-chrome", "YouTube — Google Chrome"),
        )
    }

    #[test]
    fn chat_detour_allows_two_minutes_then_triggers_and_snoozes() {
        let (work, wa, _) = wins();
        let mut g = DetourGuard::new(GuardConfig::default());
        assert_eq!(g.tick(10.0, Some(work), false, true).state, GuardState::Work);
        assert_eq!(g.last_work_window.as_ref().unwrap().window_id, 0x100);
        let r1 = g.tick(11.0, Some(wa.clone()), false, true);
        assert_eq!((r1.state, r1.category.as_str(), r1.remaining_seconds), (GuardState::Detour, "chat", 120));
        let r2 = g.tick(131.0, Some(wa.clone()), false, true);
        assert_eq!(r2.state, GuardState::TriggerOverlay);
        g.snooze(132.0, 120);
        assert_eq!(g.tick(200.0, Some(wa), false, true).state, GuardState::Snoozed);
    }

    #[test]
    fn entertainment_triggers_in_twenty_seconds() {
        let (work, _, yt) = wins();
        let mut g = DetourGuard::new(GuardConfig::default());
        g.tick(0.0, Some(work), false, true);
        let r1 = g.tick(1.0, Some(yt.clone()), false, true);
        assert_eq!((r1.state, r1.category.as_str()), (GuardState::Detour, "entertainment"));
        assert_eq!(g.tick(21.0, Some(yt), false, true).state, GuardState::TriggerOverlay);
    }

    #[test]
    fn returning_to_work_resets_detour() {
        let (work, _, yt) = wins();
        let mut g = DetourGuard::new(GuardConfig::default());
        g.tick(0.0, Some(work.clone()), false, true);
        g.tick(1.0, Some(yt.clone()), false, true);
        assert_eq!(g.tick(10.0, Some(work), false, true).state, GuardState::Work);
        let again = g.tick(15.0, Some(yt), false, true);
        assert_eq!((again.state, again.remaining_seconds), (GuardState::Detour, 20));
    }

    #[test]
    fn allowed_apps_turn_other_apps_into_offtask() {
        let (work, wa, _) = wins();
        let mut cfg = GuardConfig::default();
        cfg.allowed_apps = vec!["code".into(), "terminal".into()];
        let mut g = DetourGuard::new(cfg);
        assert_eq!(g.tick(0.0, Some(work), false, true).state, GuardState::Work);
        let docs = WindowInfo::new(0x400, "chrome.exe Chrome_WidgetWin_1", "Tauri docs - Google Chrome");
        let r = g.tick(1.0, Some(docs.clone()), false, true);
        assert_eq!((r.state, r.category.as_str(), r.matched_keyword.as_str()), (GuardState::Detour, "offtask", "chrome"));
        assert_eq!(g.tick(61.0, Some(docs.clone()), false, true).state, GuardState::TriggerOverlay);
        // Chat rules still win over the allow list.
        assert_eq!(g.tick(62.0, Some(wa), false, true).category, "chat");
        // No list: the same window is work.
        g.config.allowed_apps.clear();
        assert_eq!(g.tick(63.0, Some(docs), false, true).state, GuardState::Work);
    }

    #[test]
    fn own_windows_and_paused_sessions_are_ignored() {
        let (_, _, yt) = wins();
        let mut g = DetourGuard::new(GuardConfig::default());
        assert_eq!(g.tick(0.0, Some(yt.clone()), true, true).state, GuardState::Idle);
        let paused = g.tick(1.0, Some(yt), false, false);
        assert_eq!((paused.state, paused.category.as_str()), (GuardState::Idle, "entertainment"));
    }
}
