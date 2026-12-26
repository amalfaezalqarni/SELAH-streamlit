"""SELAH in Streamlit. Start it with: streamlit run streamlit_app.py"""

import json
from html import escape

import streamlit as st

from selah_streamlit import ui
from selah_streamlit.api import COOKIE, Api, ApiError
from selah_streamlit.pages import call, common, samples, supervisor
from selah_streamlit.runtime import Runtime
from selah_streamlit.words import bi, is_arabic, role_name

SUPERVISOR_PAGES = {
    "dashboard": ("Dashboard", "لوحة المعلومات", "dashboard"),
    "calls": ("Calls", "المكالمات", "headphones"),
    "upload": ("Audio Upload", "رفع التسجيلات", "cloud_upload"),
    "coaching": ("QA & Coaching", "الجودة والتدريب", "checklist"),
    "knowledge": ("Knowledge Base", "قاعدة المعرفة", "menu_book"),
    "reports": ("Reports", "التقارير", "bar_chart"),
    "agents": ("Agents", "الموظفون", "group"),
    "settings": ("Settings", "الإعدادات", "settings"),
}
EMPLOYEE_PAGES = {
    "calls": ("My calls", "مكالماتي", "cloud_upload"),
    "settings": ("Settings", "الإعدادات", "settings"),
}

# Times in a call play the recording from there.
SEEK = """<script>
if (!window.selahSeek) {
  window.selahSeek = true;
  const seek = (event) => {
    const time = event.target.closest?.("[data-seek]");
    const audio = document.querySelector("audio");
    if (!time || !audio || (event.key && event.key !== "Enter")) return;
    event.preventDefault();
    audio.currentTime = Number(time.dataset.seek);
    audio.play();
  };
  document.addEventListener("click", seek);
  document.addEventListener("keydown", seek);
}
</script>"""


@st.cache_resource(show_spinner=False)
def start_runtime() -> Runtime:
    return Runtime()


def get_runtime() -> Runtime:
    try:
        with st.spinner("Starting SELAH... · جار تشغيل سلاه..."):
            return start_runtime()
    except RuntimeError as err:
        if str(err) == "already running":
            st.error(
                "SELAH is already open in another window on this computer. "
                "Use that one, or close it and reload this page."
            )
        else:
            st.error(str(err))
        st.stop()


def set_cookie(token: str | None) -> None:
    """Keeps the person signed in when the page is reloaded."""
    age = 60 * 60 * 12 if token else 0
    cookie = f"{COOKIE}={token or ''}; Path=/; Max-Age={age}; SameSite=Strict"
    st.html(
        f"<script>document.cookie = {json.dumps(cookie)};</script>",
        unsafe_allow_javascript=True,
    )


def sign_out() -> None:
    ui.attempt(lambda: ui.api().send("POST", "/auth/logout"))
    language = st.session_state.lang
    st.session_state.clear()
    st.session_state.lang = language
    st.session_state.signed_out = True


@st.fragment(run_every=2)
def download_progress(runtime: Runtime, phase: str) -> None:
    if runtime.phase != phase:
        st.rerun(scope="app")
    if phase == "downloading" and runtime.total_bytes:
        done, total = runtime.done_bytes / 1e9, runtime.total_bytes / 1e9
        step = bi("downloading", "يجري تنزيل")
        if runtime.unpacking:
            step = bi("unpacking", "يجري فك ضغط")
        st.progress(
            min(done / total, 1.0),
            bi(
                f"First start: {step} the AI models, {done:.2f} of {total:.2f} GB. You can look around and upload calls now; the analysis starts when this is finished.",
                f"أول تشغيل: {step} نماذج الذكاء الاصطناعي، {done:.2f} من {total:.2f} غيغابايت. يمكنك التصفح ورفع المكالمات الآن، ويبدأ التحليل عند الانتهاء.",
            ),
        )
    elif phase != "ready":
        st.caption(bi("Starting the analysis...", "جار تشغيل التحليل..."))


