"""SELAH's original example pages. Everything here is invented and says so.

The dashboard, call list, reports and agents show real results instead once the
first call is analysed. Coaching and the knowledge base are examples only.
"""

from html import escape

import altair as alt
import streamlit as st

from .. import ui
from ..words import bi

BADGE = {
    "Positive": ("إيجابي", "green"),
    "Neutral": ("محايد", "blue"),
    "Negative": ("سلبي", "red"),
    "Resolved": ("تم الحل", "green"),
    "Unresolved": ("لم يتم الحل", "red"),
    "Escalated": ("تم التصعيد", "orange"),
    "Active": ("نشط", "green"),
    "Completed": ("مكتمل", "green"),
    "Incomplete": ("غير مكتمل", "red"),
    "Partial": ("جزئي", "orange"),
}
CALLS = [
    ("45892", "Sep 24, 2026 10:26 AM", "08:34", "Omar Haddad", "Negative", 62, "Unresolved", "Technical Complaint"),
    ("45891", "Sep 24, 2026 10:18 AM", "06:12", "Sara Khaled", "Neutral", 85, "Resolved", "Billing Inquiry"),
    ("45890", "Sep 24, 2026 09:54 AM", "04:51", "Amal Al-Zubair", "Positive", 92, "Resolved", "Appointment"),
    ("45889", "Sep 24, 2026 09:41 AM", "07:20", "Rania Saleh", "Negative", 68, "Escalated", "Service Delay"),
    ("45888", "Sep 24, 2026 09:30 AM", "05:45", "Omar Haddad", "Positive", 88, "Resolved", "Account Update"),
    ("45887", "Sep 24, 2026 09:12 AM", "09:03", "Lina Ahmad", "Neutral", 74, "Resolved", "Payment"),
    ("45886", "Sep 24, 2026 08:56 AM", "03:48", "Sara Khaled", "Negative", 66, "Unresolved", "Technical Complaint"),
    ("45885", "Sep 24, 2026 08:42 AM", "06:31", "Amal Al-Zubair", "Positive", 94, "Resolved", "Plan Upgrade"),
    ("45884", "Sep 23, 2026 04:20 PM", "05:05", "Lina Ahmad", "Neutral", 81, "Resolved", "Account Update"),
    ("45883", "Sep 23, 2026 03:57 PM", "07:11", "Rania Saleh", "Negative", 59, "Escalated", "Service Delay"),
]  # fmt: skip
RECORDINGS = [
    {
        "id": f"sample-{number}",
        "fileName": name,
        "createdAt": f"2026-09-{day}T09:00:00+03:00",
        "sizeBytes": size * 1024 * 1024,
        "status": status,
        "stage": "done" if status == "Processed" else "transcribing",
        "chunksTotal": None,
        "chunksDone": 0,
    }
    for number, (name, day, size, status) in enumerate(
        [
            ("call_20260924_45892.wav", 24, 8.4, "Processed"),
            ("call_20260924_45891.mp3", 24, 5.2, "Processed"),
            ("call_20260924_45890.wav", 24, 6.1, "Processed"),
            ("call_20260923_45883.m4a", 23, 4.7, "Failed"),
        ]
    )
]
TRANSCRIPT = [
    ("Customer", "00:06", "مرحباً، أواجه مشكلة في الاتصال بالخدمة منذ صباح اليوم."),
    ("Agent", "00:18", "أهلاً وسهلاً، معك عمر من خدمة العملاء. كيف يمكنني مساعدتك؟"),
    ("Customer", "00:36", "حاولت إعادة تشغيل الجهاز ولكن المشكلة ما زالت موجودة."),
    ("Agent", "00:52", "أعتذر عن الإزعاج. سأتحقق من حسابك وأساعدك في حل المشكلة."),
    ("Customer", "01:14", "شكراً لك، أحتاج إلى الخدمة للعمل اليوم."),
    ("Agent", "01:38", "أتفهم ذلك تماماً. سأرفع طلباً عاجلاً للفريق الفني."),
]
CHECKS = [
    ("Greeting", "الترحيب", "Completed"),
    ("ID Check", "التحقق من الهوية", "Incomplete"),
    ("Service Explanation", "شرح الخدمة", "Completed"),
    ("Required Disclaimers", "إخلاء المسؤولية", "Incomplete"),
    ("Resolution Steps", "خطوات الحل", "Partial"),
    ("Closing", "الختام", "Completed"),
]
FEEDBACK = [
    ("You interrupted the customer 3 times.", "قاطعت العميل ثلاث مرات أثناء المكالمة."),
    ("Active listening could be stronger.", "يمكن تحسين مهارات الإنصات الفعال."),
    ("You missed providing the standard service timeframe information.", "لم يتم توضيح المدة الزمنية القياسية للخدمة."),
    ("Use the required disclaimer phrase at the beginning of the call.", "استخدم عبارة إخلاء المسؤولية المطلوبة في بداية المكالمة."),
]  # fmt: skip
DOCUMENTS = [
    ("Standard Service Guidelines", "Sep 10, 2026"),
    ("Call Handling SOP", "Aug 28, 2026"),
    ("Escalation Procedures", "Aug 20, 2026"),
    ("Standard Greetings", "Aug 15, 2026"),
    ("Data Privacy Policy", "Aug 10, 2026"),
]


