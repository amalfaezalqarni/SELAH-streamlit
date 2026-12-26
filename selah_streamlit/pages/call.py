"""One analysed call: transcript, report, emotions and speakers."""

import json
import re
from html import escape

import altair as alt
import streamlit as st

from .. import ui
from ..api import ApiError
from ..words import (
    TONE_BADGE,
    TONE_COLOR,
    bi,
    can_start,
    category_name,
    clock,
    date_text,
    emotion_name,
    is_arabic,
    role_name,
    server_text,
    tone_of,
)

AGREEMENT = {
    "agrees": ("Voice agrees with the words", "الصوت يتفق مع الكلمات"),
    "conflicts": ("Voice and words disagree", "الصوت والكلمات متعارضان"),
    "no_voice_signal": ("No clear signal in the voice", "لا توجد إشارة واضحة في الصوت"),
    "voice_missing": ("Voice not analysed here", "لم يتم تحليل الصوت هنا"),
}
VOICE = {
    "happy": ("happy", "سعيد"),
    "sad": ("sad", "حزين"),
    "angry": ("angry", "غاضب"),
    "neutral": ("neutral", "محايد"),
    "fearful": ("fearful", "خائف"),
    "disgusted": ("disgusted", "مشمئز"),
    "surprised": ("surprised", "متفاجئ"),
    "unknown": ("No clear emotion", "غير واضح"),
}
CUES = {
    "shouting": ("Shouting", "صراخ"),
    "crying": ("Crying", "بكاء"),
    "trembling": ("Trembling voice", "ارتجاف الصوت"),
}
CUE_STATUS = {
    "possible": ("possible", "محتمل"),
    "not_detected": ("not detected", "لم يرصد"),
    "unclear": ("unclear", "غير واضح"),
}
PARTS = {
    "start": ("Start", "البداية"),
    "middle": ("Middle", "المنتصف"),
    "end": ("End", "النهاية"),
}


def _time(seconds: float) -> str:
    """A time that plays the recording from there."""
    return f'<span class="time" role="button" tabindex="0" data-seek="{seconds}">{clock(seconds)}</span>'


def _marked(sentence: dict) -> str:
    """The sentence with the words that carry emotion highlighted."""

    def plain(text: str) -> str:
        return re.sub(r"[\W_]", "", text)

    carrying = {
        plain(word)
        for phrase in sentence["textEmotion"]["indicators"]
        for word in phrase.split()
    }
    return "".join(
        f"<mark>{escape(word)}</mark>"
        if plain(word) and plain(word) in carrying
        else escape(word)
        for word in re.split(r"(\s+)", sentence["text"])
    )


def _numbers(emotion: dict) -> str:
    return (
        f"{bi('intensity', 'الشدة')} {emotion['intensity']} · "
        f"{bi('confidence', 'الثقة')} {emotion['confidence']}"
    )


def _names(emotion: dict) -> str:
    second = emotion["secondary"]
    return emotion_name(emotion["primary"]) + (
        f" + {emotion_name(second)}" if second else ""
    )


def _voice_text(voice: dict | None) -> str:
    if voice is None:
        text = bi(
            "Not measured: too short, or the other person was talking too.",
            "لم يتم القياس: المقطع قصير أو كان الطرف الآخر يتحدث أيضا.",
        )
        return f"<p>{text}</p>"
    model, relative = voice["model"], voice["relative"]
    lines = [
        f"<b>{bi(*VOICE[model['label']])}</b> · {bi('model score', 'درجة النموذج')} "
        + str(round(model["confidence"] * 100))
    ]
    if relative:
        parts = [f'<span dir="ltr">{relative["levelDb"]:+.0f} dB</span>']
        if relative["pitchSemitones"] is not None:
            parts.append(
                f"{bi('pitch', 'النغمة')} "
                f'<span dir="ltr">{relative["pitchSemitones"]:+.1f}</span>'
            )
        if relative["rateRatio"] is not None:
            parts.append(f"{bi('speed', 'السرعة')} {relative['rateRatio']:.0%}")
        parts.append(f"{bi('pauses', 'الوقفات')} {voice['prosody']['pauseShare']:.0%}")
        usual = bi(
            "Compared with this customer’s usual voice", "مقارنة بصوت العميل المعتاد"
        )
        lines.append(f"{usual}: {', '.join(parts)}")
    lines.append(
        " · ".join(
            f"{bi(*name)}: {bi(*CUE_STATUS[voice['cues'][cue]['status']])}"
            for cue, name in CUES.items()
        )
    )
    return "".join(f"<p>{line}</p>" for line in lines)


