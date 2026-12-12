"""Visual system for the Qt UI: palette, Qt stylesheet, and a small stroke-icon set.

One calm dark surface family, one accent (sky) for "focus", amber for interruptions,
rose for distractions/danger and green for completion. Everything else is neutral.
"""

from __future__ import annotations

import sys
from functools import lru_cache

from PySide6.QtCore import QByteArray, QRectF, Qt
from PySide6.QtGui import QColor, QFont, QGuiApplication, QIcon, QPainter, QPixmap
from PySide6.QtSvg import QSvgRenderer

# --- palette ---------------------------------------------------------------
BG = "#101318"          # window background
SURFACE = "#171B22"     # cards, HUD
SURFACE_2 = "#1E232C"   # inputs, hovered cards
BORDER = "#2A303B"
BORDER_STRONG = "#3A4250"
TEXT = "#E7EBF0"
TEXT_STRONG = "#F7F9FB"
MUTED = "#8B95A5"
FAINT = "#5E6878"
ACCENT = "#38BDF8"
ACCENT_HOVER = "#7DD3FC"
ACCENT_INK = "#06131C"
WARN = "#F5A524"
WARN_INK = "#1F1300"
DANGER = "#F25C78"
DONE = "#34D399"
DONE_INK = "#03170F"

if sys.platform == "win32":
    UI_FONT = "Segoe UI"
    MONO_FONT = "Cascadia Mono"
else:
    UI_FONT = "Inter"
    MONO_FONT = "JetBrains Mono"


def app_font() -> QFont:
    font = QFont(UI_FONT)
    font.setPointSizeF(9.5 if sys.platform == "win32" else 10.0)
    font.setStyleHint(QFont.SansSerif)
    return font


