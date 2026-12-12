// In-browser stand-in for the Rust backend, used by `vite dev` previews and screenshots only.
// Loaded lazily, so it never ships in the desktop bundle's startup path.

import strings from "./mock-strings.json";
import type { HudView, QuickParse, Stats, Task, TaskCard } from "./api";

const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
const lang = (params.get("lang") ?? "en") as "en" | "id";
const state = params.get("state") ?? "running";

const now = new Date();
const iso = (d: Date) => d.toISOString().slice(0, 19);
const ago = (min: number) => iso(new Date(now.getTime() - min * 60000));

function task(id: number, title: string, extra: Partial<Task> = {}): Task {
  return {
    id, title, description: "", kind: "support", next_step: "", bucket: "today", position: id * 10, due_time: "",
    last_work_window_id: 1, last_work_window_title: "", created_at: ago(600), completed_at: null,
    done_problem: "", done_solution: "", done_action: "", allowed_apps: "", ...extra,
  };
}
const card = (t: Task, extra: Partial<TaskCard> = {}): TaskCard => ({ ...t, subtasks: [], links: [], ...extra });

const ID = lang === "id";
const today: TaskCard[] = [
  card(
    task(1, ID ? "Upgrade jurnal OJS ke 3.4" : "Upgrade the OJS journal to 3.4", {
      kind: "major",
      next_step: ID ? "Cek log error migrasi tabel submission_files" : "Check the migration error log for submission_files",
      description: ID ? "Staging dulu, lalu produksi malam ini." : "Staging first, then production tonight.",
      allowed_apps: "code, windowsterminal, chrome",
    }),
    {
      subtasks: [
        { id: 1, task_id: 1, title: ID ? "Backup database" : "Back up the database", is_done: true },
        { id: 2, task_id: 1, title: ID ? "Jalankan upgrade.php di staging" : "Run upgrade.php on staging", is_done: false },
      ],
      links: [{ id: 1, task_id: 1, thread_id: "thr_abc123", thread_title: "OJS 3.4 upgrade" }],
    },
  ),
  card(task(2, ID ? "Balas tiket SSL klien" : "Reply to the client's SSL ticket", { due_time: "14:00" })),
  card(task(3, ID ? "Review PR plugin pembayaran" : "Review the payment plugin PR", { kind: "major" })),
  card(task(4, ID ? "Rapikan catatan rapat" : "Tidy up the meeting notes")),
];
const inbox: TaskCard[] = [card(task(5, ID ? "Ide: ekspor laporan bulanan" : "Idea: monthly report export", { bucket: "inbox" }))];
const done: TaskCard[] = [
  card(
    task(6, ID ? "Perbaiki cache Blazing" : "Fix the Blazing cache error", {
      bucket: "done", completed_at: ago(45),
      done_problem: ID ? "File cache korup saat tulis bersamaan" : "Cache file corrupted on concurrent writes",
      done_solution: ID ? "Tulis atomik dengan rename" : "Atomic write with rename",
    }),
  ),
  card(task(7, ID ? "Health check server A" : "Health check server A", { bucket: "done", completed_at: ago(130), kind: "major" })),
];