def _badge(value: str) -> str:
    arabic, color = BADGE[value]
    return ui.badge(bi(value, arabic), color)


def _ranking(rows: list[tuple[str, str]], color: str) -> str:
    return (
        '<div class="card-body">'
        + "".join(
            f'<div class="rank"><span>{place}</span><span class="initial">{"".join(w[0] for w in name.split())}</span>'
            f'{name}<b style="color:{color}">{score}</b></div>'
            for place, (name, score) in enumerate(rows, 1)
        )
        + "</div>"
    )


def _trend() -> alt.Chart:
    days = [1, 4, 7, 10, 13, 16, 19, 21, 24]
    values = [71, 74, 73, 78, 75, 81, 79, 83, 78]
    data = [{"day": f"Sep {d}", "v": v} for d, v in zip(days, values, strict=True)]
    return (
        alt.Chart(alt.Data(values=data))
        .mark_line(color="#1672e8", interpolate="monotone")
        .encode(
            x=alt.X("day:N", sort=None, title=None, axis=alt.Axis(labelAngle=0)),
            y=alt.Y("v:Q", title=None, scale=alt.Scale(domain=[50, 100])),
            tooltip=["day:N", "v:Q"],
        )
        .properties(height=190, background="transparent")
    )


def dashboard() -> None:
    ui.page_head(
        bi("Dashboard", "لوحة المعلومات"),
        bi(
            "Overview of key metrics, trends and alerts",
            "نظرة عامة على المؤشرات والاتجاهات والتنبيهات",
        ),
    )
    ui.sample_note()
    week = bi("vs last week", "مقارنة بالأسبوع الماضي")
    ui.kpis(
        [
            (bi("Customer Satisfaction", "رضا العملاء"), "78%", f"↑ 6% {week}", "up"),
            (bi("Average QA Score", "متوسط تقييم الجودة"), "85%", f"↑ 4% {week}", "up"),
            (bi("Total Calls", "إجمالي المكالمات"), "1,238", f"↑ 12% {week}", "up"),
            (
                bi("Critical Alerts", "التنبيهات الحرجة"),
                "24",
                f"↑ 20% {week}",
                "down",
            ),
        ]
    )
    left, middle, right = st.columns(3)
    with (
        left,
        ui.card_box("trend", bi("Customer Satisfaction Trend", "اتجاه رضا العملاء")),
    ):
        st.altair_chart(_trend(), width="stretch")
    mix = [
        ("Positive", 65, "#36b878"),
        ("Neutral", 25, "#f2a23a"),
        ("Negative", 10, "#e34d59"),
    ]
    middle.html(
        ui.card(
            bi("Call Sentiment Distribution (%)", "توزيع مشاعر المكالمات (٪)"),
            ui.bars([(bi(n, BADGE[n][0]), v, color) for n, v, color in mix]),
        )
    )
    topics = [
        ("Service", "الخدمة", 27),
        ("Support", "الدعم", 19),
        ("Payment", "الدفع", 22),
        ("Delay", "تأخير", 24),
        ("Issue", "مشكلة", 17),
        ("Appointment", "موعد", 15),
    ]
    cloud = "".join(
        f'<span style="font-size:{size}px">{bi(en, ar)}</span>'
        for en, ar, size in topics
    )
    right.html(
        ui.card(
            bi("Top Trending Topics", "أبرز الموضوعات الرائجة"),
            f'<div class="cloud">{cloud}</div>',
        )
    )
    best = [
        ("Amal Al-Zubair", "92%"),
        ("Sara Khaled", "88%"),
        ("Omar Haddad", "86%"),
        ("Lina Ahmad", "84%"),
    ]
    coach = [("Rania Saleh", "62%"), ("Lina Ahmad", "66%"), ("Yazan Darwish", "68%")]
    alerts = [
        (
            "Extreme negative sentiment detected",
            "تم رصد مشاعر سلبية حادة",
            "Call #45892 • 10:24 AM",
        ),
        (
            "Customer requested manager",
            "طلب العميل التحدث إلى المدير",
            "Call #45887 • 09:12 AM",
        ),
        (
            "Call safety detected",
            "تم رصد تنبيه أمان في المكالمة",
            "Call #45863 • 08:47 AM",
        ),
    ]
    alert_rows = "".join(
        f'<div class="rank"><b style="color:#e34d59;margin:0">!</b><span>{bi(en, ar)}<small>{where}</small></span></div>'
        for en, ar, where in alerts
    )
    st.html(
        '<div class="grid g3">'
        + ui.card(
            bi("Top Performing Agents", "أفضل الموظفين أداءً"), _ranking(best, "#217a50")
        )
        + ui.card(
            bi("Agents Requiring Coaching", "موظفون بحاجة إلى تدريب"),
            _ranking(coach, "#c13b49"),
        )
        + ui.card(
            bi("Critical Alerts", "التنبيهات الحرجة"),
            f'<div class="card-body">{alert_rows}</div>',
        )
        + "</div>"
    )