def _details(sentence: dict, voice: dict | None) -> str:
    text, combined = sentence["textEmotion"], sentence["combined"]
    extra = ""
    if text["sarcasm"]:
        extra += f"<p>{bi('Read as sarcasm.', 'فهمت الجملة على أنها سخرية.')}</p>"
    if text["negation"]:
        denied = bi(
            "Contains a denied feeling or event.", "تحتوي على نفي لشعور أو حدث."
        )
        extra += f"<p>{denied}</p>"
    before, after = text["confidence"], combined["confidence"]
    change = bi(
        f"Confidence {before} → {after}.", f"الثقة: كانت {before} وأصبحت {after}."
    )
    return f"""<div class="why">
      <div><h4>{bi("From the words (Qwen3)", "من الكلمات (Qwen3)")}</h4>
        <p><b>{_names(text)}</b> · {_numbers(text)}</p>
        <p dir="ltr">{escape(text["evidence"])}</p>{extra}</div>
      <div><h4>{bi("From the voice, this part of the call", "من الصوت، في هذا الجزء من المكالمة")}</h4>
        {_voice_text(voice)}</div>
      <div><h4>{bi("Together", "معا")}</h4>
        <p>{bi(*AGREEMENT[combined["agreement"]])}. {change}</p></div>
    </div>"""


def _sentence(sentence: dict, voice: dict | None) -> str:
    combined = sentence["combined"]
    tone = tone_of(combined["primary"])
    second = combined["secondary"]
    tags = [ui.badge(emotion_name(combined["primary"]), TONE_BADGE[tone])]
    if second:
        tags.append(ui.badge(emotion_name(second), "gray"))
    tags.append(f"<span>{bi('Intensity', 'الشدة')} {combined['intensity']}</span>")
    tags.append(f"<span>{bi('Confidence', 'الثقة')} {combined['confidence']}</span>")
    if combined["needsReview"]:
        tags.append(f'<span class="review">{bi("Please check", "يحتاج مراجعة")}</span>')
    direction = "rtl" if is_arabic() else "ltr"
    return (
        f'<details class="sentence"><summary class="bubble" style="border-inline-start-color:{TONE_COLOR[tone]}">'
        f'{_marked(sentence)}<div class="tags" dir="{direction}">{"".join(tags)}</div></summary>'
        f"{_details(sentence, voice)}</details>"
    )


def _segment(segment: dict) -> str:
    role = segment["role"]
    name = role_name(role)
    # Both Arabic words start with the article; the letter after it differs.
    initial = "?" if role == "unknown" else name.removeprefix("ال")[0]
    if role == "unknown" and segment["speaker"] is not None:
        name += f" ({segment['speaker'] + 1})"
    if segment["overlap"]:
        name += " " + ui.badge(bi("Both talking", "حديث متداخل"), "orange")
    body = "".join(_sentence(s, segment["voice"]) for s in segment["sentences"]) or (
        f'<div class="bubble">{escape(segment["text"])}</div>'
    )
    return (
        f'<div class="msg {"agent" if role == "employee" else ""}"><div class="msg-avatar">{initial}</div>'
        f'<div><div class="msg-top"><strong>{name}</strong>{_time(segment["startSec"])}</div>{body}</div></div>'
    )


