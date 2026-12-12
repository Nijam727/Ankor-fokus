"""Popups: quick capture / interrupt, detour overlay, timebox, notes, edit, subtasks, threads."""

from __future__ import annotations

import time
from typing import TYPE_CHECKING, Callable, Optional

from PySide6.QtCore import QEvent, QObject, QRectF, Qt
from PySide6.QtGui import QColor, QGuiApplication, QPainter, QPainterPath, QPen
from PySide6.QtWidgets import (
    QCheckBox,
    QFrame,
    QHBoxLayout,
    QLineEdit,
    QPlainTextEdit,
    QScrollArea,
    QVBoxLayout,
    QWidget,
)

from ..db import Task, extract_thread_id
from ..i18n import tr
from . import theme
from .widgets import (
    BaseDialog,
    ElidedLabel,
    KindPicker,
    button,
    clear_layout,
    icon_button,
    label,
    set_prop,
)

if TYPE_CHECKING:
    from .app import FocusAnchorApp


def _text_area(initial: str = "", placeholder: str = "", min_height: int = 64) -> QPlainTextEdit:
    edit = QPlainTextEdit()
    edit.setPlainText(initial)
    edit.setPlaceholderText(placeholder)
    edit.setTabChangesFocus(True)
    edit.setMinimumHeight(min_height)
    edit.setMaximumHeight(max(min_height, 140))
    return edit


def _line(initial: str = "", placeholder: str = "", large: bool = False) -> QLineEdit:
    edit = QLineEdit(initial)
    edit.setPlaceholderText(placeholder)
    edit.setClearButtonEnabled(False)
    if large:
        edit.setProperty("size", "large")
    return edit


def _scroll(widget: QWidget, min_height: int = 120) -> QScrollArea:
    area = QScrollArea()
    area.setWidgetResizable(True)
    area.setFrameShape(QFrame.NoFrame)
    area.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
    area.setWidget(widget)
    area.setMinimumHeight(min_height)
    return area


