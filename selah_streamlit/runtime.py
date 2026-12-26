"""Starts the programs behind SELAH and keeps track of the first download.

One Runtime exists per Streamlit process; every browser tab shares it.
"""

import json
import os
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import imageio_ffmpeg
import nodejs_wheel
import psutil
import requests

from . import parts
from .parts import ROOT

DATA = ROOT / ".data"
LOGS = DATA / "logs"
GUARD = Path(__file__).with_name("guard.py")
#: With more memory than this, Qwen3 gets settings that are faster but take twice
#: as much. A computer sold with 8 GB reports a little less.
SMALL_MEMORY_GB = 12
#: What Qwen3 needs then. With less, it reads its file from disk for every word.
QWEN_MEMORY_GB = 3.2


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def _node() -> str:
    folder = Path(nodejs_wheel.__file__).parent
    return str(
        folder / "node.exe" if sys.platform == "win32" else folder / "bin" / "node"
    )


def _lock_data_folder():
    """Two copies of SELAH writing to one database would damage it."""
    DATA.mkdir(exist_ok=True)
    file = (DATA / "lock").open("a+")
    try:
        if sys.platform == "win32":
            import msvcrt

            file.seek(0)
            msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError as err:
        file.close()
        raise RuntimeError("already running") from err
    return file