def _transcript(data: dict) -> None:
    search = st.text_input(
        bi("Search in transcript...", "ابحث في النص..."),
        placeholder=bi("Search in transcript...", "ابحث في النص..."),
        label_visibility="collapsed",
        icon=":material/search:",
        key="transcript_search",
    )
    if not data["segments"]:
        text = bi(
            "The transcript appears here once the analysis has started.",
            "سيظهر النص هنا بعد بدء التحليل.",
        )
        st.html(f'<p class="empty">{text}</p>')
        return
    found = [s for s in data["segments"] if search.strip() in s["text"]]
    with st.container(height=640, border=False):
        st.html("".join(map(_segment, found)))


def _pdf_buttons(call_id: str) -> None:
    left, right, _ = st.columns([1, 1, 1.6])
    for column, code, label in (
        (left, "ar", "PDF عربي"),
        (right, "en", "PDF English"),
    ):
        pdf_button(column, call_id, code, label)


def pdf_button(column, call_id: str, code: str, label: str) -> None:
    client = ui.api()
    column.download_button(
        label,
        # Made only when someone clicks.
        data=lambda: client.file(f"/recordings/{call_id}/report.pdf", lang=code),
        file_name=f"selah-report-{call_id[:8]}-{code}.pdf",
        mime="application/pdf",
        icon=":material/download:",
        key=f"pdf-{code}-{call_id}",
        on_click="ignore",
        width="stretch",
    )


def _section(title: str, body: str) -> str:
    return f'<div class="section"><h3>{title}</h3>{body}</div>'


def _findings(data: dict) -> str:
    spoken = [
        (segment, sentence)
        for segment in data["segments"]
        for sentence in segment["sentences"]
        if sentence["combined"]["primary"] != "Neutrality"
    ]
    strongest = sorted(spoken, key=lambda s: -s[1]["combined"]["intensity"])[:6]
    strongest.sort(key=lambda s: s[0]["startSec"])
    quotes = (
        "".join(
            f'<div class="excerpt"><div dir="rtl">{_marked(sentence)}</div><small>{_time(segment["startSec"])} '
            f"{_names(sentence['combined'])} · {_numbers(sentence['combined'])} · "
            f"{bi(*AGREEMENT[sentence['combined']['agreement']])}</small></div>"
            for segment, sentence in strongest
        )
        or f"<p>{bi('No emotional sentences found.', 'لا توجد جمل تحمل مشاعر.')}</p>"
    )
    turns = "".join(
        f"<li>{_time(turn['startSec'])} "
        + bi(
            f"{turn['from']} changed to {turn['to']}",
            f"من {emotion_name(turn['from'])} إلى {emotion_name(turn['to'])}",
        )
        + "</li>"
        for turn in data["course"]["turns"]
    )
    no_turns = bi(
        "No change between a good and a bad tone.", "لا يوجد تغير بين نبرة جيدة وسلبية."
    )
    signs = "".join(
        f"<li>{_time(segment['startSec'])} {bi(*name)} ({bi(*CUE_STATUS['possible'])})</li>"
        for segment in data["segments"]
        if segment["voice"]
        for cue, name in CUES.items()
        if segment["voice"]["cues"][cue]["status"] == "possible"
    )
    no_signs = bi(
        "No shouting, crying or trembling was detected.",
        "لم يتم رصد صراخ أو بكاء أو ارتجاف.",
    )
    hint = bi(
        "Measured from the recording or quoted from the transcript. Emotion labels are model predictions about single sentences.",
        "مقاسة من التسجيل أو منقولة من النص. تصنيفات المشاعر توقعات من النموذج لجمل مفردة.",
    )
    return (
        f'<section class="block"><h2>{bi("Findings", "النتائج المرصودة")}</h2><p class="hint">{hint}</p>'
        + _section(bi("Strongest customer sentences", "أقوى جمل العميل"), quotes)
        + _section(
            bi("Emotional changes", "التغيرات في المشاعر"),
            f"<ul>{turns}</ul>" if turns else f"<p>{no_turns}</p>",
        )
        + _section(
            bi("Signs in the voice", "مؤشرات في الصوت"),
            f"<ul>{signs}</ul>" if signs else f"<p>{no_signs}</p>",
        )
        + "</section>"
    )


