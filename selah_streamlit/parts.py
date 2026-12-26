"""Downloads the programs and models of the analysis, once, with checksums."""

import hashlib
import platform
import shutil
import sys
import tarfile
import zipfile
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
DOWNLOADS = ROOT / ".data" / "downloads"
MODELS = ROOT / "asr-server" / "models"
LLAMA = ROOT / "asr-server" / "llama-server"
# The server finds this package next to its own files.
NODE_MODULES = ROOT / "artifacts" / "api-server" / "dist" / "node_modules"

SHERPA = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
LLAMA_RELEASE = "https://github.com/ggml-org/llama.cpp/releases/download/b6700"
NPM = "https://registry.npmjs.org"


class UnsupportedComputer(Exception):
    pass


@dataclass(frozen=True)
class Part:
    url: str
    size: int
    #: "sha256:..." or "sha512:...", in hexadecimal
    checksum: str
    #: folder that the part ends up in
    target: Path
    #: files it consists of; when all exist, the part is there. For an archive
    #: these are the only files taken out of it, unless `everything` is set.
    files: tuple[str, ...]
    everything: bool = False
    #: files that have another name in the archive
    archive_names: dict[str, str] = field(default_factory=dict)

    @property
    def installed(self) -> bool:
        return all((self.target / name).exists() for name in self.files)


# Per system: sherpa-onnx package with size and checksum, llama.cpp build.
SYSTEMS = {
    ("win32", "x64"): (
        (
            "win-x64",
            9321134,
            "sha512:2dfd40d8aa6095bba21a91836589999ac0a6a39d95ce92890ffdd45366466ef6b5bf1d9276b3b2eab7a0493244279faa2d2f9ec894d867a3bbf20c163453d1de",
        ),
        (
            "win-cpu-x64",
            14263651,
            "259d03bc642b39ce129e636a7a39ee1041117617395d2d1de7ada5752509d8b9",
        ),
    ),
    ("darwin", "arm64"): (
        (
            "darwin-arm64",
            10822267,
            "sha512:b3835c914d875c1f9c7565442cc9d219c4c4ccf5170789471a2a44488b825a751db0b584ebc6261aec5ccf2920696a9c8b9b87169d92cddd7d611723b1202fe1",
        ),
        (
            "macos-arm64",
            10869466,
            "19b4df936d2bf44cf38ba5e32b711dcb16053dc30c081d2d8948aae2f0cfafd6",
        ),
    ),
    ("linux", "x64"): (
        (
            "linux-x64",
            11957555,
            "sha512:8cdd990fcce0ed634b26d13dfaa072b7243aa24ca9a4411f9e3399604d9d4502f57cb95f0b0a40f78cb65b546817df5d23a2b16076a7bd620b22ab348ec45205",
        ),
        (
            "ubuntu-x64",
            13004363,
            "a6327798efc93e5b6ba377b866fcc9fbab5eaed12002b31b2b19d780b748db1f",
        ),
    ),
}


def system() -> tuple[str, str]:
    machine = platform.machine().lower()
    return sys.platform, {"amd64": "x64", "x86_64": "x64", "aarch64": "arm64"}.get(
        machine, machine
    )


def llama_server() -> Path:
    return LLAMA / ("llama-server.exe" if sys.platform == "win32" else "llama-server")