def calls() -> None:
    ui.page_head(
        bi("Call List / Logs", "قائمة وسجل المكالمات"),
        bi(
            "Search, filter and manage calls", "ابحث عن المكالمات وقم بتصفيتها وإدارتها"
        ),
    )
    ui.sample_note()
    columns = st.columns([2, 1.2, 1.2, 1.2])
    query = columns[0].text_input(
        bi("Search calls or agent...", "ابحث عن مكالمة أو موظف..."),
        placeholder=bi("Search calls or agent...", "ابحث عن مكالمة أو موظف..."),
        icon=":material/search:",
        label_visibility="collapsed",
    )

    def choose(column, name: str, values: list[str]):
        return column.selectbox(
            name,
            values,
            index=None,
            placeholder=name,
            format_func=lambda v: bi(v, BADGE[v][0]) if v in BADGE else v,
            label_visibility="collapsed",
        )

    agent = choose(columns[1], bi("Agent", "الموظف"), sorted({c[3] for c in CALLS}))
    mood = choose(
        columns[2], bi("Sentiment", "المشاعر"), ["Positive", "Neutral", "Negative"]
    )
    outcome = choose(
        columns[3], bi("Outcome", "النتيجة"), ["Resolved", "Unresolved", "Escalated"]
    )
    rows = [
        [f"#{id}", when, length, name, _badge(feeling), f"{score}%", _badge(result)]
        for id, when, length, name, feeling, score, result, intent in CALLS
        if query.lower() in f"{id} {name} {intent}".lower()
        and agent in (None, name)
        and mood in (None, feeling)
        and outcome in (None, result)
    ]
    headers = [
        bi("Call ID", "رقم المكالمة"),
        bi("Date & Time", "التاريخ والوقت"),
        bi("Duration", "المدة"),
        bi("Agent", "الموظف"),
        bi("Sentiment", "المشاعر"),
        bi("Score", "التقييم"),
        bi("Outcome", "النتيجة"),
    ]
    st.html(f'<div class="card">{ui.table(headers, rows)}</div>')


