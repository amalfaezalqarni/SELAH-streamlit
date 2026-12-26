"""Sign-in, uploads, the employee's page and settings."""

from html import escape

import streamlit as st

from .. import ui
from ..api import ApiError
from ..words import (
    bi,
    can_start,
    clock,
    date_text,
    is_arabic,
    note_text,
    server_text,
)


def switch_language() -> None:
    st.session_state.lang = "en" if is_arabic() else "ar"


def language_button(place) -> None:
    place.button(
        "English" if is_arabic() else "العربية",
        key="language",
        on_click=switch_language,
    )


def _sign_in(path: str, body: dict) -> None:
    if not all(body.values()):
        st.error(
            server_text("Enter a name, username and password.")
            if "displayName" in body
            else bi(
                "Enter your username and password.", "أدخل اسم المستخدم وكلمة المرور."
            )
        )
        return
    try:
        ui.api().sign_in(path, body)
    except ApiError as err:
        st.error(server_text(str(err)))
        return
    st.rerun()


def login() -> None:
    first = ui.api().get("/auth/setup")["needed"]
    with ui.card_box("login"):
        st.html(ui.BRAND)
        with st.form("login"):
            if first:
                title = bi("Create your account", "أنشئ حسابك")
                text = bi(
                    "This is the first start. The first account is a supervisor, who sees all calls and adds the employees.",
                    "هذا أول تشغيل. الحساب الأول هو حساب المشرف الذي يرى كل المكالمات ويضيف الموظفين.",
                )
                st.html(f'<strong>{title}</strong><p class="hint">{text}</p>')
                name = st.text_input(bi("Name", "الاسم"))
            username = st.text_input(
                bi("Username", "اسم المستخدم"), autocomplete="username"
            )
            password = st.text_input(
                bi(
                    "Password (at least 10 characters)",
                    "كلمة المرور (10 أحرف على الأقل)",
                )
                if first
                else bi("Password", "كلمة المرور"),
                type="password",
                autocomplete="new-password" if first else "current-password",
            )
            sent = st.form_submit_button(
                bi("Create account", "إنشاء الحساب")
                if first
                else bi("Sign in", "تسجيل الدخول"),
                type="primary",
                width="stretch",
            )
        body = {"username": username, "password": password}
        if sent and first:
            _sign_in("/auth/setup", {**body, "displayName": name})
        elif sent:
            _sign_in("/auth/login", body)
        language_button(st)


def _remove_button(column, recording: dict) -> None:
    if column.button(
        "",
        icon=":material/delete:",
        help=bi("Remove", "حذف"),
        key=f"remove-{recording['id']}",
        type="tertiary",
    ):
        ui.attempt(lambda: ui.api().send("DELETE", f"/recordings/{recording['id']}"))
        st.rerun()


def uploads(recordings: list[dict], samples: list[dict]) -> None:
    ui.page_head(
        bi("Audio Upload", "رفع التسجيلات"),
        bi("Upload and manage call recordings", "رفع وإدارة تسجيلات المكالمات"),
    )
    ui.upload_box(
        bi("File added to processing queue", "تمت إضافة الملف إلى قائمة المعالجة")
    )
    ui.watch(recordings)
    if not recordings:
        ui.sample_note()
    client = ui.api()
    widths = [2.6, 1.7, 0.8, 1.6, 0.5, 0.5]
    with ui.card_box("uploads", bi("Uploaded Files", "الملفات المرفوعة")):
        ui.header_row(
            widths,
            [
                bi("File Name", "اسم الملف"),
                bi("Upload Date", "تاريخ الرفع"),
                bi("Size", "الحجم"),
                bi("Status", "الحالة"),
                "",
                "",
            ],
        )
        for r in recordings or samples:
            columns = ui.row(r["id"], widths)
            if recordings:
                ui.call_link(columns[0], r["id"], r["fileName"])
            else:
                ui.cell(columns[0], r["fileName"])
            ui.cell(columns[1], date_text(r["createdAt"]))
            ui.cell(columns[2], f"{r['sizeBytes'] / 1024 / 1024:.1f} MB")
            columns[3].html(ui.state_badge(r))
            if not recordings:
                continue
            columns[4].download_button(
                "",
                data=lambda id=r["id"]: client.file(f"/recordings/{id}/audio"),
                file_name=r["fileName"],
                icon=":material/download:",
                help=bi("Download", "تنزيل"),
                key=f"download-{r['id']}",
                on_click="ignore",
                type="tertiary",
            )
            _remove_button(columns[5], r)


def my_calls(recordings: list[dict]) -> None:
    ui.page_head(
        bi("My calls", "مكالماتي"),
        bi(
            "Upload a recording, start the analysis, then open the result.",
            "ارفع التسجيل، ابدأ التحليل، ثم افتح النتيجة.",
        ),
    )
    ui.upload_box(
        bi(
            "Uploaded. Press Start analysis when you are ready.",
            "تم الرفع. اضغط ابدأ التحليل عندما تكون جاهزا.",
        )
    )
    ui.watch(recordings)
    with ui.card_box("mine", bi("My recordings", "تسجيلاتي")):
        if not recordings:
            text = bi("No recordings yet.", "لا توجد تسجيلات بعد.")
            st.html(f'<p class="empty">{text}</p>')
        for r in recordings:
            call_id = r["id"]
            columns = ui.row(call_id, [2.6, 1.4, 1.3, 1.3, 0.4])
            about = date_text(r["createdAt"])
            if r["durationSec"] is not None:
                about += f" · {clock(r['durationSec'])}"
            if note := note_text(r):
                about += f"<br>{escape(note)}"
            columns[0].html(
                f'<strong><bdi>{escape(r["fileName"])}</bdi></strong><div class="hint">{about}</div>'
            )
            columns[1].html(ui.state_badge(r))
            startable = can_start(r)
            if startable and columns[2].button(
                bi("Start analysis", "ابدأ التحليل")
                if r["status"] == "Uploaded"
                else bi("Try again", "حاول مرة أخرى"),
                type="primary",
                key=f"start-{call_id}",
                width="stretch",
            ):
                ui.attempt(
                    lambda id=call_id: ui.api().send(
                        "POST", f"/recordings/{id}/analyze"
                    )
                )
                st.rerun()
            if r["status"] == "Processed":
                columns[3].button(
                    bi("Choose the customer", "حدد العميل")
                    if r["stage"] == "speakers"
                    else bi("Open", "فتح"),
                    type="secondary" if startable else "primary",
                    key=f"open-mine-{call_id}",
                    on_click=ui.go,
                    args=("calls", call_id),
                    width="stretch",
                )
            if r["status"] == "Uploaded":
                _remove_button(columns[4], r)


def settings() -> None:
    ui.page_head(
        bi("Settings", "الإعدادات"),
        bi("Manage your workspace preferences", "إدارة تفضيلات مساحة العمل"),
    )
    with ui.card_box(
        "settings", bi("Language & regional preferences", "إعدادات اللغة والمنطقة")
    ):
        column, _ = st.columns([1, 1.4])
        languages = {"en": "English", "ar": "العربية"}
        chosen = column.selectbox(
            bi("Interface language", "لغة الواجهة"),
            list(languages),
            index=int(is_arabic()),
            format_func=languages.get,
        )
        if chosen != ("ar" if is_arabic() else "en"):
            st.session_state.lang = chosen
            st.rerun()
        # Times follow the computer they are read on.
        zone = st.context.timezone or "–"
        st.html(
            f'<p class="hint">{bi("Time zone", "المنطقة الزمنية")}: {escape(zone)}</p>'
        )
