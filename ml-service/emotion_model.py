"""SenseVoiceSmall: emotion and sound events predicted from audio alone.

FunAudioLLM/SenseVoiceSmall, ONNX export from the sherpa-onnx project, FunASR
Model License 1.1. Its makers name Chinese, Cantonese, English, Japanese and
Korean as supported. Arabic is NOT on that list. See ml-service/README.md for
what was measured on Arabic speech.
"""

import os
from pathlib import Path

import kaldi_native_fbank as knf
import numpy as np
import onnxruntime as ort

SAMPLE_RATE = 16_000
MODEL_DIR = Path(
    os.environ.get("SENSE_VOICE_DIR", Path(__file__).parent / "models" / "sense-voice")
)
EMOTIONS = {
    "HAPPY": "happy",
    "SAD": "sad",
    "ANGRY": "angry",
    "NEUTRAL": "neutral",
    "FEARFUL": "fearful",
    "DISGUSTED": "disgusted",
    "SURPRISED": "surprised",
    "EMO_UNKNOWN": "unknown",
}
SOUNDS = {
    "Speech": "speech",
    "Cry": "crying",
    "Laughter": "laughter",
    "BGM": "music",
}
# The first outputs of the model are language, emotion, sound event, text style.
EMOTION_POSITION = 1
SOUND_POSITION = 2
WITHOUT_TEXT_FORMATTING = 15


def _softmax(values):
    scaled = np.exp(values - values.max())
    return scaled / scaled.sum()


class EmotionModel:
    name = "FunAudioLLM/SenseVoiceSmall"

    def __init__(self):
        options = ort.SessionOptions()
        options.intra_op_num_threads = int(os.environ.get("ML_THREADS", "4"))
        self.session = ort.InferenceSession(
            str(MODEL_DIR / "model.int8.onnx"),
            options,
            providers=["CPUExecutionProvider"],
        )
        meta = self.session.get_modelmeta().custom_metadata_map
        self.shift = np.array(meta["neg_mean"].split(","), dtype=np.float32)
        self.scale = np.array(meta["inv_stddev"].split(","), dtype=np.float32)
        ids = {}
        for line in (MODEL_DIR / "tokens.txt").read_text("utf8").splitlines():
            token, _, number = line.rpartition(" ")
            if token.startswith("<|"):
                ids[token[2:-2]] = int(number)
        self.emotion_ids = {name: ids[token] for token, name in EMOTIONS.items()}
        self.sound_ids = {name: ids[token] for token, name in SOUNDS.items()}

    def _features(self, samples):
        options = knf.FbankOptions()
        options.frame_opts.samp_freq = SAMPLE_RATE
        options.frame_opts.dither = 0
        options.frame_opts.snip_edges = False
        options.frame_opts.window_type = "hamming"
        options.mel_opts.num_bins = 80
        bank = knf.OnlineFbank(options)
        bank.accept_waveform(SAMPLE_RATE, (samples * 32768).tolist())
        bank.input_finished()
        frames = np.stack([bank.get_frame(i) for i in range(bank.num_frames_ready)])
        # The model reads 7 frames at a time, moving 6 frames forward.
        count = (len(frames) + 5) // 6
        frames = np.pad(frames, ((3, 7), (0, 0)), mode="edge")
        stacked = np.stack([frames[i * 6 : i * 6 + 7].ravel() for i in range(count)])
        return ((stacked + self.shift) * self.scale).astype(np.float32)

    def predict(self, samples):
        features = self._features(samples)[None]
        logits = self.session.run(
            None,
            {
                "x": features,
                "x_length": np.array([features.shape[1]], np.int32),
                "language": np.array([0], np.int32),
                "text_norm": np.array([WITHOUT_TEXT_FORMATTING], np.int32),
            },
        )[0][0]

        def among(position, ids):
            shares = _softmax(logits[position, list(ids.values())])
            return {name: round(float(p), 3) for name, p in zip(ids, shares)}

        emotions = among(EMOTION_POSITION, self.emotion_ids)
        label = max(emotions, key=emotions.get)
        return {
            "label": label,
            "confidence": emotions[label],
            "probabilities": emotions,
            "sounds": among(SOUND_POSITION, self.sound_ids),
        }
