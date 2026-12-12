import { For, Show, createResource, onMount } from "solid-js";
import { call, on, type DayStat, type Stats } from "../api";
import { t } from "../i18n";
import { Icon } from "../ui";

/** "1 h 25 min" / "25 min" */
export function fmtDuration(seconds: number) {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return t("stats.min", { n: mins });
  return t("stats.hm", { h: Math.floor(mins / 60), m: mins % 60 });
}

const CATEGORY_TONE: Record<string, string> = { entertainment: "danger", chat: "warn", offtask: "warn" };

export default function StatsTab() {
  const [stats, { refetch }] = createResource(() => call<Stats>("stats_view"));
  onMount(() => void on("fa://changed", () => void refetch()));

  const empty = () => {
    const s = stats();
    return !s || (s.days.every((d) => !d.focus_seconds && !d.detours && !d.done_major && !d.done_support) && !s.streak);
  };
  const maxFocus = () => Math.max(1, ...(stats()?.days.map((d) => d.focus_seconds) ?? [1]));
  const tip = (d: DayStat) =>
    t("stats.day_tip", { date: d.date, focus: fmtDuration(d.focus_seconds), d: d.detours, done: d.done_major + d.done_support });

  return (
    <div class="scroll grow col" style={{ gap: "16px", "padding-right": "8px", "padding-top": "12px", "padding-bottom": "20px" }}>
      <Show when={stats()}>
        <div class="stat-grid">
          <div class="stat">
            <span class="l">{t("stats.focus_today")}</span>
            <span class="v">{fmtDuration(stats()!.today.focus_seconds)}</span>
          </div>
          <div class="stat">
            <span class="l">{t("stats.focus_week")}</span>
            <span class="v">{fmtDuration(stats()!.week.focus_seconds)}</span>
          </div>
          <div class="stat">
            <span class="l">{t("stats.detours_week")}</span>
            <span class="v">{stats()!.week.detours}</span>
            <span class="n">{t("stats.detours_note", { n: stats()!.week.overlays })}</span>
          </div>
          <div class="stat" title={t("stats.streak_hint")}>
            <span class="l row" style={{ gap: "4px" }}>
              <Icon name="flame" size={14} color={stats()!.streak ? "var(--warn)" : "var(--faint)"} />
              {t("stats.streak")}
            </span>
            <span class="v">{stats()!.streak}</span>
            <span class="n">{t("stats.streak_note", { n: stats()!.best_streak })}</span>
          </div>
        </div>

        <Show when={!empty()} fallback={<div class="empty">{t("stats.none")}</div>}>
          <div class="col" style={{ gap: "4px" }}>
            <div class="row">
              <h2 class="heading grow">{t("stats.last_days")}</h2>
              <span class="muted">
                {t("stats.done_week", { support: stats()!.week.done_support, major: stats()!.week.done_major })}
              </span>
            </div>
            <div class="bars" role="img" aria-label={t("stats.last_days")}>
              <For each={stats()!.days}>
                {(d, i) => (
                  <div class={`bar-col ${i() === stats()!.days.length - 1 ? "today" : ""}`} title={tip(d)}>
                    <div class="dot-row">
                      <For each={Array.from({ length: Math.min(d.detours, 4) })}>{() => <i />}</For>
                    </div>
                    <div
                      class={`bar ${d.focus_seconds ? "" : "zero"}`}
                      style={{ height: `${d.focus_seconds ? Math.max(4, (d.focus_seconds / maxFocus()) * 80) : 2}px` }}
                    />
                    <span class="bar-label">{d.date.slice(8)}</span>
                  </div>
                )}
              </For>
            </div>
          </div>

          <div class="row top" style={{ gap: "24px", "align-items": "flex-start" }}>
            <div class="col grow" style={{ gap: "8px", flex: "1", "min-width": "0" }}>
              <h2 class="heading">{t("stats.top_tasks")}</h2>
              <Show when={stats()!.tasks.length} fallback={<span class="faint">{t("stats.none")}</span>}>
                <div class="rank-list">
                  <For each={stats()!.tasks}>
                    {(row) => (
                      <div class="rank-row">
                        <span class="ellipsis">{row.title || `#${row.task_id}`}</span>
                        <span class="muted mono">{fmtDuration(row.seconds)}</span>
                        <div class="track">
                          <div class="fill" style={{ width: `${(row.seconds / stats()!.tasks[0].seconds) * 100}%` }} />
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
            <div class="col grow" style={{ gap: "8px", flex: "1", "min-width": "0" }}>
              <h2 class="heading">{t("stats.top_distractions")}</h2>
              <Show when={stats()!.distractions.length} fallback={<span class="faint">{t("stats.no_detours")}</span>}>
                <div class="rank-list">
                  <For each={stats()!.distractions}>
                    {(row) => (
                      <div class="rank-row">
                        <span class="ellipsis">{row.keyword || t(row.category === "chat" ? "hud.detour_chat" : "hud.detour_fun")}</span>
                        <span class="muted mono">{t("stats.detour_row", { n: row.count, m: fmtDuration(row.seconds) })}</span>
                        <div class="track">
                          <div
                            class={`fill ${CATEGORY_TONE[row.category] ?? ""}`}
                            style={{ width: `${(row.count / stats()!.distractions[0].count) * 100}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </div>
        </Show>
      </Show>
    </div>
  );
}