STYLESHEET = f"""
QWidget {{
    color: {TEXT};
    font-family: "{UI_FONT}";
}}
QMainWindow, QDialog, QWidget#Page {{
    background: {BG};
}}
QToolTip {{
    background: {SURFACE_2};
    color: {TEXT};
    border: 1px solid {BORDER_STRONG};
    padding: 5px 8px;
    border-radius: 6px;
}}

/* ---------- text roles ---------- */
QLabel[role="title"] {{ font-size: 13pt; font-weight: 600; color: {TEXT_STRONG}; }}
QLabel[role="heading"] {{ font-size: 11pt; font-weight: 600; color: {TEXT_STRONG}; }}
QLabel[role="task"] {{ font-size: 10.5pt; font-weight: 600; color: {TEXT_STRONG}; }}
QLabel[role="muted"] {{ color: {MUTED}; }}
QLabel[role="faint"] {{ color: {FAINT}; font-size: 8.5pt; }}
QLabel[role="step"] {{ color: {MUTED}; }}
QLabel[role="field"] {{ color: {MUTED}; font-size: 8.5pt; font-weight: 600; }}
QLabel[role="status"] {{ color: {DONE}; }}
QLabel[role="error"] {{ color: {DANGER}; }}
QLabel[role="day"] {{ color: {MUTED}; font-size: 8.5pt; font-weight: 600; padding-top: 6px; }}
QLabel[role="divider"] {{ color: {FAINT}; font-size: 8.5pt; padding: 8px 2px 2px 2px; }}

/* ---------- chips / badges ---------- */
QLabel[chip="support"], QLabel[chip="major"], QLabel[chip="due"], QLabel[chip="stack"], QLabel[chip="rank"] {{
    border-radius: 9px;
    padding: 1px 8px;
    font-size: 8.5pt;
    font-weight: 600;
}}
QLabel[chip="support"] {{ background: #12313A; color: #67E8F9; }}
QLabel[chip="major"] {{ background: #2B2250; color: #C4B5FD; }}
QLabel[chip="due"] {{ background: {SURFACE_2}; color: {TEXT}; }}
QLabel[chip="stack"] {{ background: #3A2A0A; color: {WARN}; }}
QLabel[chip="rank"] {{ background: {SURFACE_2}; color: {MUTED}; }}
QLabel[chip="rank"][active="true"] {{ background: {ACCENT}; color: {ACCENT_INK}; }}

/* ---------- buttons ---------- */
QPushButton, QToolButton {{
    background: {SURFACE_2};
    border: 1px solid {BORDER};
    border-radius: 7px;
    padding: 5px 11px;
    color: {TEXT};
}}
QPushButton:hover, QToolButton:hover {{ background: #262C37; border-color: {BORDER_STRONG}; }}
QPushButton:pressed, QToolButton:pressed {{ background: #2E3542; }}
QPushButton:disabled, QToolButton:disabled {{ color: {FAINT}; background: {SURFACE}; border-color: {SURFACE_2}; }}
QPushButton:focus, QToolButton:focus {{ border-color: {ACCENT}; }}
QPushButton[variant="primary"] {{ background: {ACCENT}; border-color: {ACCENT}; color: {ACCENT_INK}; font-weight: 600; }}
QPushButton[variant="primary"]:hover {{ background: {ACCENT_HOVER}; border-color: {ACCENT_HOVER}; }}
QPushButton[variant="done"] {{ background: {DONE}; border-color: {DONE}; color: {DONE_INK}; font-weight: 600; }}
QPushButton[variant="done"]:hover {{ background: #6EE7B7; border-color: #6EE7B7; }}
QPushButton[variant="warn"] {{ background: transparent; border-color: #6B4A12; color: {WARN}; }}
QPushButton[variant="warn"]:hover {{ background: #2A1F0A; border-color: {WARN}; }}
QPushButton[variant="ghost"], QToolButton[variant="ghost"] {{ background: transparent; border-color: transparent; color: {MUTED}; }}
QPushButton[variant="ghost"]:hover, QToolButton[variant="ghost"]:hover {{ background: {SURFACE_2}; color: {TEXT}; }}
QPushButton[variant="danger"] {{ background: transparent; border-color: transparent; color: {DANGER}; }}
QPushButton[variant="danger"]:hover {{ background: #2A1219; }}
QPushButton[variant="icon"], QToolButton[variant="icon"] {{
    background: transparent; border: 1px solid transparent; padding: 4px; border-radius: 7px; min-width: 18px;
}}
QPushButton[variant="icon"]:hover, QToolButton[variant="icon"]:hover {{ background: {SURFACE_2}; border-color: {BORDER}; }}
QPushButton[variant="link"] {{ background: transparent; border: none; padding: 2px 0; color: {MUTED}; text-align: left; }}
QPushButton[variant="link"]:hover {{ color: {ACCENT}; }}
QPushButton[variant="chip"] {{
    background: #13283A; border: 1px solid #1E3A52; border-radius: 7px; padding: 3px 8px; color: #BAE6FD; text-align: left;
}}
QPushButton[variant="chip"]:hover {{ border-color: {ACCENT}; }}
QToolButton::menu-indicator {{ image: none; width: 0; }}

/* ---------- inputs ---------- */
QLineEdit, QPlainTextEdit, QSpinBox, QComboBox {{
    background: {SURFACE_2};
    border: 1px solid {BORDER};
    border-radius: 7px;
    padding: 6px 9px;
    color: {TEXT};
    selection-background-color: {ACCENT};
    selection-color: {ACCENT_INK};
}}
QLineEdit:focus, QPlainTextEdit:focus, QSpinBox:focus, QComboBox:focus {{ border-color: {ACCENT}; }}
QLineEdit[size="large"] {{ font-size: 11.5pt; padding: 9px 11px; }}
QComboBox::drop-down {{ border: none; width: 22px; }}
QComboBox QAbstractItemView {{
    background: {SURFACE_2}; border: 1px solid {BORDER_STRONG}; selection-background-color: #26405A; outline: none;
}}
QSpinBox::up-button, QSpinBox::down-button {{ width: 0; border: none; }}
QCheckBox, QRadioButton {{ spacing: 8px; color: {TEXT}; }}
QCheckBox::indicator, QRadioButton::indicator {{
    width: 15px; height: 15px; border: 1px solid {BORDER_STRONG}; background: {SURFACE_2};
}}
QCheckBox::indicator {{ border-radius: 4px; }}
QRadioButton::indicator {{ border-radius: 8px; }}
QCheckBox::indicator:checked, QRadioButton::indicator:checked {{ background: {ACCENT}; border-color: {ACCENT}; }}
QCheckBox[done="true"] {{ color: {FAINT}; text-decoration: line-through; }}

/* ---------- segmented control (kind picker) ---------- */
QPushButton[segment="true"] {{ border-radius: 0; padding: 5px 12px; background: {SURFACE_2}; color: {MUTED}; }}
QPushButton[segment="true"][first="true"] {{ border-top-left-radius: 7px; border-bottom-left-radius: 7px; }}
QPushButton[segment="true"][last="true"] {{ border-top-right-radius: 7px; border-bottom-right-radius: 7px; }}
QPushButton[segment="true"]:checked {{ background: #1A3347; color: {TEXT_STRONG}; border-color: {ACCENT}; }}

/* ---------- containers ---------- */
QFrame[card="true"] {{
    background: {SURFACE};
    border: 1px solid {BORDER};
    border-radius: 10px;
}}
QFrame[card="true"]:hover {{ border-color: {BORDER_STRONG}; }}
QFrame[card="true"][state="active"] {{ border-color: {ACCENT}; background: #14202B; }}
QFrame[card="true"][state="waiting"] {{ background: {BG}; border-style: dashed; }}
QFrame[notes="true"] {{ background: {BG}; border: 1px solid {BORDER}; border-radius: 8px; }}
QFrame[sep="true"] {{ background: {BORDER}; max-height: 1px; min-height: 1px; border: none; }}
QScrollArea, QScrollArea > QWidget > QWidget {{ background: transparent; border: none; }}
QScrollBar:vertical {{ background: transparent; width: 10px; margin: 2px; }}
QScrollBar::handle:vertical {{ background: {BORDER_STRONG}; border-radius: 4px; min-height: 28px; }}
QScrollBar::handle:vertical:hover {{ background: {FAINT}; }}
QScrollBar::add-line, QScrollBar::sub-line, QScrollBar::add-page, QScrollBar::sub-page {{ height: 0; background: none; }}

QTabWidget::pane {{ border: none; border-top: 1px solid {BORDER}; top: -1px; }}
QTabBar::tab {{
    background: transparent; color: {MUTED}; padding: 8px 14px; border: none;
    border-bottom: 2px solid transparent; font-weight: 600;
}}
QTabBar::tab:hover {{ color: {TEXT}; }}
QTabBar::tab:selected {{ color: {TEXT_STRONG}; border-bottom-color: {ACCENT}; }}

QMenu {{
    background: {SURFACE_2}; border: 1px solid {BORDER_STRONG}; border-radius: 8px; padding: 5px;
}}
QMenu::item {{ padding: 6px 22px 6px 10px; border-radius: 5px; }}
QMenu::item:selected {{ background: #26405A; }}
QMenu::item:disabled {{ color: {FAINT}; }}
QMenu::separator {{ height: 1px; background: {BORDER}; margin: 4px 6px; }}
QMenu::icon {{ padding-left: 6px; }}

QProgressBar {{ background: {SURFACE_2}; border: none; border-radius: 1px; max-height: 3px; }}
QProgressBar::chunk {{ background: {ACCENT}; border-radius: 1px; }}
QProgressBar[tone="paused"]::chunk {{ background: {FAINT}; }}
QProgressBar[tone="chat"]::chunk {{ background: {WARN}; }}
QProgressBar[tone="fun"]::chunk {{ background: {DANGER}; }}
"""