def all_parts() -> list[Part]:
    if system() not in SYSTEMS:
        raise UnsupportedComputer(
            "The analysis runs on 64-bit Windows, on Macs with an Apple chip, "
            "and on 64-bit Linux with an Intel or AMD processor."
        )
    (package, package_size, package_sum), (build, build_size, build_sum) = SYSTEMS[
        system()
    ]
    return [
        Part(
            f"{NPM}/sherpa-onnx-node/-/sherpa-onnx-node-2.0.4.tgz",
            15399,
            "sha512:540c29d6fb208c51fb93d3b22e202574aba3cc4196edf52a5f104b8187f1200e2742824be6c1dba6e300fb17d3d1ba3a5c822538c3d050c4c769547debef8184",
            NODE_MODULES / "sherpa-onnx-node",
            ("package.json",),
            everything=True,
        ),
        Part(
            f"{NPM}/sherpa-onnx-{package}/-/sherpa-onnx-{package}-2.0.4.tgz",
            package_size,
            package_sum,
            NODE_MODULES / f"sherpa-onnx-{package}",
            ("package.json",),
            everything=True,
        ),
        Part(
            f"{LLAMA_RELEASE}/llama-b6700-bin-{build}.zip",
            build_size,
            f"sha256:{build_sum}",
            LLAMA,
            (llama_server().name,),
            everything=True,
        ),
        Part(
            f"{SHERPA}/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2",
            6958444,
            "sha256:24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488",
            MODELS / "speakers",
            ("segmentation.onnx",),
            archive_names={"model.onnx": "segmentation.onnx"},
        ),
        Part(
            f"{SHERPA}/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
            28281165,
            "sha256:53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
            MODELS / "speakers",
            ("embedding.onnx",),
        ),
        Part(
            f"{SHERPA}/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2",
            163002883,
            "sha256:7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e",
            ROOT / "ml-service" / "models" / "sense-voice",
            ("model.int8.onnx", "tokens.txt", "LICENSE"),
        ),
        Part(
            f"{SHERPA}/asr-models/sherpa-onnx-whisper-turbo.tar.bz2",
            563790207,
            "sha256:b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22",
            MODELS / "whisper",
            (
                "turbo-encoder.int8.onnx",
                "turbo-decoder.int8.onnx",
                "turbo-tokens.txt",
            ),
        ),
        # Qwen3 4B Instruct 2507 from Docker's official model repository.
        Part(
            "https://registry-1.docker.io/v2/ai/qwen3/blobs/sha256:3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597",
            2497281120,
            "sha256:3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597",
            MODELS / "qwen",
            ("qwen3-4b.gguf",),
        ),
    ]


def _verify(file: Path, checksum: str) -> bool:
    name, _, expected = checksum.partition(":")
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, name).hexdigest() == expected


def _headers(part: Part) -> dict[str, str]:
    if "registry-1.docker.io" not in part.url:
        return {}
    answer = requests.get(
        "https://auth.docker.io/token",
        params={
            "service": "registry.docker.io",
            "scope": "repository:ai/qwen3:pull",
        },
        timeout=30,
    )
    answer.raise_for_status()
    return {"Authorization": f"Bearer {answer.json()['token']}"}


def _fetch(part: Part, file: Path, on_bytes: Callable[[int], None]) -> None:
    """Downloads into `file` and continues where an earlier attempt stopped."""
    have = file.stat().st_size if file.exists() else 0
    on_bytes(have)
    if have < part.size:
        headers = _headers(part) | ({"Range": f"bytes={have}-"} if have else {})
        with requests.get(part.url, headers=headers, stream=True, timeout=60) as answer:
            answer.raise_for_status()
            # Without partial content, the server starts from the beginning.
            continues = answer.status_code == 206
            have = have if continues else 0
            with file.open("ab" if continues else "wb") as out:
                for block in answer.iter_content(1 << 20):
                    out.write(block)
                    have += len(block)
                    on_bytes(have)
    if not _verify(file, part.checksum):
        file.unlink()
        raise OSError(f"The download of {file.name} was damaged. Please try again.")


def _open_archive(file: Path):
    """Yields (path inside the archive, open file, may be run) for each file."""
    if file.suffix == ".zip":
        with zipfile.ZipFile(file) as archive:
            for entry in archive.infolist():
                if not entry.is_dir():
                    with archive.open(entry) as stream:
                        yield entry.filename, stream, True
        return
    with tarfile.open(file, "r|*") as archive:
        for member in archive:
            if member.isfile():
                yield member.name, archive.extractfile(member), False


def _unpack(part: Part, file: Path, folder: Path) -> None:
    if not file.name.endswith((".zip", ".tgz", ".tar.bz2")):
        file.rename(folder / part.files[0])
        return
    for inside, stream, runnable in _open_archive(file):
        # Only the file name is used, so nothing can land outside the folder.
        name = Path(inside).name
        if "test_wavs" in inside:
            continue
        name = part.archive_names.get(name, name)
        if not part.everything and name not in part.files:
            continue
        with (folder / name).open("wb") as out:
            shutil.copyfileobj(stream, out, 1 << 20)
        if runnable:
            (folder / name).chmod(0o755)


def install(
    part: Part, on_bytes: Callable[[int], None], on_unpack: Callable[[], None]
) -> None:
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    file = DOWNLOADS / part.url.rsplit("/", 1)[-1].replace(":", "-")
    _fetch(part, file, on_bytes)
    on_unpack()
    folder = file.with_name(file.name + ".unpacked")
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir()
    _unpack(part, file, folder)
    part.target.mkdir(parents=True, exist_ok=True)
    # The files that prove the part is complete come last.
    for item in sorted(folder.iterdir(), key=lambda f: f.name in part.files):
        item.replace(part.target / item.name)
    folder.rmdir()
    file.unlink(missing_ok=True)