def _interpretation(data: dict) -> str:
    report = data["report"]
    lang = "ar" if is_arabic() else "en"
    starts = {segment["id"]: segment["startSec"] for segment in data["segments"]}

    def statement(item: dict) -> str:
        times = " ".join(_time(starts[id]) for id in item["segments"] if id in starts)
        return f"<li>{escape(item[lang])} {times}</li>"

    def listing(title: str, items: list[dict]) -> str:
        rows = "".join(map(statement, items))
        none = bi("None found.", "لا يوجد.")
        return _section(title, f"<ul>{rows}</ul>" if rows else f"<p>{none}</p>")

    model = escape(report["model"])
    hint = bi(
        f"Written by {model}. Check it against the call before acting on it. Times open the supporting part.",
        f"كتبه {model}. راجعه مع المكالمة قبل اتخاذ أي إجراء. الأوقات تفتح الموضع الداعم.",
    )
    issue = f"{bi('Main issue', 'المشكلة الرئيسية')} {ui.badge(category_name(report['category']), 'blue')}"
    return (
        f'<section class="block ai"><h2>{bi("AI interpretation", "تفسير الذكاء الاصطناعي")}</h2><p class="hint">{hint}</p>'
        + _section(bi("Summary", "الملخص"), f"<p>{escape(report['summary'][lang])}</p>")
        + _section(issue, f"<ul>{statement(report['mainIssue'])}</ul>")
        + listing(bi("Complaints", "الشكاوى"), report["complaints"])
        + listing(bi("Requests", "الطلبات"), report["requests"])
        + listing(bi("Conclusions", "الاستنتاجات"), report["conclusions"])
        + "</section>"
    )


def _report(data: dict) -> None:
    if not data["report"]:
        text = (
            bi(
                "The report is ready. Your supervisor has not shared it with you.",
                "التقرير جاهز، لكن المشرف لم يشاركه معك.",
            )
            if data["reportStatus"] == "not_shared"
            else bi(
                "The report appears here when the analysis is finished.",
                "سيظهر التقرير هنا بعد انتهاء التحليل.",
            )
        )
        st.html(f'<p class="empty">{text}</p>')
        return
    _pdf_buttons(data["recording"]["id"])
    st.html(_findings(data) + _interpretation(data))


def _info(data: dict) -> None:
    recording, timings = data["recording"], data["timings"]
    steps = {
        "transcribing": ("Speakers and transcript", "المتحدثون والنص"),
        "voice": ("Voice", "الصوت"),
        "text": ("Words", "الكلمات"),
        "report": ("Report", "التقرير"),
    }
    facts = [
        (bi("Date & Time", "التاريخ والوقت"), date_text(recording["createdAt"])),
        (bi("Duration", "المدة"), clock(recording["durationSec"])),
        (bi("Employee", "الموظف"), data["employeeName"] or "–"),
        (bi("Speech model", "نموذج التفريغ"), recording["engine"] or "–"),
        (
            bi("Total processing time", "إجمالي وقت المعالجة"),
            clock(sum(timings.values())),
        ),
        *((bi(*name), clock(timings[s])) for s, name in steps.items() if s in timings),
    ]
    st.html(ui.facts(facts))


def _player(call_id: str, file_name: str) -> None:
    with ui.card_box("player", bi("Call Recording", "تسجيل المكالمة")):
        loaded = st.session_state.get("audio")
        if not loaded or loaded[0] != call_id:
            loaded = (call_id, ui.api().file(f"/recordings/{call_id}/audio"))
            st.session_state.audio = loaded
        kinds = {"mp3": "audio/mpeg", "m4a": "audio/mp4"}
        kind = kinds.get(file_name.rsplit(".", 1)[-1].lower(), "audio/wav")
        st.audio(loaded[1], format=kind)


