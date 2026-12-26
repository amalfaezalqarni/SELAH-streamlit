"""The supervisor's pages, with real results only."""

from datetime import datetime, time, timedelta
from html import escape
from zoneinfo import ZoneInfo

import streamlit as st

from .. import ui
from ..api import ApiError
from ..words import (
    EMOTIONS,
    TONE_COLOR,
    bi,
    category_name,
    clock,
    date_text,
    emotion_name,
    is_arabic,
    role_name,
    server_text,
)
from .call import pdf_button

FILTERS = ("filter_from", "filter_to", "filter_employee", "filter_emotion")


def employees() -> dict[str, str]:
    """Names of all employees by id."""
    users = ui.api().get("/users")
    return {u["id"]: u["displayName"] for u in users if u["role"] == "employee"}


def _day_start(day, add_days: int = 0) -> str:
    """Whole days in the supervisor's own time zone."""
    try:
        zone = ZoneInfo(st.context.timezone)
    except (KeyError, ValueError, TypeError, OSError):
        zone = None
    moment = datetime.combine(day + timedelta(days=add_days), time())
    return (moment.replace(tzinfo=zone) if zone else moment.astimezone()).isoformat()


def _clear_filters() -> None:
    for key in FILTERS:
        st.session_state[key] = None


def _filters() -> dict[str, str]:
    names = employees()
    columns = st.columns([1, 1, 1.2, 1.2, 0.9], vertical_alignment="bottom")
    start = columns[0].date_input(bi("From", "من"), value=None, key="filter_from")
    end = columns[1].date_input(bi("To", "إلى"), value=None, key="filter_to")
    employee = columns[2].selectbox(
        bi("Employee", "الموظف"),
        list(names),
        index=None,
        format_func=names.get,
        placeholder=bi("All agents", "كل الموظفين"),
        key="filter_employee",
    )
    emotion = columns[3].selectbox(
        bi("Emotion", "الشعور"),
        list(EMOTIONS),
        index=None,
        format_func=emotion_name,
        placeholder=bi("All emotions", "كل المشاعر"),
        key="filter_emotion",
    )
    columns[4].button(
        bi("Clear filters", "مسح التصفية"), on_click=_clear_filters, width="stretch"
    )
    chosen = {
        "from": start and _day_start(start),
        "to": end and _day_start(end, 1),
        "employeeId": employee,
        "emotion": emotion,
    }
    return {name: value for name, value in chosen.items() if value}


def _employee_table(rows: list[dict]) -> str:
    title = bi("By employee", "حسب الموظف")
    if not rows:
        text = bi(
            "No analysed call is linked to an employee yet.",
            "لا توجد مكالمة محللة مرتبطة بموظف بعد.",
        )
        return ui.card(title, f'<p class="empty">{text}</p>')
    return ui.card(
        title,
        ui.table(
            [
                bi("Name", "الاسم"),
                bi("Calls", "المكالمات"),
                bi("Satisfaction", "الرضا"),
                bi("Ended badly", "انتهت سلبا"),
            ],
            [
                [
                    escape(row["name"]),
                    str(row["calls"]),
                    ui.satisfaction(row["satisfaction"]),
                    str(row["negativeEndings"]),
                ]
                for row in rows
            ],
        ),
    )


def dashboard() -> None:
    ui.page_head(
        bi("Dashboard", "لوحة المعلومات"),
        bi(
            "Customer emotion and complaints across analysed calls",
            "مشاعر العملاء وشكاواهم في المكالمات المحللة",
        ),
    )
    data = ui.api().get("/analytics", **_filters())
    total = data["totalCalls"]
    satisfaction = data["satisfaction"]
    ui.kpis(
        [
            (bi("Analysed calls", "المكالمات المحللة"), total, "", ""),
            (
                bi("Satisfaction indicator", "مؤشر الرضا"),
                "–" if satisfaction is None else satisfaction,
                bi("0–100, 50 is neutral. Estimated.", "0–100، و50 محايد. تقديري."),
                "",
            ),
            (
                bi("Calls that ended badly", "مكالمات انتهت بشكل سلبي"),
                data["negativeEndings"],
                bi("Indicator below 40", "المؤشر أقل من 40"),
                "",
            ),
            (
                bi("Average length", "متوسط المدة"),
                clock(data["totalSeconds"] / total if total else 0),
                "",
                "",
            ),
        ]
    )
    if not total:
        text = bi(
            "No analysed calls match these filters.",
            "لا توجد مكالمات محللة تطابق التصفية.",
        )
        st.html(f'<div class="card"><p class="empty">{text}</p></div>')
        return
    emotions = ui.bars(
        [
            (emotion_name(e["emotion"]), e["sentences"], TONE_COLOR[e["tone"]])
            for e in data["emotions"]
        ]
    )
    complaints = (
        ui.bars(
            [
                (category_name(c["category"]), c["calls"], "#1672e8")
                for c in data["complaints"]
            ]
        )
        if data["complaints"]
        else f'<p class="empty">{bi("No complaints found.", "لا توجد شكاوى.")}</p>'
    )
    st.html(
        '<div class="grid g3">'
        + ui.card(bi("Customer emotions (sentences)", "مشاعر العملاء (جمل)"), emotions)
        + ui.card(
            bi("Frequent complaints (calls)", "الشكاوى المتكررة (مكالمات)"), complaints
        )
        + _employee_table(data["employees"])
        + "</div>"
    )
    _call_reports(data["calls"])