# --- icons -----------------------------------------------------------------
# 24x24 stroke icons in the style of Lucide (ISC licence), stroke colour injected at render time.
_ICON_PATHS: dict[str, str] = {
    "play": '<polygon points="6 3 20 12 6 21 6 3"/>',
    "pause": '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    "check": '<path d="M20 6 9 17l-5-5"/>',
    "zap": '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    "undo": '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
    "link": '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    "list-checks": '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
    "list": '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
    "plus": '<path d="M5 12h14"/><path d="M12 5v14"/>',
    "smile": '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01"/><path d="M15 9h.01"/>',
    "x": '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    "arrow-up": '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    "arrow-down": '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    "to-top": '<path d="M5 3h14"/><path d="m18 13-6-6-6 6"/><path d="M12 7v14"/>',
    "inbox": '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    "pencil": '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
    "trash": '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    "clock": '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    "copy": '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    "download": '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><path d="M12 15V3"/>',
    "notes": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
    "loader": '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
    "alert": '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    "more": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    "sort": '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 4h10"/><path d="M11 8h7"/><path d="M11 12h4"/>',
    "anchor": '<path d="M12 22V8"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/><circle cx="12" cy="5" r="3"/>',
    "search": '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    "external": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    "eye-off": '<path d="M10.73 5.08A10.74 10.74 0 0 1 21.94 12a10.75 10.75 0 0 1-1.44 2.49"/><path d="M14.08 14.16a3 3 0 0 1-4.24-4.24"/><path d="M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14"/><path d="m2 2 20 20"/>',
    "move": '<path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/>',
}


