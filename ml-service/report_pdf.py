"""The final call report as a PDF, in English or Arabic."""

import re
from io import BytesIO
from pathlib import Path
from typing import Any, Literal
from xml.sax.saxutils import escape

import arabic_reshaper
from bidi.algorithm import get_display
from pydantic import BaseModel, ConfigDict
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

FONTS = Path(__file__).parent / "fonts"
pdfmetrics.registerFont(TTFont("Plex", FONTS / "IBMPlexSansArabic-Regular.ttf"))
pdfmetrics.registerFont(TTFont("PlexBold", FONTS / "IBMPlexSansArabic-Bold.ttf"))

BLUE, INK, GREY = HexColor("#1672E8"), HexColor("#263445"), HexColor("#6B7886")
LINE, PALE = HexColor("#E4E9EF"), HexColor("#EAF2FC")
MARGIN = 18 * mm
WIDTH = A4[0] - 2 * MARGIN
ARABIC = re.compile(r"[\u0600-\u06FF]")
MAX_MOMENTS = 12

# English, Arabic
LABELS = {
    "title": ("Call report", "تقرير المكالمة"),
    "file": ("Recording", "التسجيل"),
    "employee": ("Employee", "الموظف"),
    "length": ("Length", "المدة"),
    "channels": ("Audio", "الصوت"),
    "separate": ("Each person on their own channel", "كل متحدث في قناة مستقلة"),
    "mixed": ("Both people in one mix", "المتحدثان في مسار واحد"),
    "findings": ("Findings", "النتائج المرصودة"),
    "findings_note": (
        "Measured from the recording or quoted from the transcript. Emotion "
        "labels are model predictions about single sentences.",
        "مقاسة من التسجيل أو منقولة من النص. تصنيفات المشاعر توقعات من النموذج "
        "لجمل مفردة.",
    ),
    "satisfaction": ("Tone at the end (0-100)", "نبرة نهاية المكالمة (0-100)"),
    "satisfaction_note": (
        "50 is neutral. Estimated from the customer's last words, not a survey.",
        "50 تعني محايد. تقدير من آخر كلام العميل وليس استبيانا.",
    ),
    "course": ("Customer emotion through the call", "مشاعر العميل خلال المكالمة"),
    "start": ("Start", "البداية"),
    "middle": ("Middle", "المنتصف"),
    "end": ("End", "النهاية"),
    "moments": ("Strongest customer sentences", "أقوى جمل العميل"),
    "time": ("Time", "الوقت"),
    "sentence": ("Sentence", "الجملة"),
    "emotion": ("Emotion", "الشعور"),
    "strength": ("Intensity / confidence", "الشدة / الثقة"),
    "voice": ("Voice", "الصوت"),
    "words": ("Words", "الكلمات"),
    "agrees": ("Agrees", "يتفق"),
    "conflicts": ("Conflicts", "يتعارض"),
    "no_voice_signal": ("No clear signal", "لا إشارة واضحة"),
    "voice_missing": ("Not analysed", "لم يحلل"),
    "shouting": ("possible shouting", "صراخ محتمل"),
    "crying": ("possible crying", "بكاء محتمل"),
    "trembling": ("possible trembling", "ارتجاف محتمل"),
    "ai": ("AI interpretation", "تفسير الذكاء الاصطناعي"),
    "ai_note": (
        "Written by {model}. Check it against the transcript before acting on it. "
        "Times show the supporting parts of the call.",
        "كتبه {model}. راجعه مع النص قبل اتخاذ أي إجراء. الأوقات تشير إلى "
        "المواضع الداعمة في المكالمة.",
    ),
    "summary": ("Summary", "الملخص"),
    "mainIssue": ("Main issue", "المشكلة الرئيسية"),
    "complaints": ("Complaints", "الشكاوى"),
    "requests": ("Requests", "الطلبات"),
    "conclusions": ("Conclusions", "الاستنتاجات"),
    "none": ("None found.", "لا يوجد."),
    "page": ("Page", "صفحة"),
}
EMOTIONS_AR = {
    "Anger": "غضب",
    "Frustration": "إحباط",
    "Annoyance": "انزعاج",
    "Sadness": "حزن",
    "Disappointment": "خيبة أمل",
    "Anxiety": "قلق",
    "Fear": "خوف",
    "Confusion": "حيرة",
    "Dissatisfaction": "عدم رضا",
    "Happiness": "سعادة",
    "Satisfaction": "رضا",
    "Joy": "فرح",
    "Gratitude": "امتنان",
    "Relief": "ارتياح",
    "Neutrality": "حياد",
}


