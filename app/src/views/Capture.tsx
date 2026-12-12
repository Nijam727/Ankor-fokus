import { Show, createSignal, onMount } from "solid-js";
import { call, win, type QuickParse } from "../api";
import { t } from "../i18n";
import { Btn, Icon, KindPicker, Keys, QuickChips, autoGrow, useEscape, useFitWindow, useQuickParse } from "../ui";

/** Quick capture, or "Sela" (urgent interrupt) when `params.sela` is set. */
export default function Capture(props: { params: Record<string, string> }) {
  const sela = props.params.sela === "1";
  const [title, setTitle] = createSignal(props.params.title ?? "");
  const [kind, setKind] = createSignal("support");
  const [due, setDue] = createSignal("");
  const [step, setStep] = createSignal("");
  const [desc, setDesc] = createSignal("");
  const [inbox, setInbox] = createSignal(false);
  const [invalid, setInvalid] = createSignal(false);
  let panel: HTMLDivElement | undefined;
  let titleInput: HTMLInputElement | undefined;
  const quick = useQuickParse(title);

  useFitWindow(() => panel, { width: 520, center: true });
  useEscape(() => void win.close());
  onMount(() => setTimeout(() => titleInput?.focus(), 30));

  const commit = async (asSela: boolean) => {
    if (!title().trim()) {
      setInvalid(true);
      titleInput?.focus();
      return;
    }
    // Parse once more so a fast Enter never races the debounced preview.
    const p = await call<QuickParse>("parse_quick", { text: title() });
    await call("capture_task", {
      title: p.title || title().trim(),
      kind: p.kind ?? kind(),
      next_step: step().trim(),
      due_time: due().trim() || p.due_time || "",
      description: desc().trim(),
      as_sela: asSela || sela || p.sela,
      to_inbox: !(asSela || sela || p.sela) && (inbox() || p.inbox),
    });
    await win.close();
  };

  const onKey = (e: KeyboardEvent) => {
    const inTextarea = (e.target as HTMLElement).tagName === "TEXTAREA";
    if (e.key === "Enter" && (!inTextarea || e.ctrlKey)) {
      e.preventDefault();
      void commit(e.shiftKey);
    }
  };

  return (
    <div ref={panel} class="panel dialog" style={{ width: "520px" }} onKeyDown={onKey}>
      <div class="dialog-head">
        <div class="row">
          <Show when={sela}>
            <Icon name="zap" color="var(--warn)" size={18} />
          </Show>
          <span class="title">{sela ? t("capture.sela_title") : t("capture.title")}</span>
        </div>
        <Show when={sela}>
          <span class="muted">{t("capture.sela_heading")}</span>
        </Show>
      </div>

      <input
        ref={titleInput}
        class={`input large ${invalid() ? "invalid" : ""}`}
        placeholder={t("capture.title_placeholder")}
        value={title()}
        onInput={(e) => {
          setTitle(e.currentTarget.value);
          setInvalid(false);
        }}
      />
      <QuickChips parsed={quick.parsed()} show={quick.found()} hint={!title()} />
      <div class="row">
        <KindPicker value={quick.parsed()?.kind ?? kind()} onChange={setKind} hints />
        <span class="spacer" />
        <Icon name="clock" color="var(--faint)" />
        <input class="input narrow" placeholder={t("capture.due_placeholder")} value={due()} onInput={(e) => setDue(e.currentTarget.value)} />
      </div>
      <Show when={(quick.parsed()?.kind ?? kind()) === "major"}>
        <input class="input" placeholder={t("capture.step_placeholder")} value={step()} onInput={(e) => setStep(e.currentTarget.value)} />
      </Show>
      <span class="field-label">{t("capture.desc_label")}</span>
      <textarea ref={(el) => autoGrow(el, 60, 140)} class="textarea" value={desc()} onInput={(e) => setDesc(e.currentTarget.value)} />
      <Show when={!sela}>
        <label class="check">
          <input type="checkbox" checked={inbox()} onChange={(e) => setInbox(e.currentTarget.checked)} />
          <span>{t("capture.inbox")}</span>
        </label>
      </Show>

      <Keys
        items={
          sela
            ? [["Enter", t("key.start")], ["Esc", t("key.cancel")]]
            : [["Enter", t("key.save")], ["Shift+Enter", t("key.interrupt")], ["Esc", t("key.cancel")]]
        }
      />
      <div class="dialog-foot">
        <span class="spacer" />
        <Btn variant="ghost" label={t("common.cancel")} onClick={() => void win.close()} />
        <Show when={!sela}>
          <Btn icon="zap" tone="warn" label={t("capture.sela_now")} onClick={() => void commit(true)} />
        </Show>
        <Btn variant="primary" icon={sela ? "zap" : undefined} label={sela ? t("capture.start_sela") : t("common.save")} onClick={() => void commit(sela)} />
      </div>
    </div>
  );
}