def _call_reports(calls: list[dict]) -> None:
    lang = "ar" if is_arabic() else "en"
    widths = [2, 1.7, 1.2, 3, 1.2, 0.9, 0.9]
    with ui.card_box("call-reports", bi("Call reports", "تقارير المكالمات")):
        ui.header_row(
            widths,
            [
                bi("File Name", "اسم الملف"),
                bi("Date & Time", "التاريخ والوقت"),
                bi("Agent", "الموظف"),
                bi("Main issue", "المشكلة الرئيسية"),
                bi("Main emotion", "الشعور الغالب"),
                bi("Satisfaction", "الرضا"),
                bi("To review", "للمراجعة"),
            ],
        )
        for call in calls:
            columns = ui.row(call["id"], widths)
            ui.call_link(columns[0], call["id"], call["fileName"])
            ui.cell(columns[1], date_text(call["createdAt"]))
            ui.cell(columns[2], call["employeeName"] or "–")
            columns[3].html(
                f'<div class="td"><b>{category_name(call["category"])}</b><br>{escape(call["mainIssue"][lang])}</div>'
            )
            columns[4].html(
                ui.emotion_badge(call["dominant"]) if call["dominant"] else "–"
            )
            columns[5].html(ui.satisfaction(call["satisfaction"]))
            ui.cell(columns[6], str(call["needsReview"] or "–"))


def _change(recording_id: str, key: str, field: str) -> None:
    body = {field: st.session_state[key]}
    ui.attempt(lambda: ui.api().send("PATCH", f"/recordings/{recording_id}", body))
    # Shows what the server has, also when it refused the change.
    del st.session_state[key]


def calls(recordings: list[dict]) -> None:
    ui.page_head(
        bi("Call List / Logs", "قائمة وسجل المكالمات"),
        bi(
            "Search, filter and manage calls", "ابحث عن المكالمات وقم بتصفيتها وإدارتها"
        ),
    )
    ui.watch(recordings)
    names = employees()
    left, right, _ = st.columns([2, 1.3, 1.5])
    query = left.text_input(
        bi("Search by file name...", "ابحث باسم الملف..."),
        placeholder=bi("Search by file name...", "ابحث باسم الملف..."),
        icon=":material/search:",
        label_visibility="collapsed",
        key="call_search",
    )
    employee = right.selectbox(
        bi("Employee", "الموظف"),
        list(names),
        index=None,
        format_func=names.get,
        placeholder=bi("All agents", "كل الموظفين"),
        label_visibility="collapsed",
        key="call_employee",
    )
    shown = [
        r
        for r in recordings
        if query.lower() in r["fileName"].lower()
        and employee in (None, r["employeeId"])
    ]
    widths = [2.4, 1.8, 0.8, 1.6, 1.5]
    with ui.card_box("calls"):
        ui.header_row(
            widths,
            [
                bi("File Name", "اسم الملف"),
                bi("Date & Time", "التاريخ والوقت"),
                bi("Duration", "المدة"),
                bi("Employee", "الموظف"),
                bi("Status", "الحالة"),
            ],
        )
        for r in shown:
            columns = ui.row(r["id"], widths)
            ui.call_link(columns[0], r["id"], r["fileName"])
            ui.cell(columns[1], date_text(r["createdAt"]))
            seconds = r["durationSec"]
            ui.cell(columns[2], "–" if seconds is None else clock(seconds))
            key = f"employee-{r['id']}-{is_arabic()}"
            st.session_state.setdefault(key, r["employeeId"])
            columns[3].selectbox(
                bi("Employee on this call", "موظف هذه المكالمة"),
                [None, *names],
                format_func=lambda id: names.get(id) or bi("Not set", "غير محدد"),
                label_visibility="collapsed",
                key=key,
                on_change=_change,
                args=(r["id"], key, "employeeId"),
            )
            columns[4].html(ui.state_badge(r))
        if not shown:
            text = bi(
                "No calls match these filters.", "لا توجد مكالمات تطابق عوامل التصفية."
            )
            st.html(f'<p class="empty">{text}</p>')