def _overview(data: dict) -> None:
    course = data["course"]
    points = []
    for segment in data["segments"]:
        for sentence in segment["sentences"]:
            combined = sentence["combined"]
            tone = tone_of(combined["primary"])
            sign = -1 if tone == "negative" else 1
            points.append(
                {
                    "order": len(points),
                    "time": clock(segment["startSec"]),
                    "value": sign * combined["intensity"],
                    "color": TONE_COLOR[tone],
                    "emotion": emotion_name(combined["primary"]),
                    "intensity": combined["intensity"],
                    "text": sentence["text"],
                }
            )
    if not points:
        return
    with ui.card_box(
        "emotion", bi("Customer emotion through the call", "مشاعر العميل خلال المكالمة")
    ):
        st.html(
            '<div class="phases">'
            + "".join(
                f"<div><small>{bi(*PARTS[phase['part']])}</small>"
                f'<strong style="color:{TONE_COLOR[tone_of(phase["emotion"])]}">{emotion_name(phase["emotion"])}</strong></div>'
                for phase in course["phases"]
            )
            + "</div>"
        )
        bars = (
            alt.Chart(alt.Data(values=points))
            .mark_bar(cornerRadius=2, width={"band": 0.7})
            .encode(
                x=alt.X(
                    "order:O",
                    title=None,
                    axis=alt.Axis(
                        labelExpr=f"{json.dumps([p['time'] for p in points])}[datum.value]",
                        labelOverlap=True,
                        labelAngle=0,
                        ticks=False,
                        domain=False,
                    ),
                ),
                y=alt.Y(
                    "value:Q",
                    title=None,
                    scale=alt.Scale(domain=[-100, 100]),
                    axis=alt.Axis(
                        values=[-100, 0, 100], format="s", labelExpr="abs(datum.value)"
                    ),
                ),
                color=alt.Color("color:N", scale=None),
                tooltip=[
                    alt.Tooltip("time:N", title=bi("Time", "الوقت")),
                    alt.Tooltip("emotion:N", title=bi("Emotion", "الشعور")),
                    alt.Tooltip("intensity:Q", title=bi("Intensity", "الشدة")),
                    alt.Tooltip("text:N", title=bi("Sentence", "الجملة")),
                ],
            )
            .properties(height=150, background="transparent")
        )
        st.altair_chart(bars, width="stretch")
        hint = bi(
            "Up is a good or neutral tone, down is a bad one. Height is intensity.",
            "الأعلى نبرة جيدة أو محايدة، والأسفل نبرة سلبية. الارتفاع يمثل الشدة.",
        )
        body = f'<p class="hint">{hint}</p>'
        if course["satisfaction"] is not None:
            label = bi("Satisfaction indicator", "مؤشر الرضا")
            meaning = bi(
                "50 is neutral. Estimated from the last third of the customer’s sentences, not a survey.",
                "50 تعني محايد. تقدير من الثلث الأخير من جمل العميل وليس استبيانا.",
            )
            body += f'<p class="hint"><b>{label}: {course["satisfaction"]} / 100.</b> {meaning}</p>'
        st.html(body)