class Runtime:
    def __init__(self):
        self.error: str | None = None
        self.unsupported: str | None = None
        self.phase = "starting"  # starting, downloading, loading, ready
        self.done_bytes = 0
        self.total_bytes = 0
        self.unpacking = False
        self._programs: dict[str, subprocess.Popen] = {}
        self._ports = {name: _free_port() for name in ("server", "qwen", "voice")}
        self._lock = _lock_data_folder()
        LOGS.mkdir(parents=True, exist_ok=True)
        memory = os.environ.get("SELAH_MEMORY_GB")
        self._small_memory = (
            float(memory) if memory else psutil.virtual_memory().total / 1024**3
        ) < SMALL_MEMORY_GB
        cores = psutil.cpu_count(logical=False) or os.cpu_count() or 4
        self._threads = str(max(cores, 2))
        try:
            self._parts = parts.all_parts()
        except parts.UnsupportedComputer as err:
            self._parts = []
            self.unsupported = str(err)
        try:
            self._start_server(worker=False)
        except Exception:
            self._stop("server")
            self._lock.close()
            raise
        self.start_analysis()

    @property
    def api_url(self) -> str:
        return f"http://127.0.0.1:{self._ports['server']}/api"

    def missing_memory_gb(self) -> float:
        """How much more memory has to be free for Qwen3 to run properly."""
        if not self._small_memory:
            return 0
        free = psutil.virtual_memory().available
        try:
            for program in psutil.Process(self._programs["server"].pid).children(True):
                if program.name().startswith("llama-server"):
                    free += program.memory_info().rss  # it already has this much
        except (KeyError, psutil.Error):
            pass
        return max(QWEN_MEMORY_GB - free / 1024**3, 0)

    def start_analysis(self) -> None:
        """Downloads what is missing, then starts the models. Safe to repeat."""
        if self.unsupported or self.phase in ("downloading", "loading", "ready"):
            return
        self.error = None
        self.phase = "downloading"
        threading.Thread(target=self._prepare, daemon=True).start()

    def _prepare(self) -> None:
        try:
            missing = [part for part in self._parts if not part.installed]
            self.total_bytes = sum(part.size for part in missing)
            finished = 0
            for part in missing:

                def count(received: int, before: int = finished) -> None:
                    self.done_bytes = before + received
                    self.unpacking = False

                def unpack() -> None:
                    self.unpacking = True

                parts.install(part, count, unpack)
                finished += part.size
                self.done_bytes = finished
            self.phase = "loading"
            self._start_voice_service()
            # The first server let recordings wait. This one works on them.
            self._start_server(worker=True)
            self.phase = "ready"
        except Exception as err:  # noqa: BLE001 - shown to the person, who can retry
            self.phase = "starting"
            self.error = str(err)

    # Programs ---------------------------------------------------------------

    def _start(self, name: str, command: list[str], health: str, **env: str) -> None:
        self._stop(name)
        log = (LOGS / f"{name}.log").open("wb")
        self._programs[name] = subprocess.Popen(
            [sys.executable, str(GUARD), *command],
            cwd=ROOT,
            env=os.environ | env,
            stdin=subprocess.PIPE,
            stdout=log,
            stderr=subprocess.STDOUT,
        )
        log.close()
        self._wait(name, health)

    def _stop(self, name: str) -> None:
        program = self._programs.pop(name, None)
        if program is None:
            return
        program.stdin.close()
        try:
            program.wait(15)
        except subprocess.TimeoutExpired:
            program.kill()

    def _wait(self, name: str, health: str, seconds: int = 180) -> None:
        url = f"http://127.0.0.1:{self._ports[name]}{health}"
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if self._programs[name].poll() is not None:
                break
            try:
                if requests.get(url, timeout=3).ok:
                    return
            except requests.RequestException:
                pass
            time.sleep(0.2)
        raise RuntimeError(
            f"A part of SELAH did not start. Details: {LOGS / f'{name}.log'}"
        )

    def _start_server(self, worker: bool) -> None:
        self._start(
            "server",
            [_node(), str(ROOT / "artifacts/api-server/dist/index.mjs")],
            "/api/healthz",
            NODE_ENV="production",
            HOST="127.0.0.1",
            PORT=str(self._ports["server"]),
            DATABASE_URL=f"embedded:{DATA / 'database'}",
            MIGRATIONS_DIR=str(ROOT / "lib/db/migrations"),
            AUDIO_STORAGE="local",
            AUDIO_STORAGE_DIR=str(DATA / "audio"),
            FFMPEG_PATH=imageio_ffmpeg.get_ffmpeg_exe(),
            ASR_ENGINE=os.environ.get("ASR_ENGINE", "whisper"),
            QWEN_URL=f"http://127.0.0.1:{self._ports['qwen']}",
            QWEN_COMMAND=json.dumps(self._qwen_command()),
            REPORT_CHARS="10000" if self._small_memory else "24000",
            ML_SERVICE_URL=f"http://127.0.0.1:{self._ports['voice']}",
            WHISPER_THREADS=os.environ.get("WHISPER_THREADS", self._threads),
            DIARIZATION_THREADS=os.environ.get("DIARIZATION_THREADS", self._threads),
            STOP_WITH_STDIN="1",
            WORKER="on" if worker else "off",
        )

    def _qwen_command(self) -> list[str]:
        """The server runs this only while it needs Qwen3, one call at a time."""
        command = [
            *(sys.executable, str(GUARD), str(parts.llama_server())),
            *("-m", str(parts.MODELS / "qwen" / "qwen3-4b.gguf")),
            *("--host", "127.0.0.1", "--port", str(self._ports["qwen"])),
            *("-np", "1", "--jinja"),
            *("-t", os.environ.get("QWEN_THREADS", self._threads)),
        ]
        if self._small_memory:
            # The same model in 3.1 GB instead of 6.7 GB. Most of that stays in the
            # file, so Windows can take memory back when another program needs it.
            command += ["-c", "8192", "-ctk", "q8_0", "-ctv", "q8_0"]
            command += ["-ub", "128", "--no-repack"]
        else:
            command += ["-c", "16384"]
        if sys.platform == "darwin":
            command += ["-ngl", "99"]  # Apple chips have a graphics processor
        return command

    def _start_voice_service(self) -> None:
        self._start(
            "voice",
            [
                *(sys.executable, "-m", "uvicorn", "app:app"),
                *("--app-dir", str(ROOT / "ml-service")),
                *("--host", "127.0.0.1", "--port", str(self._ports["voice"])),
            ],
            "/health",
        )