def reports(recordings: list[dict]) -> None:
    ui.page_head(
        bi("Reports & Export", "التقارير والتصدير"),
        bi(
            "Open or download final call reports, and choose which ones the employee may read",
            "افتح تقارير المكالمات أو نزلها، وحدد ما يمكن للموظف قراءته",
        ),
    )
    names = employees()
    widths = [2.2, 1.7, 1.2, 1.2, 0.95, 0.95]
    with ui.card_box("reports"):
        ui.header_row(
            widths,
            [
                bi("File Name", "اسم الملف"),
                bi("Date & Time", "التاريخ والوقت"),
                bi("Employee", "الموظف"),
                bi("Shared with employee", "مشارك مع الموظف"),
                "PDF",
                "",
            ],
        )
        for r in recordings:
            if r["stage"] != "done":
                continue
            columns = ui.row(r["id"], widths)
            ui.call_link(columns[0], r["id"], r["fileName"], tab="report")
            ui.cell(columns[1], date_text(r["createdAt"]))
            ui.cell(columns[2], names.get(r["employeeId"], "–"))
            key = f"share-{r['id']}"
            st.session_state.setdefault(key, r["reportShared"])
            columns[3].checkbox(
                bi("Yes", "نعم") if r["reportShared"] else bi("No", "لا"),
                key=key,
                disabled=not r["employeeId"],
                on_change=_change,
                args=(r["id"], key, "reportShared"),
            )
            pdf_button(columns[4], r["id"], "ar", "عربي")
            pdf_button(columns[5], r["id"], "en", "English")


def agents() -> None:
    ui.page_head(
        bi("Agents", "الموظفون"),
        bi(
            "How customers felt in each employee’s calls. This is not a rating of the employee.",
            "مشاعر العملاء في مكالمات كل موظف. هذا ليس تقييما للموظف.",
        ),
    )
    st.html(_employee_table(ui.api().get("/analytics")["employees"]))


def _add_account() -> None:
    @st.dialog(bi("Add account", "إضافة حساب"))
    def dialog() -> None:
        with st.form("new-account", border=False):
            name = st.text_input(bi("Name", "الاسم"))
            username = st.text_input(bi("Username", "اسم المستخدم"), autocomplete="off")
            password = st.text_input(
                bi(
                    "Password (at least 10 characters)",
                    "كلمة المرور (10 أحرف على الأقل)",
                ),
                type="password",
                autocomplete="new-password",
            )
            role = st.selectbox(
                bi("Role", "الدور"), ["employee", "supervisor"], format_func=role_name
            )
            if not st.form_submit_button(bi("Add", "إضافة"), type="primary"):
                return
        body = {
            "username": username,
            "displayName": name,
            "password": password,
            "role": role,
        }
        try:
            ui.api().send("POST", "/users", body)
        except ApiError as err:
            st.error(server_text(str(err)))
            return
        ui.notify(bi("Account created.", "تم إنشاء الحساب."), "✅")
        st.rerun()

    dialog()


def accounts(user: dict) -> None:
    widths = [1.6, 1.4, 1.1, 1.1, 1]
    with ui.card_box("accounts", bi("Accounts", "الحسابات")):
        if st.button(bi("Add account", "إضافة حساب"), icon=":material/add:"):
            _add_account()
        ui.header_row(
            widths,
            [
                bi("Name", "الاسم"),
                bi("Username", "اسم المستخدم"),
                bi("Role", "الدور"),
                bi("Status", "الحالة"),
                bi("Actions", "الإجراءات"),
            ],
        )
        for row in ui.api().get("/users"):
            columns = ui.row(row["id"], widths)
            ui.cell(columns[0], row["displayName"])
            ui.cell(columns[1], row["username"])
            ui.cell(columns[2], role_name(row["role"]))
            on = row["active"]
            columns[3].html(
                ui.badge(bi("Active", "نشط"), "green")
                if on
                else ui.badge(bi("Switched off", "موقوف"), "gray")
            )
            if row["id"] != user["id"] and columns[4].button(
                bi("Switch off", "إيقاف") if on else bi("Switch on", "تفعيل"),
                key=f"toggle-{row['id']}",
            ):
                ui.attempt(
                    lambda row=row, on=on: ui.api().send(
                        "PATCH", f"/users/{row['id']}", {"active": not on}
                    )
                )
                st.rerun()