class Report(BaseModel):
    """The app's own analysis reply plus the language; checked by the app."""

    model_config = ConfigDict(extra="ignore")
    language: Literal["en", "ar"]
    recording: dict[str, Any]
    employeeName: str | None
    channelMode: str | None
    segments: list[dict[str, Any]]
    course: dict[str, Any]
    report: dict[str, Any]


def clock(seconds):
    minutes, rest = divmod(int(seconds or 0), 60)
    return f"{minutes:02d}:{rest:02d}"


class Writer:
    def __init__(self, language):
        self.arabic = language == "ar"

    def label(self, key, **values):
        return LABELS[key][self.arabic].format(**values)

    def emotion(self, name):
        return EMOTIONS_AR.get(name, name) if self.arabic else name

    def text(self, text, width=WIDTH, size=9.5, bold=False, color=INK, center=False):
        """A paragraph. PDF has no Arabic shaping, so letters are joined and
        each finished line is put in reading order here."""
        text = str(text)
        font = "PlexBold" if bold else "Plex"
        rtl = self.arabic or bool(ARABIC.search(text))
        style = ParagraphStyle(
            "text",
            fontName=font,
            fontSize=size,
            leading=size * 1.6,
            textColor=color,
            alignment=1 if center else 2 if rtl else 0,
        )
        if not ARABIC.search(text):
            return Paragraph(escape(text), style)
        lines, line = [], ""
        for word in arabic_reshaper.reshape(text).split():
            longer = f"{line} {word}".strip()
            # Table cells keep a little inner space.
            if line and pdfmetrics.stringWidth(longer, font, size) > width - 14:
                lines.append(line)
                line = word
            else:
                line = longer
        lines.append(line)
        direction = "R" if rtl else "L"
        shown = [escape(get_display(l, base_dir=direction)) for l in lines]
        return Paragraph("<br/>".join(shown), style)

    def table(self, rows, widths, header=True):
        if self.arabic:
            rows, widths = [row[::-1] for row in rows], widths[::-1]
        style = [
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LINEBELOW", (0, 0), (-1, -1), 0.5, LINE),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]
        if header:
            style.append(("BACKGROUND", (0, 0), (-1, 0), PALE))
        return Table(rows, widths, style=TableStyle(style), repeatRows=int(header))

    def section(self, key, note):
        return KeepTogether(
            [
                Spacer(1, 12),
                self.text(self.label(key), size=14, bold=True, color=BLUE),
                self.text(note, size=8, color=GREY),
                HRFlowable(width="100%", color=LINE, spaceBefore=4, spaceAfter=6),
            ]
        )

    def heading(self, key):
        return self.text(self.label(key), size=10.5, bold=True)


def _moments(writer, report):
    """The most intense sentences, back in the order they were said."""
    found = [
        (segment, sentence)
        for segment in report.segments
        for sentence in segment["sentences"]
        if sentence["combined"]["primary"] != "Neutrality"
    ]
    found.sort(key=lambda item: -item[1]["combined"]["intensity"])
    found = sorted(found[:MAX_MOMENTS], key=lambda item: item[0]["startSec"])
    if not found:
        return writer.text(writer.label("none"))

    widths = [WIDTH * share for share in (0.09, 0.43, 0.16, 0.13, 0.19)]
    keys = ("time", "sentence", "emotion", "strength", "voice")
    rows = [
        [
            writer.text(writer.label(key), width, 8, bold=True)
            for key, width in zip(keys, widths)
        ]
    ]
    for segment, sentence in found:
        result = sentence["combined"]
        cues = (segment["voice"] or {}).get("cues", {})
        voice = [writer.label(result["agreement"])] + [
            writer.label(name)
            for name, cue in cues.items()
            if cue["status"] == "possible"
        ]
        quote = [writer.text(sentence["text"], widths[1], 9)]
        words = sentence["textEmotion"]["indicators"]
        if words:
            line = f"{writer.label('words')}: {'، '.join(words)}"
            quote.append(writer.text(line, widths[1], 7.5, color=GREY))
        emotion = [writer.text(writer.emotion(result["primary"]), widths[2], 9)]
        if result["secondary"]:
            second = writer.emotion(result["secondary"])
            emotion.append(writer.text(second, widths[2], 7.5, color=GREY))
        rows.append(
            [
                writer.text(clock(segment["startSec"]), widths[0], 9),
                quote,
                emotion,
                writer.text(
                    f"{result['intensity']} / {result['confidence']}", widths[3], 9
                ),
                [writer.text(part, widths[4], 8) for part in voice],
            ]
        )
    return writer.table(rows, widths)


def build_pdf(report):
    writer = Writer(report.language)
    label, text = writer.label, writer.text
    starts = {segment["id"]: segment["startSec"] for segment in report.segments}
    ai = report.report

    facts = [
        (label("file"), report.recording["fileName"]),
        (label("employee"), report.employeeName or "-"),
        (label("length"), clock(report.recording["durationSec"])),
        (label("channels"), label(report.channelMode or "mixed")),
    ]
    if report.course["satisfaction"] is not None:
        facts.append((label("satisfaction"), str(report.course["satisfaction"])))
    widths = [WIDTH * 0.3, WIDTH * 0.7]
    story = [
        text("SELAH", size=9, bold=True, color=GREY),
        text(label("title"), size=20, bold=True),
        Spacer(1, 8),
        writer.section("findings", label("findings_note")),
        writer.table(
            [
                [text(name, widths[0], color=GREY), text(value, widths[1])]
                for name, value in facts
            ],
            widths,
            header=False,
        ),
        text(label("satisfaction_note"), size=7.5, color=GREY),
        Spacer(1, 8),
    ]

    phases = report.course["phases"]
    if phases:
        width = WIDTH / len(phases)
        cells = [
            [
                text(label(p["part"]), width, 8, color=GREY, center=True),
                text(writer.emotion(p["emotion"]), width, 11, True, center=True),
                text(f"{p['intensity']}/100", width, 8, color=GREY, center=True),
            ]
            for p in phases
        ]
        story += [
            writer.heading("course"),
            Spacer(1, 3),
            writer.table([cells], [width] * len(phases)),
            Spacer(1, 8),
        ]
    story += [writer.heading("moments"), Spacer(1, 3), _moments(writer, report)]

    story += [
        writer.section("ai", label("ai_note", model=ai["model"])),
        writer.heading("summary"),
        text(ai["summary"][report.language]),
    ]
    for key in ("mainIssue", "complaints", "requests", "conclusions"):
        items = [ai[key]] if key == "mainIssue" else ai[key]
        block = [Spacer(1, 7), writer.heading(key)]
        for item in items:
            times = [clock(starts[i]) for i in item["segments"] if i in starts]
            block.append(text(f"• {item[report.language]}"))
            if times:
                block.append(text(" · ".join(times), size=7.5, color=GREY))
        if not items:
            block.append(text(label("none"), color=GREY))
        story.append(KeepTogether(block))

    def footer(canvas, document):
        line = text(f"SELAH · {label('page')} {document.page}", size=7.5, color=GREY)
        line.wrapOn(canvas, WIDTH, MARGIN)
        line.drawOn(canvas, MARGIN, 9 * mm)

    output = BytesIO()
    SimpleDocTemplate(
        output,
        pagesize=A4,
        leftMargin=MARGIN,
        rightMargin=MARGIN,
        topMargin=MARGIN,
        bottomMargin=MARGIN,
        title=label("title"),
        author="SELAH",
    ).build(story, onFirstPage=footer, onLaterPages=footer)
    return output.getvalue()
