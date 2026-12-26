"""Everything the interface says, in English and Arabic."""

from datetime import datetime
from zoneinfo import ZoneInfo

import streamlit as st

EMOTIONS = {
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
POSITIVE = {"Happiness", "Satisfaction", "Joy", "Gratitude", "Relief"}
NEUTRAL = {"Neutrality", "Confusion"}
TONE_COLOR = {"positive": "#36b878", "neutral": "#7a8795", "negative": "#e34d59"}
TONE_BADGE = {"positive": "green", "neutral": "gray", "negative": "red"}

CATEGORIES = {
    "technical_fault": ("Technical fault", "عطل فني"),
    "billing": ("Billing", "الفواتير"),
    "delay": ("Delay", "تأخير"),
    "repeated_contact": ("Repeated contact", "تكرار التواصل"),
    "staff_behaviour": ("Staff behaviour", "تعامل الموظف"),
    "product_quality": ("Product quality", "جودة المنتج"),
    "cancellation_or_refund": ("Cancellation or refund", "إلغاء أو استرداد"),
    "information_request": ("Question", "استفسار"),
    "other": ("Other", "أخرى"),
}

ROLES = {
    "customer": ("Customer", "العميل"),
    "employee": ("Employee", "الموظف"),
    "unknown": ("Unknown", "غير معروف"),
    "supervisor": ("Supervisor", "المشرف"),
}

# Messages the server sends, in Arabic.
SERVER_AR = {
    "The username or password is wrong.": "اسم المستخدم أو كلمة المرور غير صحيحة.",
    "Too many attempts. Please wait 15 minutes and try again.": "محاولات كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى.",
    "Please upload WAV, MP3, or M4A audio.": "يرجى رفع ملف صوتي بصيغة WAV أو MP3 أو M4A.",
    "This file is too large.": "حجم الملف كبير جدا.",
    "This file could not be read as audio. It may be damaged or incomplete.": "تعذرت قراءة الملف كصوت. قد يكون تالفا أو غير مكتمل.",
    "No speech was found in this recording.": "لم يتم العثور على كلام في هذا التسجيل.",
    "No words were heard in this recording.": "لم تسمع أي كلمات في هذا التسجيل.",
    "Only a supervisor can delete an analysed recording.": "لا يمكن حذف تسجيل تم تحليله إلا من قبل المشرف.",
    "This username is already taken.": "اسم المستخدم مستخدم بالفعل.",
    "The password needs at least 10 characters.": "يجب أن تتكون كلمة المرور من 10 أحرف على الأقل.",
    "This recording is already being processed.": "هذا التسجيل قيد المعالجة بالفعل.",
    "Enter a name, username and password.": "أدخل الاسم واسم المستخدم وكلمة المرور.",
    "The first account already exists.": "الحساب الأول موجود بالفعل.",
    "The SELAH server does not answer.": "خادم سلاه لا يستجيب.",
    "Something went wrong on the server.": "حدث خطأ في الخادم.",
}
MONTHS_AR = (
    "يناير فبراير مارس أبريل مايو يونيو يوليو أغسطس سبتمبر أكتوبر نوفمبر ديسمبر".split()
)


def is_arabic() -> bool:
    return st.session_state.get("lang") == "ar"


def bi(en: str, ar: str) -> str:
    return ar if is_arabic() else en


def server_text(message: str) -> str:
    return SERVER_AR.get(message, message) if is_arabic() else message


def emotion_name(emotion: str) -> str:
    return bi(emotion, EMOTIONS[emotion])


def tone_of(emotion: str) -> str:
    if emotion in POSITIVE:
        return "positive"
    return "neutral" if emotion in NEUTRAL else "negative"


def category_name(category: str) -> str:
    return bi(*CATEGORIES[category])


def role_name(role: str) -> str:
    return bi(*ROLES[role])


def clock(seconds: float | None) -> str:
    whole = max(0, int(seconds or 0))
    return f"{whole // 60:02d}:{whole % 60:02d}"


def _local(iso: str) -> datetime:
    moment = datetime.fromisoformat(iso)
    try:
        return moment.astimezone(ZoneInfo(st.context.timezone))
    except (KeyError, ValueError, TypeError, OSError):
        return moment.astimezone()


def date_text(iso: str) -> str:
    d = _local(iso)
    if is_arabic():
        half = "ص" if d.hour < 12 else "م"
        return f"{d.day} {MONTHS_AR[d.month - 1]} {d.year}، {d:%I:%M} {half}"
    return f"{d:%b} {d.day}, {d.year}, {d:%I:%M %p}"


def progress(recording: dict) -> tuple[str, str]:
    """What a recording is waiting for or doing, and the colour of its badge."""
    status, stage = recording["status"], recording["stage"]
    if status == "Uploaded":
        return bi("Ready to start", "جاهز للبدء"), "orange"
    if status == "Failed":
        return bi("Failed", "فشل"), "red"
    if status == "Processed":
        if stage == "done":
            return bi("Analysed", "تم التحليل"), "green"
        if stage == "speakers":
            return bi("Choose the customer", "حدد العميل"), "orange"
        return bi("Analysis stopped", "توقف التحليل"), "orange"
    if stage == "transcribing" and recording["chunksTotal"]:
        count = f"{recording['chunksDone']} / {recording['chunksTotal']}"
        return bi(f"Transcribing {count}", f"تفريغ النص {count}"), "blue"
    steps = {
        "transcribing": (
            "Waiting or finding speakers",
            "في الانتظار أو تحديد المتحدثين",
        ),
        "speakers": ("Identifying speakers", "تحديد المتحدثين"),
        "voice": ("Analysing the voice", "تحليل الصوت"),
        "text": ("Analysing the words", "تحليل الكلمات"),
        "report": ("Writing the report", "كتابة التقرير"),
        "done": ("Finishing", "الإنهاء"),
    }
    return bi(*steps[stage]), "blue"


def note_text(recording: dict) -> str | None:
    if recording["status"] == "Processed" and recording["stage"] == "speakers":
        return bi(
            "It is not clear from the conversation who the customer is. Choose the customer under Speakers to continue with the emotion analysis.",
            "لم يتضح من المحادثة من هو العميل. حدد العميل ضمن المتحدثين لمتابعة تحليل المشاعر.",
        )
    note = recording["analysisNote"]
    if note and note.startswith("The voice was not analysed") and is_arabic():
        return "لم يتم تحليل الصوت، لذلك تعتمد المشاعر على الكلمات فقط."
    message = recording["errorMessage"] or note
    return server_text(message) if message else None


def can_start(recording: dict) -> bool:
    return recording["status"] in ("Uploaded", "Failed") or (
        recording["status"] == "Processed"
        and recording["stage"] not in ("done", "speakers")
    )
