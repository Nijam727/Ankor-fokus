import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { call, on, win, type QuickParse } from "../api";
import { t } from "../i18n";
import { Btn, Icon, QuickChips, useQuickParse } from "../ui";

/**
 * Built-in guide. Opens by itself on a fresh install ("welcome") and after an update ("new"),
 * and from the tray menu, Settings or `--guide`.
 */

type GuideSettings = {
  settings: Record<string, string>;
  version: string;
  windows: boolean;
  calendar?: { count: number; checked: string; error: string; next?: { time: string; title: string } | null };
};

type Chapter = "welcome" | "new" | "tasks" | "hud" | "sela" | "guard" | "cal" | "bb" | "stats" | "end";

const BODY: Chapter[] = ["tasks", "hud", "sela", "guard", "cal", "bb", "stats", "end"];
const ICON: Record<Chapter, string> = {
  welcome: "anchor",
  new: "download",
  tasks: "plus",
  hud: "play",
  sela: "zap",
  guard: "eye-off",
  cal: "calendar",
  bb: "smile",
  stats: "chart",
  end: "square-check",
};

/** Newest first. `to` is the chapter that explains the item. */
const NOTES: { v: string; items: { key: string; to?: Chapter }[] }[] = [
  { v: "0.5.0", items: [{ key: "guide" }] },
  {
    v: "0.4.0",
    items: [
      { key: "quick", to: "tasks" },
      { key: "apps", to: "guard" },
      { key: "cal", to: "cal" },
      { key: "bb", to: "bb" },
      { key: "stats", to: "stats" },
      { key: "streak", to: "bb" },
    ],
  },
];

/** "0.10.0" > "0.9.1" */
function versionAtMost(v: string, max: string) {
  const a = v.split(".").map(Number);
  const b = max.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return true;
}