def _score(size_note: str = "") -> str:
    return (
        '<div style="text-align:center"><div class="ring">62%</div>'
        + ui.badge(bi("Needs Improvement", "بحاجة إلى تحسين"), "red")
        + f"{size_note}</div>"
    )


def _summary() -> str:
    return bi(
        "Customer reported an ongoing service connection issue since the morning. The agent verified the account and initiated an urgent technical escalation. Customer requires same-day resolution.",
        "أبلغ العميل عن مشكلة مستمرة في الاتصال بالخدمة منذ الصباح. تحقق الموظف من الحساب ورفع طلب تصعيد عاجل إلى الدعم الفني. يحتاج العميل إلى حل المشكلة في اليوم نفسه.",
    )


def _feedback() -> str:
    rows = "".join(f"<li>{bi(*text)}</li>" for text in FEEDBACK)
    return f'<div class="section"><h3>{bi("AI Feedback", "ملاحظات الذكاء الاصطناعي")}</h3><ul>{rows}</ul></div>'


def _about_call() -> str:
    _, when, length, agent, *_ = CALLS[0]
    return ui.facts(
        [
            (bi("Date & Time", "التاريخ والوقت"), when),
            (bi("Duration", "المدة"), length),
            (bi("Agent", "الموظف"), agent),
            (bi("Intent", "الهدف"), bi("Technical Complaint", "شكوى فنية")),
        ]
    )


def coaching() -> None:
    _, when, length, agent, *_ = CALLS[0]
    st.html(
        f'<h1 class="page-title">{bi("Call", "مكالمة")} #45892</h1>'
        f'<div class="meta">{when} • {length} • {agent} {_badge("Negative")}</div>'
    )
    ui.sample_note(always=True)
    left, right = st.columns([1.6, 1])
    with left, ui.card_box("sample-call"):
        transcript, summary, notes, about = st.tabs(
            [
                bi("Transcript", "النص"),
                bi("Summary", "الملخص"),
                bi("Annotations", "التعليقات"),
                bi("Call Info", "معلومات المكالمة"),
            ]
        )
        transcript.html(
            "".join(
                f'<div class="msg {"agent" if who == "Agent" else ""}"><div class="msg-avatar">{who[0]}</div>'
                f'<div><div class="msg-top"><strong>{bi(who, "الموظف" if who == "Agent" else "العميل")}</strong>{at}</div>'
                f'<div class="bubble">{text}</div></div></div>'
                for who, at, text in TRANSCRIPT
            )
        )
        summary.html(f'<div class="section"><p>{_summary()}</p></div>')
        comments = [
            (
                "00:36",
                "Customer expresses urgency, service outage since morning.",
                "العميل يعبر عن الاستعجال، والخدمة متوقفة منذ الصباح.",
            ),
            (
                "01:38",
                "Agent promises escalation; no clear resolution timeline provided.",
                "الموظف يعد بالتصعيد دون توضيح موعد للحل.",
            ),
        ]
        notes.html(
            "".join(
                f'<div class="excerpt">{bi(en, ar)}<small>{at}</small></div>'
                for at, en, ar in comments
            )
        )
        about.html(_about_call())
    checks = "".join(
        f'<div class="rank">{bi(en, ar)}<b>{_badge(state)}</b></div>'
        for en, ar, state in CHECKS
    )
    right.html(
        ui.card(
            bi("AI Analysis & QA", "تحليل الذكاء الاصطناعي والجودة"),
            f'<div class="card-body">{_score()}{checks}{_feedback()}</div>',
        )
    )


def _add_document() -> None:
    @st.dialog(bi("Add Document", "إضافة مستند"))
    def dialog() -> None:
        name = st.text_input(bi("Name", "الاسم"))
        file = st.file_uploader(
            bi("Document file", "ملف المستند"), type=["pdf", "doc", "docx", "txt"]
        )
        if not st.button(bi("Add", "إضافة"), type="primary"):
            return
        if not name.strip() and not file:
            st.error(bi("Please choose a document file.", "يرجى اختيار ملف المستند."))
            return
        title = name.strip() or file.name
        st.session_state.documents.insert(0, (title, "Sep 24, 2026"))
        st.rerun()

    dialog()