def _center_on_screen(widget: QWidget) -> None:
    screen = QGuiApplication.screenAt(widget.cursor().pos()) or QGuiApplication.primaryScreen()
    if screen is None:
        return
    geo = screen.availableGeometry()
    widget.adjustSize()
    widget.move(geo.center().x() - widget.width() // 2, geo.y() + int(geo.height() * 0.22))


# =============================================================================
# Shared task fragments (also used by the queue window)
# =============================================================================


def subtasks_widget(app: "FocusAnchorApp", task_id: int, on_change: Callable[[], None]) -> Optional[QWidget]:
    subs = app.store.list_subtasks(task_id)
    if not subs:
        return None
    box = QWidget()
    lay = QVBoxLayout(box)
    lay.setContentsMargins(0, 0, 0, 0)
    lay.setSpacing(1)
    for st in subs:
        row = QHBoxLayout()
        row.setSpacing(4)
        chk = QCheckBox(st.title)
        chk.setChecked(st.is_done)
        chk.setProperty("done", st.is_done)
        chk.setCursor(Qt.PointingHandCursor)

        def on_toggle(_state: int, sid: int = st.id) -> None:
            app.store.toggle_subtask(sid)
            on_change()

        chk.stateChanged.connect(on_toggle)
        row.addWidget(chk, 1)

        def on_delete(sid: int = st.id) -> None:
            app.store.delete_subtask(sid)
            on_change()

        rm = icon_button("x", tr("subtasks.remove"), on_delete)
        row.addWidget(rm)
        lay.addLayout(row)
    return box


def thread_chips_widget(
    app: "FocusAnchorApp", task_id: int, on_change: Callable[[], None], allow_unlink: bool = True
) -> Optional[QWidget]:
    links = app.store.list_task_threads(task_id)
    if not links:
        return None
    box = QWidget()
    lay = QVBoxLayout(box)
    lay.setContentsMargins(0, 0, 0, 0)
    lay.setSpacing(3)
    for lk in links:
        row = QHBoxLayout()
        row.setSpacing(2)
        chip_btn = button(lk.thread_title[:60], "link", "chip", tr("threads.open_tip", id=lk.thread_id))
        chip_btn.clicked.connect(lambda *_, tid=lk.thread_id: app.focus_bb_window(tid))
        row.addWidget(chip_btn)
        if allow_unlink:

            def on_unlink(tid: str = lk.thread_id) -> None:
                app.store.unlink_thread(task_id, tid)
                on_change()

            row.addWidget(icon_button("x", tr("threads.unlink_tip"), on_unlink))
        row.addStretch(1)
        lay.addLayout(row)
    return box


# =============================================================================
# Quick step edit
# =============================================================================


def open_step_edit(app: "FocusAnchorApp", task: Task, parent: Optional[QWidget]) -> None:
    dlg = BaseDialog(parent, tr("step.title"), tr("step.label", title=task.title), 460, on_top=True)
    entry = _line(task.next_step, tr("step.placeholder"), large=True)
    dlg.body.addWidget(entry)
    cancel = button(tr("common.cancel"), variant="ghost", on_click=dlg.reject)
    save = button(tr("common.save"), variant="primary", on_click=dlg.accept)
    dlg.enter_accepts = True
    dlg.add_footer_buttons(cancel, save)
    entry.setFocus()
    if dlg.exec():
        app.store.update_task(task.id, next_step=entry.text().strip())
        app.refresh_all()


# =============================================================================
# Quick capture / Sela
# =============================================================================


class CaptureDialog(BaseDialog):
    def __init__(self, app: "FocusAnchorApp", sela_mode: bool) -> None:
        super().__init__(
            None,
            tr("capture.sela_title") if sela_mode else tr("capture.title"),
            tr("capture.sela_heading") if sela_mode else "",
            520,
            on_top=True,
        )
        self.app = app
        self.sela_mode = sela_mode
        self.setAttribute(Qt.WA_DeleteOnClose)
        if sela_mode:
            self.heading.setStyleSheet(f"color: {theme.WARN};")

        self.title_edit = _line("", tr("capture.title_placeholder"), large=True)
        self.body.addWidget(self.title_edit)

        meta = QHBoxLayout()
        meta.setSpacing(8)
        self.kind = KindPicker("support", with_hints=True)
        meta.addWidget(self.kind)
        meta.addStretch(1)
        clock = label("")
        clock.setPixmap(theme.icon("clock", theme.MUTED, 14).pixmap(14, 14))
        meta.addWidget(clock)
        self.due_edit = _line("", tr("capture.due_placeholder"))
        self.due_edit.setFixedWidth(120)
        meta.addWidget(self.due_edit)
        self.body.addLayout(meta)

        self.step_edit = _line("", tr("capture.step_placeholder"))
        self.step_edit.hide()
        self.body.addWidget(self.step_edit)
        self.kind.changed.connect(lambda k: self.step_edit.setVisible(k == "major"))

        self.field(tr("capture.desc_label"))
        self.desc_edit = _text_area("", "", 60)
        self.desc_edit.installEventFilter(self)
        self.body.addWidget(self.desc_edit)

        self.inbox_chk = QCheckBox(tr("capture.inbox"))
        if not sela_mode:
            self.body.addWidget(self.inbox_chk)

        self.add_footer_hint(tr("capture.sela_hint") if sela_mode else tr("capture.hint"))
        cancel = button(tr("common.cancel"), variant="ghost", on_click=self.reject)
        buttons = [cancel]
        if not sela_mode:
            buttons.append(button(tr("capture.sela_now"), "zap", "warn", on_click=lambda: self.commit(True)))
        buttons.append(
            button(
                tr("capture.start_sela") if sela_mode else tr("common.save"),
                "zap" if sela_mode else None,
                "primary",
                on_click=lambda: self.commit(sela_mode),
            )
        )
        for b in buttons:
            b.setAutoDefault(False)
        self.add_footer_buttons(*buttons)

    def show_centered(self) -> None:
        _center_on_screen(self)
        self.show()
        self.raise_()
        self.activateWindow()
        self.title_edit.setFocus()

    def eventFilter(self, obj: QObject, event: QEvent) -> bool:  # noqa: N802
        if obj is self.desc_edit and event.type() == QEvent.KeyPress:
            if event.key() in (Qt.Key_Return, Qt.Key_Enter) and event.modifiers() & Qt.ControlModifier:
                self.commit(bool(event.modifiers() & Qt.ShiftModifier) or self.sela_mode)
                return True
        return super().eventFilter(obj, event)

    def keyPressEvent(self, event) -> None:  # noqa: N802
        if event.key() in (Qt.Key_Return, Qt.Key_Enter):
            self.commit(bool(event.modifiers() & Qt.ShiftModifier) or self.sela_mode)
            return
        super().keyPressEvent(event)

    def commit(self, as_sela: bool) -> None:
        text = self.title_edit.text().strip()
        if not text:
            self.title_edit.setFocus()
            set_prop(self.title_edit, "invalid", True)
            self.title_edit.setStyleSheet(f"border-color: {theme.DANGER};")
            return
        self.app.capture_task(
            title=text,
            kind=self.kind.kind(),
            next_step=self.step_edit.text().strip(),
            due_time=self.due_edit.text().strip(),
            description=self.desc_edit.toPlainText().strip(),
            as_sela=as_sela or self.sela_mode,
            to_inbox=self.inbox_chk.isChecked(),
        )
        self.accept()


# =============================================================================
# Detour overlay (soft interrupt)
# =============================================================================


class DetourOverlay(QWidget):
    def __init__(self, app: "FocusAnchorApp", category: str, matched_keyword: str, elapsed: int) -> None:
        super().__init__(None, Qt.Tool | Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint)
        self.app = app
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.setAttribute(Qt.WA_DeleteOnClose)
        self.setWindowTitle("Focus Anchor")
        self.setFixedWidth(500)
        self._accent = QColor(theme.DANGER if category == "entertainment" else theme.WARN)

        active = app.store.get_active_task()
        if matched_keyword:
            app_name = matched_keyword.upper()
        else:
            app_name = tr("hud.detour_chat") if category == "chat" else tr("hud.detour_fun")
        if category == "chat":
            heading = tr("overlay.chat_title", mins=max(1, round(elapsed / 60)), app=app_name)
            sub = tr("overlay.chat_sub")
        else:
            heading = tr("overlay.fun_title", app=app_name)
            sub = tr("overlay.fun_sub")

        lay = QVBoxLayout(self)
        lay.setContentsMargins(26, 24, 26, 22)
        lay.setSpacing(10)
        h = label(heading, "title", wrap=True)
        h.setStyleSheet(f"color: {self._accent.name()};")
        lay.addWidget(h)
        lay.addWidget(label(sub, "muted", wrap=True))

        box = QFrame()
        box.setProperty("notes", True)
        box_lay = QVBoxLayout(box)
        box_lay.setContentsMargins(14, 10, 14, 10)
        box_lay.setSpacing(3)
        box_lay.addWidget(
            label(tr("overlay.task", title=active.title) if active else tr("overlay.no_task"), "task", wrap=True)
        )
        if active and active.next_step:
            box_lay.addWidget(label(f"→ {active.next_step}", "step", wrap=True))
        lay.addSpacing(4)
        lay.addWidget(box)
        lay.addSpacing(6)

        row = QHBoxLayout()
        row.setSpacing(8)
        back = button(tr("overlay.back"), "undo", "primary", on_click=self._back)
        snooze = button(tr("overlay.snooze"), "clock", on_click=self._snooze)
        capture = button(tr("overlay.capture"), "plus", "warn", on_click=self._capture)
        row.addWidget(back, 1)
        row.addWidget(snooze)
        row.addWidget(capture)
        lay.addLayout(row)
        back.setFocus()

    def show_centered(self) -> None:
        _center_on_screen(self)
        self.show()
        self.raise_()
        self.activateWindow()

    def paintEvent(self, _event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        rect = QRectF(self.rect()).adjusted(1, 1, -1, -1)
        path = QPainterPath()
        path.addRoundedRect(rect, 14, 14)
        painter.fillPath(path, QColor(theme.SURFACE))
        painter.setPen(QPen(self._accent, 2))
        painter.drawPath(path)

    def keyPressEvent(self, event) -> None:  # noqa: N802
        if event.key() == Qt.Key_Escape:
            self._snooze()
            return
        super().keyPressEvent(event)

    def _back(self) -> None:
        self.app.return_to_work_window()

    def _snooze(self) -> None:
        self.app.guard.snooze(time.monotonic(), 120)
        self.close()
        self.app.flash_banner(tr("banner.snoozed"), 3.0)

    def _capture(self) -> None:
        self.app.guard.snooze(time.monotonic(), 120)
        self.close()
        self.app.open_capture_dialog(False)


# =============================================================================
# Timebox finished
# =============================================================================


class TimeboxDialog(BaseDialog):
    def __init__(self, app: "FocusAnchorApp", task: Task) -> None:
        super().__init__(None, tr("timebox.title"), tr("timebox.heading", title=task.title), 500, on_top=True)
        self.app = app
        self.task = task
        self.setAttribute(Qt.WA_DeleteOnClose)
        self.entry = _line(task.next_step, tr("timebox.placeholder"), large=True)
        self.body.addWidget(self.entry)
        rotate = button(tr("timebox.rotate"), "arrow-down", on_click=self._rotate)
        extend = button(tr("timebox.extend"), "play", "primary", on_click=self._extend)
        done = button(tr("timebox.done"), "check", "done", on_click=self._done)
        for b in (rotate, extend, done):
            b.setAutoDefault(False)
        self.add_footer_buttons(rotate, extend, done)

    def show_centered(self) -> None:
        _center_on_screen(self)
        self.show()
        self.raise_()
        self.activateWindow()
        self.entry.setFocus()

    def keyPressEvent(self, event) -> None:  # noqa: N802
        if event.key() in (Qt.Key_Return, Qt.Key_Enter):
            self._extend()
            return
        super().keyPressEvent(event)

    def _done(self) -> None:
        self.accept()
        self.app.complete_active_task()

    def _extend(self) -> None:
        self.accept()
        self.app.extend_timebox(self.task.id, self.entry.text().strip())

    def _rotate(self) -> None:
        self.accept()
        self.app.rotate_task(self.entry.text().strip())


# =============================================================================
# Done notes / edit / subtasks / threads (modal)
# =============================================================================


def open_done_notes(app: "FocusAnchorApp", task: Task, just_completed: bool, parent: Optional[QWidget]) -> None:
    fresh = app.store.get_task(task.id) or task
    heading = tr("notes.heading_done", title=fresh.title) if just_completed else tr("notes.heading", title=fresh.title)
    dlg = BaseDialog(parent, tr("notes.title"), heading, 540, on_top=True)
    dlg.body.addWidget(label(tr("notes.sub"), "muted", wrap=True))

    fields: list[QPlainTextEdit] = []
    for key, hint, initial in (
        ("notes.problem", "notes.problem_hint", fresh.done_problem),
        ("notes.solution", "notes.solution_hint", fresh.done_solution),
        ("notes.action", "notes.action_hint", fresh.done_action),
    ):
        dlg.field(tr(key))
        edit = _text_area(initial, tr(hint), 58)
        dlg.body.addWidget(edit)
        fields.append(edit)

    cancel = button(tr("common.skip") if just_completed else tr("common.cancel"), variant="ghost", on_click=dlg.reject)
    save = button(tr("notes.save"), "check", "primary", on_click=dlg.accept)
    dlg.add_footer_buttons(cancel, save)
    fields[0].setFocus()
    if dlg.exec():
        app.store.update_done_notes(
            fresh.id,
            problem=fields[0].toPlainText().strip(),
            solution=fields[1].toPlainText().strip(),
            action=fields[2].toPlainText().strip(),
        )
        app.refresh_all()
        app.flash_banner(tr("banner.notes_saved"), 3.0)


def open_edit_task(app: "FocusAnchorApp", task: Task, parent: Optional[QWidget]) -> None:
    dlg = BaseDialog(parent, tr("edit.title"), "", 520)
    dlg.field(tr("edit.title_label"))
    title_edit = _line(task.title, "", large=True)
    dlg.body.addWidget(title_edit)

    meta = QHBoxLayout()
    meta.setSpacing(10)
    kind = KindPicker(task.kind)
    meta.addWidget(kind)
    meta.addStretch(1)
    meta.addWidget(label(tr("edit.due_label"), "field"))
    due = _line(task.due_time, tr("capture.due_placeholder"))
    due.setFixedWidth(120)
    meta.addWidget(due)
    dlg.body.addLayout(meta)

    dlg.field(tr("edit.step_label"))
    step = _line(task.next_step, tr("edit.step_placeholder"))
    dlg.body.addWidget(step)

    dlg.field(tr("edit.desc_label"))
    desc = _text_area(task.description, "", 96)
    dlg.body.addWidget(desc)

    cancel = button(tr("common.cancel"), variant="ghost", on_click=dlg.reject)
    save = button(tr("common.save"), variant="primary", on_click=dlg.accept)
    dlg.enter_accepts = True
    dlg.add_footer_buttons(cancel, save)
    if dlg.exec():
        app.store.update_task(
            task.id,
            title=title_edit.text().strip() or task.title,
            description=desc.toPlainText(),
            kind=kind.kind(),
            due_time=due.text().strip(),
            next_step=step.text().strip(),
        )
        app.refresh_all()


def open_subtasks(app: "FocusAnchorApp", task: Task, parent: Optional[QWidget]) -> None:
    dlg = BaseDialog(parent, tr("subtasks.title", title=task.title[:36]), tr("subtasks.heading", title=task.title), 480)
    row = QHBoxLayout()
    entry = _line("", tr("subtasks.placeholder"))
    row.addWidget(entry, 1)
    add_btn = button(tr("common.add"), "plus", "primary")
    add_btn.setAutoDefault(False)
    row.addWidget(add_btn)
    dlg.body.addLayout(row)

    holder = QWidget()
    holder_lay = QVBoxLayout(holder)
    holder_lay.setContentsMargins(0, 4, 0, 0)
    holder_lay.setSpacing(0)
    dlg.body.addWidget(_scroll(holder, 160), 1)

    def rebuild() -> None:
        clear_layout(holder_lay)
        widget = subtasks_widget(app, task.id, on_change)
        holder_lay.addWidget(widget if widget is not None else label(tr("subtasks.empty"), "muted"))
        holder_lay.addStretch(1)

    def on_change() -> None:
        rebuild()
        app.refresh_all()

    def on_add() -> None:
        txt = entry.text().strip()
        if not txt:
            return
        app.store.add_subtask(task.id, txt)
        entry.clear()
        on_change()
        entry.setFocus()

    entry.returnPressed.connect(on_add)
    add_btn.clicked.connect(lambda *_: on_add())
    close = button(tr("common.done"), variant="primary", on_click=dlg.accept)
    close.setAutoDefault(False)
    dlg.add_footer_buttons(close)
    rebuild()
    entry.setFocus()
    dlg.resize(dlg.width(), 380)
    dlg.exec()


def open_link_threads(app: "FocusAnchorApp", task: Task, parent: Optional[QWidget]) -> None:
    dlg = BaseDialog(parent, tr("threads.title", title=task.title[:36]), tr("threads.heading", title=task.title), 540)

    paste_row = QHBoxLayout()
    ref = _line("", tr("threads.paste_placeholder"))
    paste_row.addWidget(ref, 1)
    paste_btn = button(tr("threads.paste"), "link", "primary")
    paste_btn.setAutoDefault(False)
    paste_row.addWidget(paste_btn)
    dlg.body.addLayout(paste_row)
    status = label("", "status", wrap=True)
    status.hide()
    dlg.body.addWidget(status)

    dlg.body.addWidget(label(tr("threads.or_pick"), "muted"))
    search = _line("", tr("threads.search"))
    search.addAction(theme.icon("search", theme.MUTED), QLineEdit.LeadingPosition)
    dlg.body.addWidget(search)

    holder = QWidget()
    holder_lay = QVBoxLayout(holder)
    holder_lay.setContentsMargins(0, 0, 0, 0)
    holder_lay.setSpacing(4)
    dlg.body.addWidget(_scroll(holder, 220), 1)

    def show_status(text: str, ok: bool = True) -> None:
        status.setText(text)
        set_prop(status, "role", "status" if ok else "error")
        status.show()

    def populate() -> None:
        clear_layout(holder_lay)
        linked_ids = {lk.thread_id for lk in app.store.list_task_threads(task.id)}
        query = search.text().strip().lower()
        seen: set[str] = set()
        candidates = []
        snap = app.bb_snapshot
        for t in (*snap.active, *snap.recent_threads):
            if t.id in seen:
                continue
            seen.add(t.id)
            if not query or query in t.title.lower() or query in t.id.lower():
                candidates.append(t)
        if not candidates:
            msg = tr("threads.no_match", q=search.text().strip()) if query else tr("threads.unavailable")
            holder_lay.addWidget(label(msg, "muted", wrap=True))
        for th in candidates[:80]:
            frame = QFrame()
            frame.setProperty("card", True)
            row = QHBoxLayout(frame)
            row.setContentsMargins(10, 6, 8, 6)
            row.setSpacing(8)
            icon_name, color = {
                "active": ("loader", theme.ACCENT),
                "error": ("alert", theme.DANGER),
            }.get(th.status, ("check", theme.DONE))
            glyph = label("")
            glyph.setPixmap(theme.icon(icon_name, color, 14).pixmap(14, 14))
            row.addWidget(glyph)
            title = ElidedLabel(th.title)
            title.setToolTip(f"{th.title}\n{th.id}")
            row.addWidget(title, 1)
            if th.id in linked_ids:
                b = button(tr("threads.is_linked"), "check", "ghost")
                b.clicked.connect(lambda *_, tid=th.id: (app.store.unlink_thread(task.id, tid), after_change()))
            else:
                b = button(tr("threads.pick"), "plus", "primary")
                b.clicked.connect(
                    lambda *_, tid=th.id, ttl=th.title: (
                        app.store.link_thread(task.id, tid, ttl),
                        show_status(tr("threads.linked", title=ttl[:40])),
                        after_change(),
                    )
                )
            b.setAutoDefault(False)
            row.addWidget(b)
            holder_lay.addWidget(frame)
        holder_lay.addStretch(1)

    def after_change() -> None:
        app.refresh_all()
        populate()

    def on_paste() -> None:
        tid = extract_thread_id(ref.text().strip())
        if not tid:
            show_status(tr("threads.bad_format"), ok=False)
            return
        known = {t.id: t.title for t in app.bb_snapshot.recent_threads}
        known.update({t.id: t.title for t in app.bb_snapshot.active})
        title = known.get(tid, tid)
        app.store.link_thread(task.id, tid, title)
        ref.clear()
        if title == tid:
            show_status(tr("threads.linked_fetching", id=tid))
            app.resolve_titles([tid])
        else:
            show_status(tr("threads.linked", title=title[:40]))
        after_change()

    ref.returnPressed.connect(on_paste)
    paste_btn.clicked.connect(lambda *_: on_paste())
    search.textChanged.connect(lambda *_: populate())
    close = button(tr("common.done"), variant="primary", on_click=dlg.accept)
    close.setAutoDefault(False)
    dlg.add_footer_buttons(close)
    populate()
    ref.setFocus()
    dlg.resize(dlg.width(), 500)
    dlg.exec()
