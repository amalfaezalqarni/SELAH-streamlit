"""Measurements of how something was said. None of them names an emotion."""

import numpy as np
import pyworld

SAMPLE_RATE = 16_000
FRAME = 480  # 30 ms
F0_STEP_MS = 5.0
#: Fewer clear segments than this is too little to know someone's usual voice.
MIN_BASELINE_SEGMENTS = 4


def semitones(ratio):
    return 12 * np.log2(ratio)


def _voiced_runs(f0, minimum):
    edges = np.flatnonzero(np.diff(np.concatenate([[0], f0 > 0, [0]]).astype(int)))
    return [f0[a:b] for a, b in zip(edges[::2], edges[1::2]) if b - a >= minimum]


def _tremor(f0):
    """Size of 4-12 Hz pitch wobble in semitones. Needs long steady vowels."""
    sizes = []
    for run in _voiced_runs(f0, int(400 / F0_STEP_MS)):
        curve = semitones(run / np.median(run))
        time = np.linspace(-1, 1, len(curve))
        curve = curve - np.polyval(np.polyfit(time, curve, 3), time)
        spectrum = np.fft.rfft(curve * np.hanning(len(curve)))
        rate = np.fft.rfftfreq(len(curve), F0_STEP_MS / 1000)
        band = np.where((rate >= 4) & (rate <= 12), spectrum, 0)
        # 1.63 makes up for the energy the Hann window removes.
        sizes.append(1.63 * float(np.std(np.fft.irfft(band, len(curve)))))
    return float(np.median(sizes)) if sizes else None


def measure(samples, words):
    count = max(len(samples) // FRAME, 1)
    frames = np.resize(samples, count * FRAME).reshape(count, FRAME)
    levels = 20 * np.log10(np.sqrt((frames**2).mean(1)) + 1e-6)
    loud = levels > max(np.percentile(levels, 95) - 25, -60)
    if not loud.any():
        loud[:] = True
    first, last = np.flatnonzero(loud)[[0, -1]]
    inside = loud[first : last + 1]
    speech_sec = inside.sum() * FRAME / SAMPLE_RATE

    signal = samples.astype(np.float64)
    f0, times = pyworld.dio(
        signal, SAMPLE_RATE, f0_floor=70, f0_ceil=500, frame_period=F0_STEP_MS
    )
    f0 = pyworld.stonemask(signal, f0, times, SAMPLE_RATE)
    voiced = f0[f0 > 0]
    has_pitch = len(voiced) * F0_STEP_MS >= 200

    power = (np.abs(np.fft.rfft(frames[loud] * np.hanning(FRAME))) ** 2).sum(0)
    rate = np.fft.rfftfreq(FRAME, 1 / SAMPLE_RATE)
    low = power[(rate >= 80) & (rate < 1000)].sum()
    # Up to 3400 Hz only, so phone calls and wide recordings compare equally.
    high = power[(rate >= 1000) & (rate <= 3400)].sum()

    low_pitch, pitch, high_pitch = (
        np.percentile(voiced, [10, 50, 90]) if has_pitch else (None, None, None)
    )
    return {
        "pitchHz": float(pitch) if has_pitch else None,
        "pitchRangeSemitones": (
            float(semitones(high_pitch / low_pitch)) if has_pitch else None
        ),
        "levelDb": float(10 * np.log10(np.mean(10 ** (levels[loud] / 10)))),
        "wordsPerSecond": (
            words / speech_sec if words >= 3 and speech_sec >= 1 else None
        ),
        "pauseShare": float(1 - inside.mean()),
        "brightnessDb": float(10 * np.log10((high + 1e-12) / (low + 1e-12))),
        "tremorSemitones": _tremor(f0),
    }


def usual_voice(measured):
    """The person's own median in this call, or None when there is too little."""
    if len(measured) < MIN_BASELINE_SEGMENTS:
        return None

    def middle(key):
        values = [m[key] for m in measured if m[key] is not None]
        return float(np.median(values)) if len(values) >= 3 else None

    keys = ("pitchHz", "levelDb", "wordsPerSecond", "brightnessDb", "tremorSemitones")
    return {key: middle(key) for key in keys}


def compare(measured, usual):
    if usual is None:
        return None

    def both(key):
        return measured[key] is not None and usual[key] is not None

    return {
        "pitchSemitones": (
            float(semitones(measured["pitchHz"] / usual["pitchHz"]))
            if both("pitchHz")
            else None
        ),
        "levelDb": measured["levelDb"] - usual["levelDb"],
        "rateRatio": (
            measured["wordsPerSecond"] / usual["wordsPerSecond"]
            if both("wordsPerSecond")
            else None
        ),
        "brightnessDb": measured["brightnessDb"] - usual["brightnessDb"],
    }


def _cue(status, basis):
    return {"status": status, "basis": basis}


def shouting(relative):
    """Raised voices are louder, higher AND brighter. Loudness alone may only
    mean that someone moved closer to the phone."""
    if relative is None or relative["pitchSemitones"] is None:
        return _cue("unclear", "Too little speech to know this person's usual voice.")
    signs = [
        relative["levelDb"] >= 6,
        relative["pitchSemitones"] >= 3,
        relative["brightnessDb"] >= 2,
    ]
    basis = (
        f"Compared with this person's usual voice: {relative['levelDb']:+.0f} dB, "
        f"{relative['pitchSemitones']:+.1f} semitones, "
        f"brightness {relative['brightnessDb']:+.0f} dB."
    )
    return _cue("possible" if all(signs) else "not_detected", basis)


def trembling(measured, usual):
    size = measured["tremorSemitones"]
    if size is None:
        return _cue("unclear", "No vowel was long enough to measure.")
    normal = usual["tremorSemitones"] if usual else None
    if normal is None:
        return _cue("unclear", f"Pitch wobble is {size:.2f} semitones; no usual value.")
    basis = f"Pitch wobble is {size:.2f} semitones; usual is {normal:.2f}."
    strong = size >= 0.6 and size >= 2 * normal
    return _cue("possible" if strong else "not_detected", basis)


def crying(sounds):
    share = sounds["crying"]
    basis = f"The model gives crying sounds a score of {share:.0%}."
    return _cue("possible" if share >= 0.5 else "not_detected", basis)