def _speakers(data: dict, user: dict) -> None:
    speakers = data["speakers"]
    if not speakers:
        return
    recording = data["recording"]
    call_id = recording["id"]
    can_edit = recording["status"] == "Processed"
    with ui.card_box("speakers", bi("Speakers", "المتحدثون")):
        roles = []
        for speaker in speakers:
            number = speaker["id"] + 1
            facts = clock(speaker["speechSec"])
            if speaker["role"] != "unknown" and speaker["source"] == "words":
                facts += (
                    f" · {bi('certainty', 'درجة التأكد')} {speaker['confidence']:.0%}"
                )
            first = next(
                (s["text"] for s in data["segments"] if s["speaker"] == speaker["id"]),
                "",
            )
            left, right = st.columns([1.5, 1], vertical_alignment="center")
            left.html(
                f'<strong>{bi("Speaker", "المتحدث")} {number}</strong><div class="hint">{facts}</div>'
                f'<div class="quote" dir="rtl">{escape(first)}</div>'
            )
            options = ["customer", "employee", "unknown"]
            roles.append(
                right.selectbox(
                    f"{bi('Role of speaker', 'دور المتحدث')} {number}",
                    options,
                    index=options.index(speaker["role"]),
                    format_func=role_name,
                    disabled=not can_edit,
                    label_visibility="collapsed",
                    # Starts again when a change is saved or the language is switched.
                    key=f"role-{call_id}-{speaker['id']}-{speaker['role']}-{is_arabic()}",
                )
            )
        if can_edit and roles != [speaker["role"] for speaker in speakers]:
            if recording["stage"] == "done":
                text = bi(
                    "Saving replaces the current emotion analysis and report.",
                    "الحفظ يستبدل تحليل المشاعر والتقرير الحاليين.",
                )
                st.html(f'<p class="hint">{text}</p>')
            if st.button(
                bi("Save and analyse", "حفظ وتحليل"),
                type="primary",
                disabled="customer" not in roles,
            ):
                ui.attempt(
                    lambda: ui.api().send(
                        "PUT", f"/recordings/{call_id}/speakers", {"roles": roles}
                    )
                )
                st.rerun()
        if user["role"] == "supervisor" and data["channelMode"]:
            text = (
                bi(
                    "Each person was recorded on their own channel.",
                    "كل متحدث مسجل في قناة مستقلة.",
                )
                if data["channelMode"] == "separate"
                else bi(
                    "Both people share one track, so they were told apart by voice.",
                    "المتحدثان في مسار واحد، وتم التمييز بينهما بالصوت.",
                )
            )
            st.html(f'<p class="hint">{text}</p>')


def show(call_id: str, user: dict) -> None:
    try:
        data = ui.api().get(f"/recordings/{call_id}/analysis")
    except ApiError as err:
        if err.status == 401:
            raise
        st.html(
            f'<div class="card"><p class="empty">{escape(server_text(str(err)))}</p></div>'
        )
        return
    recording = data["recording"]
    ui.watch([recording])

    head, action, download = st.columns([5, 1.3, 0.9], vertical_alignment="center")
    meta = [date_text(recording["createdAt"])]
    if recording["durationSec"] is not None:
        meta.append(clock(recording["durationSec"]))
    if data["employeeName"]:
        meta.append(escape(data["employeeName"]))
    head.html(
        f'<h1 class="page-title"><bdi>{escape(recording["fileName"])}</bdi></h1>'
        f'<div class="meta">{" • ".join(meta)} {ui.state_badge(recording)}</div>'
    )
    if can_start(recording) and action.button(
        bi("Start analysis", "ابدأ التحليل")
        if recording["status"] == "Uploaded"
        else bi("Try again", "حاول مرة أخرى"),
        type="primary",
        width="stretch",
    ):
        ui.attempt(lambda: ui.api().send("POST", f"/recordings/{call_id}/analyze"))
        st.rerun()
    download.download_button(
        "JSON",
        json.dumps(data, ensure_ascii=False, indent=2),
        file_name=f"selah-analysis-{call_id[:8]}.json",
        mime="application/json",
        icon=":material/download:",
        on_click="ignore",
        width="stretch",
    )
    ui.recording_note(recording)

    main, side = st.columns([1.75, 1])
    names = {
        "transcript": bi("Transcript", "النص"),
        "report": bi("Final report", "التقرير النهائي"),
        "info": bi("Call Info", "معلومات المكالمة"),
    }
    with main, ui.card_box("analysis"):
        tabs = st.tabs(
            list(names.values()),
            default=names[st.session_state.get("call_tab") or "transcript"],
        )
        with tabs[0]:
            _transcript(data)
        with tabs[1]:
            _report(data)
        with tabs[2]:
            _info(data)
    with side:
        _player(call_id, recording["fileName"])
        _overview(data)
        _speakers(data, user)