def knowledge() -> None:
    ui.page_head(
        bi("Knowledge Base Management", "إدارة قاعدة المعرفة"),
        bi("Upload and manage SOPs and guidelines", "رفع وإدارة الإجراءات والإرشادات"),
    )
    ui.sample_note(always=True)
    documents = st.session_state.setdefault("documents", list(DOCUMENTS))
    if st.button(
        bi("Add Document", "إضافة مستند"), icon=":material/add:", type="primary"
    ):
        _add_document()
    widths = [3, 1, 1.4, 1, 0.6]
    with ui.card_box("documents"):
        ui.header_row(
            widths,
            [
                bi("Document Name", "اسم المستند"),
                bi("Type", "النوع"),
                bi("Upload Date", "تاريخ الرفع"),
                bi("Status", "الحالة"),
                "",
            ],
        )
        for number, (name, day) in enumerate(documents):
            columns = ui.row(f"document-{number}", widths)
            ui.cell(columns[0], name)
            ui.cell(columns[1], "PDF")
            ui.cell(columns[2], day)
            columns[3].html(_badge("Active"))
            if columns[4].button(
                "",
                icon=":material/delete:",
                help=bi("Remove", "حذف"),
                key=f"remove-document-{number}",
                type="tertiary",
            ):
                del documents[number]
                st.rerun()


def reports() -> None:
    ui.page_head(
        bi("Reports & Export", "التقارير والتصدير"),
        bi(
            "Call quality report with transcript excerpts",
            "تقرير جودة المكالمة مع مقتطفات من النص",
        ),
    )
    ui.sample_note()
    metrics = ui.facts(
        [
            (bi("Dead Air", "الصمت"), "00:18"),
            (bi("Overtalk", "تداخل الحديث"), "00:32"),
            (bi("Active Listening", "الإنصات الفعال"), "72%"),
        ]
    )
    left, right = st.columns(2)
    left.html(
        ui.card(
            bi("Call Quality Report", "تقرير جودة المكالمة"),
            f'<div class="card-body">{_score()}{_about_call()}'
            f'<div class="section"><h3>{bi("Call Summary", "ملخص المكالمة")}</h3><p>{_summary()}</p></div>'
            f'<div class="section"><h3>{bi("Key Metrics", "المؤشرات الرئيسية")}</h3>{metrics}</div></div>',
        )
    )
    quotes = "".join(
        f'<div class="excerpt"><strong>{bi(who, "الموظف" if who == "Agent" else "العميل")} · {at}</strong><br>{escape(text)}</div>'
        for who, at, text in TRANSCRIPT[:3]
    )
    right.html(
        ui.card(
            bi("Transcript Excerpt", "مقتطف من النص"),
            f'<div class="card-body">{quotes}{_feedback()}</div>',
        )
    )


def agents() -> None:
    ui.page_head(
        bi("Agents", "الموظفون"),
        bi(
            "Review agent performance and coaching trends",
            "مراجعة أداء الموظفين واتجاهات التدريب",
        ),
    )
    ui.sample_note()
    rows = [
        ("Amal Al-Zubair", "186", "92%", "Positive"),
        ("Sara Khaled", "204", "88%", "Positive"),
        ("Omar Haddad", "198", "86%", "Neutral"),
        ("Lina Ahmad", "177", "84%", "Neutral"),
        ("Rania Saleh", "165", "68%", "Negative"),
    ]
    headers = [
        bi("Agent", "الموظف"),
        bi("Total Calls", "إجمالي المكالمات"),
        bi("Avg. QA Score", "متوسط الجودة"),
        bi("Sentiment", "المشاعر"),
    ]
    body = ui.table(headers, [[*row[:3], _badge(row[3])] for row in rows])
    st.html(ui.card(bi("Top Performing Agents", "أفضل الموظفين أداءً"), body))
