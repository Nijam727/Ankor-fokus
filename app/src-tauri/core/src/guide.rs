//! When to show the built-in guide on launch.
//!
//! `guide_seen` holds the app version the guide was last shown for. A fresh install (nothing
//! seen, no tasks yet) gets the full welcome tour; an update, or an older install that never
//! had the guide, opens on "what's new" for the running version. The same version never
//! opens it twice.

/// "welcome" | "new" | None.
pub fn launch_mode(seen: &str, current: &str, has_tasks: bool) -> Option<&'static str> {
    let seen = seen.trim();
    if seen == current {
        None
    } else if seen.is_empty() && !has_tasks {
        Some("welcome")
    } else {
        Some("new")
    }
}

#[cfg(test)]
mod tests {
    use super::launch_mode;

    #[test]
    fn fresh_install_gets_the_welcome_tour() {
        assert_eq!(launch_mode("", "0.5.0", false), Some("welcome"));
    }

    #[test]
    fn older_install_or_update_gets_whats_new() {
        assert_eq!(launch_mode("", "0.5.0", true), Some("new"));
        assert_eq!(launch_mode("0.4.0", "0.5.0", false), Some("new"));
    }

    #[test]
    fn same_version_is_shown_once() {
        assert_eq!(launch_mode("0.5.0", "0.5.0", true), None);
    }
}
