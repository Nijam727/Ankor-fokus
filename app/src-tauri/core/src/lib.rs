//! Focus Anchor core, shared by the desktop app and the CLI flags.
//!
//! Everything here is GUI-free and platform-neutral so it can be unit tested on any OS:
//! the SQLite task store (same schema as the Python 0.2 app, so `data.db` carries over),
//! the detour guard state machine, BB bridge parsing, Codex pet discovery and the EN/ID strings.

pub mod bb;
pub mod calendar;
pub mod guard;
pub mod guide;
pub mod i18n;
pub mod paths;
pub mod pets;
pub mod quick;
pub mod store;

pub use guard::{DetourGuard, GuardConfig, GuardState, GuardTick, WindowInfo};
pub use store::{Stats, Store, Subtask, Task, TaskThreadLink};
