"""Building blocks shared by the pages."""

import re
from collections.abc import Callable
from html import escape
from pathlib import Path

import streamlit as st

from .api import Api, ApiError
from .words import (
    TONE_BADGE,
    bi,
    emotion_name,
    is_arabic,
    note_text,
    progress,
    server_text,
    tone_of,
)

HERE = Path(__file__).parent
BRAND = (
    '<div class="brand"><span class="brand-mark"></span>'
    "<div>SELAH<small>INTELLIGENCE PLATFORM</small></div></div>"
)


def add_style() -> None:
    css = (HERE / "style.css").read_text("utf-8")
    if is_arabic():
        css += (HERE / "rtl.css").read_text("utf-8")
    st.html(f"<style>{css}</style>")


def api() -> Api:
    return st.session_state.api


def go(page: str, call: str | None = None, tab: str | None = None) -> None:
    st.session_state.page = page
    st.session_state.call = call
    st.session_state.call_tab = tab


def notify(message: str, icon: str | None = None) -> None:
    """Shown after the page has been drawn again."""
    st.session_state.setdefault("toasts", []).append((message, icon))


def attempt(work: Callable[[], object], done: str | None = None) -> bool:
    """Runs a change on the server and tells the person when it fails."""
    try:
        work()
    except ApiError as err:
        notify(server_text(str(err)), "⚠️")
        return False
    if done:
        notify(done, "✅")
    return True


def page_head(title: str, subtitle: str = "") -> None:
    st.html(
        f'<h1 class="page-title">{escape(title)}</h1>'
        f'<p class="page-subtitle">{escape(subtitle)}</p>'
    )


def badge(text: str, color: str) -> str:
    return f'<span class="badge {color}">{escape(text)}</span>'


def emotion_badge(emotion: str) -> str:
    return badge(emotion_name(emotion), TONE_BADGE[tone_of(emotion)])


def state_badge(recording: dict) -> str:
    return badge(*progress(recording))


def note(text: str) -> None:
    st.html(f'<div class="note"><span>ⓘ</span><span>{escape(text)}</span></div>')


def recording_note(recording: dict) -> None:
    if text := note_text(recording):
        note(text)


def sample_note(always: bool = False) -> None:
    """Marks pages with invented examples, so nobody takes them for results."""
    if always:
        note(
            bi(
                "Sample data. This page is not connected to your calls.",
                "بيانات تجريبية. هذه الصفحة غير مرتبطة بمكالماتك.",
            )
        )
    else:
        note(
            bi(
                "Sample data. Your own results replace it once the first call is analysed.",
                "بيانات تجريبية. ستحل نتائجك محلها بعد تحليل أول مكالمة.",
            )
        )


def card(title: str, body: str) -> str:
    return f'<section class="card"><div class="card-head">{escape(title)}</div>{body}</section>'


def card_box(key: str, title: str | None = None):
    """A card that can hold buttons and fields."""
    box = st.container(key=f"card-{key}")
    if title:
        box.html(f'<div class="card-head">{escape(title)}</div>')
    return box


def kpis(items: list[tuple[str, object, str, str]]) -> None:
    """Each item: label, value, note, class of the note."""
    st.html(
        '<div class="grid g4">'
        + "".join(
            f'<div class="card kpi"><div class="kpi-label">{escape(label)}</div>'
            f'<div class="kpi-value">{escape(str(value))}</div>'
            f'<div class="kpi-note {style}">{escape(text)}</div></div>'
            for label, value, text, style in items
        )
        + "</div>"
    )


def bars(rows: list[tuple[str, int, str]]) -> str:
    most = max([value for _, value, _ in rows] + [1])
    return (
        '<div class="card-body">'
        + "".join(
            f'<div class="bar-row"><span>{escape(label)}</span><div class="track">'
            f'<i style="width:{value / most:.0%};background:{color}"></i></div><b>{value}</b></div>'
            for label, value, color in rows
        )
        + "</div>"
    )


def table(headers: list[str], rows: list[list[str]]) -> str:
    """`rows` hold ready HTML; escape anything that came from a person."""
    head = "".join(f"<th>{escape(text)}</th>" for text in headers)
    body = "".join(
        f"<tr>{''.join(f'<td>{cell}</td>' for cell in row)}</tr>" for row in rows
    )
    return (
        f'<div class="table-wrap"><table class="data"><thead><tr>{head}</tr></thead>'
        f"<tbody>{body}</tbody></table></div>"
    )


def header_row(widths: list[float], titles: list[str]) -> None:
    for column, title in zip(st.columns(widths), titles, strict=True):
        column.html(f'<span class="th">{escape(title)}</span>')


def cell(column, text: str) -> None:
    column.html(f'<span class="td">{escape(text)}</span>')


def satisfaction(value: int | None) -> str:
    if value is None:
        return "–"
    color = "#217a50" if value >= 60 else "#c13b49" if value < 40 else "#93600f"
    return f'<b style="color:{color}">{value}</b>'


def _signature(recordings: list[dict]) -> list[tuple]:
    return [
        (r["id"], r["status"], r["stage"], r["chunksDone"], r["chunksTotal"])
        for r in recordings
    ]


@st.fragment(run_every=3)
def _watch(before: list[tuple]) -> None:
    try:
        now = _signature(api().get("/recordings"))
    except ApiError:
        return
    if now != before:
        st.rerun(scope="app")


def watch(recordings: list[dict]) -> None:
    """Draws the page again when a running analysis has moved on."""
    if any(r["status"] == "Processing" for r in recordings):
        _watch(_signature(recordings))


def facts(items: list[tuple[str, str]]) -> str:
    return (
        '<div class="facts card-body">'
        + "".join(
            f"<div><small>{escape(label)}</small><strong>{escape(value)}</strong></div>"
            for label, value in items
        )
        + "</div>"
    )


def upload_box(added: str) -> None:
    """Sends chosen files to the server at once, as soon as they are chosen."""
    # A new key empties the field after each upload.
    turn = st.session_state.setdefault("upload_turn", 0)
    with st.container(key="upload"):
        files = st.file_uploader(
            bi(
                "Drag & drop audio files here, or click to browse",
                "اسحب الملفات الصوتية وأفلتها هنا، أو انقر لاستعراض الملفات",
            ),
            type=["wav", "mp3", "m4a"],
            accept_multiple_files=True,
            key=f"uploader-{turn}",
        )
    if not files:
        return
    with st.spinner(bi("Uploading...", "جار الرفع...")):
        for file in files:
            attempt(lambda file=file: api().upload(file.name, file), added)
    st.session_state.upload_turn += 1
    st.rerun()


def row(key: str, widths: list[float]):
    return st.container(key=f"row-{key}").columns(widths, vertical_alignment="center")


def call_link(column, call_id: str, file_name: str, tab: str | None = None) -> None:
    with column.container(key=f"open-{call_id}"):
        # Markdown signs in a file name are shown as they are.
        label = re.sub(r"([\\`*_{}\[\]()#+\-.!:$~|<>])", r"\\\1", file_name)
        st.button(
            label,
            type="tertiary",
            key=f"link-{call_id}",
            on_click=go,
            args=("calls", call_id, tab),
        )