export default function Guide(props: { params: Record<string, string> }) {
  const [mode, setMode] = createSignal(props.params.mode ?? "");
  const [view] = createResource(() => call<GuideSettings>("settings_view"));
  const chapters = createMemo<Chapter[]>(() =>
    mode() === "welcome" ? ["welcome", ...BODY] : mode() === "new" ? ["new", "welcome", ...BODY] : ["welcome", "new", ...BODY],
  );
  const [index, setIndex] = createSignal(Math.max(0, chapters().indexOf(props.params.page as Chapter)));
  const chapter = () => chapters()[index()] ?? "welcome";
  const go = (c: Chapter) => setIndex(Math.max(0, chapters().indexOf(c)));
  const next = () => (index() < chapters().length - 1 ? setIndex(index() + 1) : void win.close());
  const back = () => index() > 0 && setIndex(index() - 1);

  const s = (k: string, fallback = "") => view()?.settings[k] || fallback;
  const hotkey = () => (view()?.windows ? s("capture_hotkey").trim() : "");
  const selaKey = () => (hotkey() ? (hotkey().toLowerCase().includes("shift") ? hotkey() : `Shift+${hotkey()}`) : "");
  const notes = () => NOTES.filter((n) => versionAtMost(n.v, view()?.version ?? "0.0.0"));

  const openQueue = (tab: string) => void call("open_window", { kind: "queue", params: { tab } });
  const openCapture = () => void call("open_window", { kind: "capture", params: {} });

  let scroller!: HTMLDivElement;
  onMount(async () => {
    // Opened again from the tray while already open: jump to the requested page.
    void on<Record<string, string>>("fa://params", (p) => {
      setMode(p.mode ?? "");
      setIndex(0);
    });
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
      else if (e.key === "Escape") void win.close();
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
    await win.show();
  });

  // ------------------------------------------------------------------ building blocks

  const Head = (p: { title: string; lead: string }) => (
    <div class="col" style={{ gap: "8px" }}>
      <h1 class="guide-title">{p.title}</h1>
      <p class="guide-lead">{p.lead}</p>
    </div>
  );

  const Point = (p: { icon?: string; title: string; body: string; children?: JSX.Element }) => (
    <div class="guide-point">
      <span class="guide-point-ic">
        <Icon name={p.icon ?? "arrow-right"} color="var(--muted)" />
      </span>
      <div class="col" style={{ gap: "2px" }}>
        <span class="guide-point-t">{p.title}</span>
        <span class="muted wrap">{p.body}</span>
        {p.children}
      </div>
    </div>
  );

  const Bullets = (p: { items: string[] }) => (
    <ul class="guide-bullets">
      <For each={p.items}>{(x) => <li>{x}</li>}</For>
    </ul>
  );

  const Example = (p: { text: string }) => {
    const [parsed] = createResource(() => call<QuickParse>("parse_quick", { text: p.text }));
    return (
      <div class="guide-example">
        <span class="mono guide-typed">{p.text}</span>
        <QuickChips parsed={parsed() ?? null} show={!!parsed()} />
      </div>
    );
  };

  const TryIt = () => {
    const [text, setText] = createSignal("");
    const quick = useQuickParse(text);
    return (
      <div class="col" style={{ gap: "6px" }}>
        <input class="input" placeholder={t("guide.tasks.try")} value={text()} onInput={(e) => setText(e.currentTarget.value)} />
        <QuickChips parsed={quick.parsed()} show={!!quick.parsed()} />
      </div>
    );
  };

  /** A HUD button drawn the way it looks on the HUD, with what it does. */
  const HudKey = (p: { icon: string; label?: string; tone?: "done" | "warn"; primary?: boolean; body: string }) => (
    <div class="guide-key">
      <span class={`btn ${p.primary ? "primary" : p.label ? "" : "icon"} guide-key-btn`} aria-hidden="true">
        <Icon name={p.icon} color={p.tone === "done" ? "var(--done)" : p.tone === "warn" ? "var(--warn)" : undefined} />
        <Show when={p.label}>
          <span>{p.label}</span>
        </Show>
      </span>
      <span class="muted wrap">{p.body}</span>
    </div>
  );

  const Kbd = (p: { k: string }) => (
    <span class="guide-kbd">
      <For each={p.k.split("+")}>{(part, i) => <>{i() > 0 && "+"}<span class="key">{part}</span></>}</For>
    </span>
  );

  // ------------------------------------------------------------------ chapters

  const Welcome = () => (
    <>
      <Head title={t("guide.welcome.title")} lead={t("guide.welcome.lead")} />
      <div class="col" style={{ gap: "16px" }}>
        <Point icon="anchor" title={t("guide.welcome.p1")} body={t("guide.welcome.p1b")} />
        <Point icon="list" title={t("guide.welcome.p2")} body={t("guide.welcome.p2b", { max: s("max_active_today", "3") })} />
        <Point icon="eye-off" title={t("guide.welcome.p3")} body={t("guide.welcome.p3b")} />
      </div>
    </>
  );

  const New = () => (
    <>
      <Head title={t("guide.new.title")} lead={t("guide.new.lead")} />
      <For each={notes()}>
        {(n) => (
          <div class="col" style={{ gap: "12px" }}>
            <span class="guide-section">{t("guide.new.version", { v: n.v })}</span>
            <For each={n.items}>
              {(item) => (
                <Point icon={ICON[item.to ?? "new"]} title={t(`guide.new.${item.key}`)} body={t(`guide.new.${item.key}_b`)}>
                  <Show when={item.to}>
                    <Btn variant="link" label={`${t("guide.see")} →`} onClick={() => go(item.to!)} />
                  </Show>
                </Point>
              )}
            </For>
          </div>
        )}
      </For>
    </>
  );

  const Tasks = () => (
    <>
      <Head title={t("guide.tasks.title")} lead={hotkey() ? t("guide.tasks.lead", { hotkey: hotkey() }) : t("guide.tasks.lead_nokey")} />
      <div class="guide-box col" style={{ gap: "10px" }}>
        <For each={["guide.tasks.ex1", "guide.tasks.ex2", "guide.tasks.ex3"]}>{(k) => <Example text={t(k)} />}</For>
        <TryIt />
      </div>
      <Point icon="search" title={t("guide.tasks.tags")} body={t("guide.tasks.tags_b")} />
      <Point icon="list-checks" title={t("guide.tasks.kinds")} body={t("guide.tasks.kinds_b")} />
      <Point icon="inbox" title={t("guide.tasks.buckets")} body={t("guide.tasks.buckets_b")} />
      <div>
        <Btn icon="plus" label={t("guide.tasks.action")} onClick={openCapture} />
      </div>
    </>
  );

  const Hud = () => (
    <>
      <Head title={t("guide.hud.title")} lead={t("guide.hud.lead")} />
      <div class="guide-box guide-keys">
        <HudKey icon="play" primary label={t("hud.start")} body={t("guide.hud.start", { min: s("timebox_minutes", "25") })} />
        <HudKey icon="check" tone="done" label={t("hud.done")} body={t("guide.hud.done")} />
        <HudKey icon="zap" tone="warn" label={t("hud.sela")} body={t("guide.hud.sela")} />
        <HudKey icon="undo" body={t("guide.hud.back")} />
        <HudKey icon="link" body={t("guide.hud.links")} />
        <HudKey icon="list" body={t("guide.hud.queue")} />
        <HudKey icon="plus" body={t("guide.hud.add")} />
        <HudKey icon="smile" body={t("guide.hud.pet")} />
      </div>
      <Point icon="arrow-right" title={t("guide.hud.step")} body={t("guide.hud.step_b")} />
      <Point icon="clock" title={t("guide.hud.timebox")} body={t("guide.hud.timebox_b")} />
    </>
  );

  const Sela = () => (
    <>
      <Head title={t("guide.sela.title")} lead={selaKey() ? t("guide.sela.lead", { sela: selaKey() }) : t("guide.sela.lead_nokey")} />
      <ol class="guide-steps">
        <li>
          <span class="guide-point-t">{t("guide.sela.s1")}</span>
          <Show when={selaKey()}>
            <Kbd k={selaKey()} />
          </Show>
        </li>
        <li>
          <span class="guide-point-t">{t("guide.sela.s2")}</span>
          <span class="muted">{t("guide.sela.s2b")}</span>
        </li>
        <li>
          <span class="guide-point-t">{t("guide.sela.s3")}</span>
        </li>
        <li>
          <span class="guide-point-t">{t("guide.sela.s4")}</span>
        </li>
      </ol>
    </>
  );

  const Guard = () => {
    const rows = () => [
      { icon: "notes", label: t("guide.guard.chat"), secs: s("chat_detour_seconds", "120"), apps: s("chat_keywords") },
      { icon: "play", label: t("guide.guard.fun"), secs: s("entertainment_detour_seconds", "20"), apps: s("entertainment_keywords") },
      { icon: "eye-off", label: t("guide.guard.off"), secs: s("offtask_detour_seconds", "60"), apps: "" },
    ];
    return (
      <>
        <Head title={t("guide.guard.title")} lead={t("guide.guard.lead")} />
        <div class="guide-box col" style={{ gap: "10px" }}>
          <For each={rows()}>
            {(r) => (
              <div class="guide-allow">
                <Icon name={r.icon} color="var(--muted)" />
                <div class="col grow" style={{ gap: "0" }}>
                  <span>{r.label}</span>
                  <Show when={r.apps}>
                    <span class="faint ellipsis">{r.apps.split(",").join(", ")}</span>
                  </Show>
                </div>
                <span class="mono guide-secs">{t("guide.guard.secs", { s: r.secs })}</span>
              </div>
            )}
          </For>
        </div>
        <Point icon="alert" title={t("guide.guard.overlay")} body={t("guide.guard.overlay_b")} />
        <Point icon="pencil" title={t("guide.guard.apps")} body={t("guide.guard.apps_b")} />
        <span class="faint">{t("guide.guard.settings")}</span>
      </>
    );
  };

  const Cal = () => {
    const c = () => view()?.calendar;
    const connected = () => !!s("calendar_ics_url").trim();
    return (
      <>
        <Head title={t("guide.cal.title")} lead={t("guide.cal.lead")} />
        <Bullets
          items={[t("guide.cal.b1"), t("guide.cal.b2", { n: s("calendar_lead_minutes", "10") }), t("guide.cal.b3"), t("guide.cal.b4")]}
        />
        <Point icon="search" title={t("guide.cal.where")} body={t("settings.ics_hint")} />
        <div class="row">
          <Btn icon="calendar" variant={connected() ? undefined : "primary"} label={t("guide.cal.action")} onClick={() => openQueue("settings")} />
          <span class="faint ellipsis">
            {!connected()
              ? t("settings.cal_off")
              : c()?.error
                ? t("settings.cal_error", { err: c()!.error })
                : t("settings.cal_status", { n: c()?.count ?? 0, time: c()?.checked || "—" })}
          </span>
        </div>
      </>
    );
  };

  const Bb = () => (
    <>
      <Head title={t("guide.bb.title")} lead={t("guide.bb.lead")} />
      <Bullets items={[t("guide.bb.b1"), t("guide.bb.b2"), t("guide.bb.b3")]} />
      <Point icon="smile" title={t("guide.bb.pet")} body={t("guide.bb.pet_b")} />
      <Point icon="flame" title={t("guide.bb.streak")} body={t("guide.bb.streak_b")} />
      <span class="faint">{t("guide.bb.settings")}</span>
    </>
  );

  const StatsPage = () => (
    <>
      <Head title={t("guide.stats.title")} lead={t("guide.stats.lead")} />
      <Point icon="chart" title={t("queue.tab_stats")} body={t("guide.stats.b1")} />
      <Point icon="check" title={t("queue.tab_done")} body={t("guide.stats.b2")} />
      <Point icon="download" title={t("queue.export_md")} body={t("guide.stats.b3")} />
      <div>
        <Btn icon="chart" label={t("guide.stats.action")} onClick={() => openQueue("stats")} />
      </div>
    </>
  );

  const End = () => (
    <>
      <Head title={t("guide.end.title")} lead={t("guide.end.lead")} />
      <div class="guide-box col" style={{ gap: "10px" }}>
        <span class="guide-section">{t("guide.end.keys")}</span>
        <Show when={hotkey()}>
          <div class="guide-allow">
            <span class="grow">{t("guide.end.key_capture")}</span>
            <Kbd k={hotkey()} />
          </div>
          <div class="guide-allow">
            <span class="grow">{t("guide.end.key_sela")}</span>
            <Kbd k={selaKey()} />
          </div>
        </Show>
        <div class="guide-allow">
          <span class="grow">{t("guide.end.key_hud")}</span>
          <span class="muted">{t("guide.end.key_hud_b")}</span>
        </div>
      </div>
      <span class="faint wrap">{t("guide.end.reopen")}</span>
      <div class="row">
        <Btn
          variant="primary"
          icon="plus"
          label={t("guide.end.first")}
          onClick={() => {
            openCapture();
            void win.close();
          }}
        />
        <Btn icon="list" label={t("guide.end.settings")} onClick={() => openQueue("settings")} />
      </div>
    </>
  );

  const PAGES: Record<Chapter, () => JSX.Element> = {
    welcome: Welcome,
    new: New,
    tasks: Tasks,
    hud: Hud,
    sela: Sela,
    guard: Guard,
    cal: Cal,
    bb: Bb,
    stats: StatsPage,
    end: End,
  };

  const Page = () => {
    const c = chapter();
    // Each page starts at the top.
    queueMicrotask(() => scroller && (scroller.scrollTop = 0));
    return PAGES[c]();
  };

  return (
    <div class="guide">
      <nav class="guide-nav" aria-label={t("tray.guide")}>
        <div class="row guide-brand">
          <Icon name="anchor" color="var(--accent)" size={18} />
          <span>Focus Anchor</span>
        </div>
        <For each={chapters()}>
          {(c, i) => (
            <button type="button" class={`guide-nav-item ${i() === index() ? "on" : ""} ${i() < index() ? "seen" : ""}`} onClick={() => setIndex(i())}>
              <Icon name={i() < index() ? "check" : ICON[c]} size={14} />
              <span class="ellipsis">{t(`guide.${c}.nav`)}</span>
            </button>
          )}
        </For>
      </nav>
      <main class="guide-main">
        <div class="guide-scroll scroll" ref={scroller}>
          <Show when={view()} fallback={<div class="empty">…</div>}>
            <div class="guide-page">{Page()}</div>
          </Show>
        </div>
        <footer class="guide-foot">
          <span class="faint">{t("guide.page", { n: index() + 1, total: chapters().length })}</span>
          <span class="spacer" />
          <Show when={index() > 0}>
            <Btn variant="ghost" icon="arrow-left" label={t("guide.back")} onClick={back} />
          </Show>
          <Btn
            variant="primary"
            icon={index() === chapters().length - 1 ? "check" : undefined}
            label={index() === chapters().length - 1 ? t("guide.finish") : t("guide.next")}
            onClick={next}
          >
            <Show when={index() < chapters().length - 1}>
              <Icon name="arrow-right" />
            </Show>
          </Btn>
        </footer>
      </main>
    </div>
  );
}