def model_state(runtime: Runtime) -> None:
    if runtime.unsupported:
        ui.note(runtime.unsupported)
    elif runtime.error:
        problem = bi(
            "The analysis is not ready yet. Check the internet connection and try again; the download continues where it stopped.",
            "التحليل غير جاهز بعد. تحقق من الاتصال بالإنترنت ثم حاول مرة أخرى، وسيكمل التنزيل من حيث توقف.",
        )
        ui.note(f"{problem} ({runtime.error})")
        st.button(bi("Try again", "حاول مرة أخرى"), on_click=runtime.start_analysis)
    elif (phase := runtime.phase) != "ready":
        download_progress(runtime, phase)
    if missing := runtime.missing_memory_gb():
        ui.note(
            bi(
                f"This computer is short of memory: about {missing:.1f} GB more should be free. The analysis will be very slow until you close other programs or browser tabs.",
                f"ذاكرة الجهاز لا تكفي حاليا: يلزم توفير نحو {missing:.1f} غيغابايت إضافية. سيكون التحليل بطيئا جدا حتى تغلق برامج أو تبويبات أخرى.",
            )
        )


def sidebar(user: dict, pages: dict, active: str) -> None:
    with st.sidebar:
        st.html(ui.BRAND)
        st.html(f'<div class="nav-label">{bi("Workspace", "مساحة العمل")}</div>')
        for key, (english, arabic, icon) in pages.items():
            st.button(
                bi(english, arabic),
                icon=f":material/{icon}:",
                type="primary" if key == active else "secondary",
                key=f"nav-{key}",
                on_click=ui.go,
                args=(key,),
            )
        initials = "".join(word[0] for word in user["displayName"].split()[:2])
        st.html(
            f'<div class="who"><div class="avatar">{escape(initials.upper())}</div><div>'
            f"{escape(user['displayName'])}<br><small>{role_name(user['role'])}</small></div></div>"
        )
        common.language_button(st)
        st.button(
            bi("Sign out", "تسجيل الخروج"),
            icon=":material/logout:",
            key="sign-out",
            on_click=sign_out,
        )


def show_page(page: str, call_id: str | None, user: dict) -> None:
    if page == "settings":
        common.settings()
        return
    if page == "calls" and call_id:
        call.show(call_id, user)
        return
    recordings = ui.api().get("/recordings")
    if user["role"] != "supervisor":
        common.my_calls(recordings)
        return
    analysed = any(r["stage"] == "done" for r in recordings)
    match page:
        case "dashboard":
            if analysed:
                supervisor.dashboard()
            else:
                samples.dashboard()
        case "calls":
            if recordings:
                supervisor.calls(recordings)
            else:
                samples.calls()
        case "upload":
            common.uploads(recordings, samples.RECORDINGS)
        case "coaching":
            samples.coaching()
        case "knowledge":
            samples.knowledge()
        case "reports":
            if analysed:
                supervisor.reports(recordings)
            else:
                samples.reports()
        case "agents":
            if analysed:
                supervisor.agents()
            else:
                samples.agents()
            supervisor.accounts(user)


def main() -> None:
    state = st.session_state
    query = st.query_params
    state.setdefault("lang", "ar" if query.get("lang") == "ar" else "en")
    st.set_page_config("SELAH", ":material/headphones:", layout="wide")
    ui.add_style()
    runtime = get_runtime()

    if "api" not in state:
        # After signing out, the browser may still send the old cookie.
        token = None if state.get("signed_out") else st.context.cookies.get(COOKIE)
        state.api = Api(runtime.api_url, token)
        state.saved_token = token
        state.page = query.get("page")
        state.call = query.get("call")
    if state.get("signed_out") and not state.api.token:
        set_cookie(None)

    query.from_dict({"lang": "ar"} if is_arabic() else {})
    try:
        user = state.api.get("/auth/me")
    except ApiError as err:
        if err.status != 401:
            raise
        state.api.token = None
        common.login()
        return
    if state.saved_token != state.api.token:
        set_cookie(state.api.token)
        state.saved_token = state.api.token

    pages = SUPERVISOR_PAGES if user["role"] == "supervisor" else EMPLOYEE_PAGES
    if state.get("page") not in pages:
        state.page = next(iter(pages))
    query["page"] = state.page
    if state.page == "calls" and state.get("call"):
        query["call"] = state.call
    sidebar(user, pages, state.page)
    model_state(runtime)
    show_page(state.page, state.get("call"), user)
    st.html(SEEK, unsafe_allow_javascript=True)
    for message, icon in state.pop("toasts", []):
        st.toast(message, icon=icon)


try:
    main()
except ApiError as error:
    st.error(
        bi(
            f"SELAH ran into a problem: {error} Please reload the page.",
            f"واجه سلاه مشكلة: {error} يرجى إعادة تحميل الصفحة.",
        )
    )