/** Same rules as core/src/quick.rs, enough for previews. */
function parseQuick(text: string): QuickParse {
  const out: QuickParse = { title: "", kind: null, due_time: null, inbox: false, sela: false };
  let rest = text.trim();
  if (/^!(\s|$)/.test(rest)) {
    out.sela = true;
    rest = rest.slice(1).trim();
  }
  const words: string[] = [];
  const toks = rest.split(/\s+/).filter(Boolean);
  for (let i = 0; i < toks.length; i++) {
    const low = toks[i].toLowerCase();
    const pre = ["jam", "pukul", "at", "@"].includes(low) && /^\d{1,2}([:.]\d{2})?$/.test(toks[i + 1] ?? "");
    if (pre) {
      const [h, m = "00"] = toks[++i].split(/[:.]/);
      out.due_time = `${h.padStart(2, "0")}:${m}`;
      continue;
    }
    const clock = /^(\d{1,2}):(\d{2})$/.exec(low) ?? /^(\d{1,2})(?::(\d{2}))?(am|pm)$/.exec(low);
    if (clock) {
      let h = Number(clock[1]);
      if (clock[3] === "pm" && h < 12) h += 12;
      out.due_time = `${String(h).padStart(2, "0")}:${clock[2] ?? "00"}`;
      continue;
    }
    const tag = /^[#!](\w+)/.exec(low)?.[1];
    if (tag && ["major", "besar", "big"].includes(tag)) out.kind = "major";
    else if (tag && ["support", "kecil", "quick", "cepat"].includes(tag)) out.kind = "support";
    else if (tag && ["inbox", "besok", "tomorrow"].includes(tag)) out.inbox = true;
    else if (tag && ["sela", "urgent"].includes(tag)) out.sela = true;
    else words.push(toks[i]);
  }
  while (words.length > 1) {
    const last = words[words.length - 1].toLowerCase();
    if (!out.kind && ["major", "besar"].includes(last)) out.kind = "major";
    else if (!out.kind && ["support", "kecil"].includes(last)) out.kind = "support";
    else if (!out.inbox && ["inbox", "besok", "tomorrow", "nanti"].includes(last)) out.inbox = true;
    else break;
    words.pop();
  }
  out.title = words.join(" ");
  return out;
}

function stats(): Stats {
  const focus = [52, 0, 95, 140, 61, 118, 0, 0, 75, 132, 88, 160, 104, 47];
  const det = [2, 0, 1, 4, 0, 2, 0, 0, 3, 1, 0, 2, 1, 1];
  const days = focus.map((m, i) => {
    const d = new Date(now.getTime() - (13 - i) * 86400000);
    return {
      date: d.toISOString().slice(0, 10), focus_seconds: m * 60, detours: det[i], detour_seconds: det[i] * 95,
      overlays: det[i] > 2 ? 1 : 0, done_support: m ? 2 : 0, done_major: m > 100 ? 1 : 0,
    };
  });
  const sum = (from: number) =>
    days.slice(from).reduce(
      (a, d) => ({ ...a, focus_seconds: a.focus_seconds + d.focus_seconds, detours: a.detours + d.detours, overlays: a.overlays + d.overlays, done_support: a.done_support + d.done_support, done_major: a.done_major + d.done_major }),
      { date: "", focus_seconds: 0, detours: 0, detour_seconds: 0, overlays: 0, done_support: 0, done_major: 0 },
    );
  return {
    days,
    today: { ...days[13], date: "today" },
    week: { ...sum(9), date: "week" },
    distractions: [
      { keyword: "youtube", category: "entertainment", count: 4, seconds: 380 },
      { keyword: "whatsapp", category: "chat", count: 3, seconds: 540 },
      { keyword: "explorer", category: "offtask", count: 1, seconds: 70 },
    ],
    tasks: [
      { task_id: 1, title: today[0].title, seconds: 7 * 3600 + 20 * 60 },
      { task_id: 3, title: today[2]?.title ?? "Review", seconds: 3 * 3600 + 5 * 60 },
      { task_id: 2, title: today[1].title, seconds: 50 * 60 },
    ],
    streak: 3,
    best_streak: 7,
  };
}

function hud(): HudView {
  const tone = state === "chat" ? "chat" : state === "fun" ? "fun" : state === "paused" ? "paused" : "running";
  return {
    task: state === "empty" ? null : today[0],
    depth: state === "empty" ? 0 : 1,
    subtasks: state === "empty" ? [] : today[0].subtasks,
    links: state === "empty" ? [] : today[0].links,
    timer: tone === "chat" ? `CHAT 01:12` : tone === "fun" ? (ID ? "HIBURAN 00:08" : "DISTRACTION 00:08") : "17:42",
    tone,
    progress: 0.29,
    banner: params.get("banner") ?? "",
    focus_running: tone === "running",
    can_return: true,
    compact: params.get("compact") === "1",
    pet_visible: true,
    next_event: params.get("event") ?? (ID ? "14:00 Rapat klien SSL" : "14:00 Client SSL call"),
    streak: 3,
  };
}

async function fakeSheet(): Promise<ArrayBuffer> {
  const cw = 192, ch = 208;
  const c = new OffscreenCanvas(cw * 8, ch * 9);
  const g = c.getContext("2d")!;
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < 6; col++) {
      const x = col * cw + cw / 2, y = row * ch + ch / 2 + Math.sin(col) * 8;
      g.fillStyle = "#38BDF8";
      g.beginPath();
      g.ellipse(x, y + 20, 70, 60, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#0F0F10";
      g.beginPath();
      g.arc(x - 22, y + 8, 8, 0, Math.PI * 2);
      g.arc(x + 22, y + 8, 8, 0, Math.PI * 2);
      g.fill();
    }
  return (await c.convertToBlob()).arrayBuffer();
}

const listeners: Record<string, ((p: unknown) => void)[]> = {};
export function listen(event: string, handler: (p: unknown) => void) {
  (listeners[event] ??= []).push(handler);
  return () => {};
}

export async function invoke(cmd: string, args: Record<string, unknown>): Promise<unknown> {
  switch (cmd) {
    case "boot":
      return { lang, strings: strings[lang], version: "0.5.0", settings: {} };
    case "hud_view":
      return hud();
    case "active_task":
      return state === "empty" ? null : today[0];
    case "get_task":
      return [...today, ...inbox, ...done].find((t) => t.id === args.id) ?? today[0];
    case "queue_view":
      return { today, inbox, max_active: 3, done_today: 2 };
    case "done_view":
      return { groups: [{ day: done[0].completed_at!.slice(0, 10), tasks: done }], count: done.length };
    case "bb_threads":
      return [
        { id: "thr_abc123", title: "OJS 3.4 upgrade", status: "active", updated_at: "" },
        { id: "thr_def456", title: "Payment plugin callback", status: "idle", updated_at: "" },
        { id: "thr_ghi789", title: "Server health dashboard", status: "error", updated_at: "" },
      ];
    case "settings_view":
      return {
        settings: {
          timebox_minutes: "25", max_active_today: "3", guard_enabled: "1", chat_detour_seconds: "120",
          entertainment_detour_seconds: "20", chat_keywords: "discord,whatsapp,web.whatsapp,telegram,slack",
          entertainment_keywords: "youtube,tiktok,instagram,twitter,x.com,reddit", pet_enabled: "1",
          bb_monitor_enabled: "1", pet_id: "blob", language: "auto", capture_hotkey: "Ctrl+Alt+T", autostart: "0",
          offtask_detour_seconds: "60", bb_auto_tasks: "1", calendar_lead_minutes: "10",
          calendar_ics_url: "https://calendar.google.com/calendar/ical/demo/private-demo/basic.ics",
        },
        pets: [{ id: "blob", name: "Blob" }],
        pets_dir: "C:\\Users\\you\\.codex\\pets",
        version: "0.5.0",
        windows: true,
        calendar: { count: 3, checked: "10:42", error: "", next: { time: "14:00", title: ID ? "Rapat klien SSL" : "Client SSL call" } },
      };
    case "pet_init":
      return {
        state: "running",
        running: [
          { key: "run:thr_abc123", kind: "running", title: "OJS 3.4 upgrade", subtitle: ID ? "BB berjalan · klik untuk buka" : "BB running · click to open", dismissible: false, opens_bb: true, thread_id: "thr_abc123" },
          { key: "done:thr_def456", kind: "done", title: "Payment plugin callback", subtitle: ID ? "BB selesai · klik untuk buka" : "BB finished · click to open", dismissible: true, opens_bb: true, thread_id: "thr_def456" },
        ],
        pet: { id: "blob", name: "Blob", version: 1 },
        pets: [{ id: "blob", name: "Blob", current: true }],
      };
    case "pet_sheet":
      return fakeSheet();
    case "copy_markdown":
      return strings[lang]["queue.copied"];
    case "export_markdown":
      return strings[lang]["queue.exported"].replace("{path}", "C:\\Users\\you\\AppData\\Local\\focus-anchor\\reports\\week.md");
    case "link_thread":
      return { status: "linked", title: "OJS 3.4 upgrade", id: "thr_abc123" };
    case "check_update":
      return null;
    case "parse_quick":
      return parseQuick(String(args.text ?? ""));
    case "stats_view":
      return stats();
    case "recent_apps":
      return ["code", "windowsterminal", "chrome", "explorer", "whatsapp"];
    default:
      return undefined;
  }
}
