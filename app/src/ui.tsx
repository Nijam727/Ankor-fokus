import { For, Show, createEffect, createSignal, on as track, onCleanup, onMount, type JSX } from "solid-js";
import { ICONS } from "./icons";
import { call, win, type QuickParse } from "./api";
import { t } from "./i18n";

export function Icon(props: { name: string; size?: number; color?: string; stroke?: number }) {
  const size = () => props.size ?? 16;
  return (
    <svg
      class="ic"
      width={size()}
      height={size()}
      viewBox="0 0 24 24"
      fill="none"
      stroke={props.color ?? "currentColor"}
      stroke-width={props.stroke ?? 1.5}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      innerHTML={ICONS[props.name] ?? ""}
    />
  );
}

/** Meaning lives in the icon colour: done = green, warn = amber; the button stays neutral. */
const TONE: Record<string, string> = { done: "var(--done)", warn: "var(--warn)", danger: "var(--danger)" };

export function Btn(props: {
  label?: string;
  icon?: string;
  tone?: "done" | "warn" | "danger";
  variant?: "primary" | "ghost" | "icon" | "chip" | "link";
  title?: string;
  count?: string;
  disabled?: boolean;
  wide?: boolean;
  onClick?: (e: MouseEvent) => void;
  children?: JSX.Element;
}) {
  const cls = () =>
    ["btn", props.variant ?? "", props.wide ? "wide" : "", props.variant === "icon" && props.count ? "with-count" : ""]
      .filter(Boolean)
      .join(" ");
  return (
    <button
      type="button"
      class={cls()}
      title={props.title}
      aria-label={props.title ?? props.label}
      disabled={props.disabled}
      onClick={(e) => props.onClick?.(e)}
    >
      <Show when={props.icon}>
        <Icon name={props.icon!} color={props.tone ? TONE[props.tone] : undefined} />
      </Show>
      <Show when={props.label}>
        <span class={props.variant === "chip" || props.variant === "link" ? "ellipsis" : ""}>{props.label}</span>
      </Show>
      <Show when={props.count}>
        <span class="count">{props.count}</span>
      </Show>
      {props.children}
    </button>
  );
}

export function KindPicker(props: { value: string; onChange: (k: string) => void; hints?: boolean }) {
  const label = (k: string) => (props.hints ? t(`kind.${k}_hint`) : t(`kind.${k}`));
  return (
    <div class="segment" role="radiogroup">
      <For each={["support", "major"]}>
        {(k) => (
          <button type="button" class={props.value === k ? "on" : ""} aria-checked={props.value === k} onClick={() => props.onChange(k)}>
            {label(k)}
          </button>
        )}
      </For>
    </div>
  );
}

export function Keys(props: { items: [string, string][] }) {
  return (
    <div class="keys">
      <For each={props.items}>
        {([key, label]) => (
          <span>
            <span class="key">{key}</span>
            {label}
          </span>
        )}
      </For>
    </div>
  );
}

export function TimeLine(props: { progress: number; tone: string }) {
  return (
    <div class={`line ${props.tone === "running" ? "" : props.tone}`}>
      <i style={{ width: `${Math.round(props.progress * 1000) / 10}%` }} />
    </div>
  );
}

export function StepLine(props: { text: string; icon?: string }) {
  return (
    <div class="row top">
      <span class="muted" style={{ "padding-top": "1px" }}>
        <Icon name={props.icon ?? "arrow-right"} color="var(--faint)" />
      </span>
      <span class="muted wrap grow">{props.text}</span>
    </div>
  );
}

/**
 * Size the native window to the panel's content. Dialogs are centred and shown after the
 * first fit; `bottom` keeps the bottom edge fixed (the pet grows upwards).
 */
export function useFitWindow(
  el: () => HTMLElement | undefined,
  opts: { width?: number; show?: boolean; focus?: boolean; center?: boolean; bottom?: boolean; clamp?: boolean } = {},
) {
  let first = true;
  const [ready, setReady] = createSignal(false);
  const fit = async () => {
    const node = el();
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const width = opts.width ?? rect.width;
    if (opts.bottom && !first) await win.sizeFromBottom(width, rect.height);
    else await win.size(width, rect.height);
    if (opts.clamp) await win.keepOnScreen();
    if (first) {
      first = false;
      if (opts.center) await win.center();
      if (opts.show !== false) await win.show(opts.focus ?? true);
      setReady(true);
    }
  };
  onMount(() => {
    const node = el();
    if (!node) return;
    const ro = new ResizeObserver(() => void fit());
    ro.observe(node);
    onCleanup(() => ro.disconnect());
    void fit();
  });
  return ready;
}

/** Esc closes a dialog window. */
export function useEscape(handler: () => void) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      handler();
    }
  };
  onMount(() => window.addEventListener("keydown", onKey));
  onCleanup(() => window.removeEventListener("keydown", onKey));
}

/** Auto-growing textarea height. */
export function autoGrow(el: HTMLTextAreaElement, min = 58, max = 160) {
  const resize = () => {
    el.style.height = "auto";
    el.style.height = `${Math.min(max, Math.max(min, el.scrollHeight + 2))}px`;
  };
  el.addEventListener("input", resize);
  queueMicrotask(resize);
}

/** Live natural-language parse of a capture field ("balas tiket jam 14 #support"). */
export function useQuickParse(text: () => string) {
  const [parsed, setParsed] = createSignal<QuickParse | null>(null);
  let timer: number | undefined;
  createEffect(
    track(text, (value) => {
      window.clearTimeout(timer);
      if (!value.trim()) return setParsed(null);
      timer = window.setTimeout(async () => setParsed(await call<QuickParse>("parse_quick", { text: value })), 120);
    }),
  );
  onCleanup(() => window.clearTimeout(timer));
  /** True when the parser recognised something beyond the title. */
  const found = () => {
    const p = parsed();
    return !!p && (!!p.kind || !!p.due_time || p.inbox || p.sela);
  };
  return { parsed, found };
}

/** Chips showing what the parser picked up; hidden when it found nothing. */
export function QuickChips(props: { parsed: QuickParse | null; show: boolean; hint?: boolean }) {
  return (
    <Show
      when={props.show && props.parsed}
      fallback={
        <Show when={props.hint}>
          <span class="faint">{t("quick.hint")}</span>
        </Show>
      }
    >
      <div class="chips">
        <Icon name="arrow-right" color="var(--faint)" size={14} />
        <span class="chip-text ellipsis">{props.parsed!.title}</span>
        <Show when={props.parsed!.kind}>
          <span class="chip">{t(`kind.${props.parsed!.kind}`)}</span>
        </Show>
        <Show when={props.parsed!.due_time}>
          <span class="chip mono">{t("quick.due", { t: props.parsed!.due_time! })}</span>
        </Show>
        <Show when={props.parsed!.inbox}>
          <span class="chip">{t("quick.inbox")}</span>
        </Show>
        <Show when={props.parsed!.sela}>
          <span class="chip warn">{t("quick.sela")}</span>
        </Show>
      </div>
    </Show>
  );
}