def _svg(name: str, color: str, stroke: float) -> bytes:
    body = _ICON_PATHS.get(name, "")
    fill = color if name in ("play",) else "none"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" '
        f'fill="{fill}" stroke="{color}" stroke-width="{stroke}" stroke-linecap="round" '
        f'stroke-linejoin="round">{body}</svg>'
    ).encode("utf-8")


@lru_cache(maxsize=256)
def icon(name: str, color: str = TEXT, size: int = 16, stroke: float = 2.0) -> QIcon:
    ratio = 2.0
    app = QGuiApplication.instance()
    if app is not None:
        ratio = max(ratio, app.devicePixelRatio())
    px = int(size * ratio)
    pixmap = QPixmap(px, px)
    pixmap.fill(Qt.transparent)
    renderer = QSvgRenderer(QByteArray(_svg(name, color, stroke)))
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.Antialiasing)
    renderer.render(painter, QRectF(0, 0, px, px))
    painter.end()
    pixmap.setDevicePixelRatio(ratio)
    return QIcon(pixmap)


def stylesheet() -> str:
    """STYLESHEET plus indicator images (QSS needs real files for `image:`)."""
    import tempfile
    from pathlib import Path

    folder = Path(tempfile.gettempdir()) / "focus-anchor-assets"
    folder.mkdir(parents=True, exist_ok=True)
    check = folder / "check.png"
    if not check.exists():
        icon("check", ACCENT_INK, 14, 3.0).pixmap(28, 28).save(str(check))
    url = check.as_posix()
    return STYLESHEET + f"""
QCheckBox::indicator:checked {{ image: url("{url}"); }}
"""


def app_icon() -> QIcon:
    """Rounded accent tile with an anchor glyph, used for windows and the tray."""
    result = QIcon()
    for size in (16, 24, 32, 48, 64, 128, 256):
        pixmap = QPixmap(size, size)
        pixmap.fill(Qt.transparent)
        painter = QPainter(pixmap)
        painter.setRenderHint(QPainter.Antialiasing)
        painter.setPen(Qt.NoPen)
        painter.setBrush(QColor(ACCENT))
        radius = size * 0.24
        painter.drawRoundedRect(QRectF(0, 0, size, size), radius, radius)
        pad = size * 0.18
        renderer = QSvgRenderer(QByteArray(_svg("anchor", ACCENT_INK, 2.4)))
        renderer.render(painter, QRectF(pad, pad, size - 2 * pad, size - 2 * pad))
        painter.end()
        result.addPixmap(pixmap)
    return result
