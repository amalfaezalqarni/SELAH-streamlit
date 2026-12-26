"""Voice analysis of one call: measurements and the emotion model together."""

from pydantic import BaseModel, Field

#: Shorter clips hold too little sound for either method.
MIN_SECONDS = 0.6


class Segment(BaseModel):
    id: int
    start: float = Field(ge=0)
    end: float
    words: int = Field(ge=0)


def analyse(audio: bytes, wanted: list[Segment]) -> dict:
    # Imported here, so that the web service itself stays small.
    import numpy as np

    import prosody
    from emotion_model import SAMPLE_RATE, EmotionModel

    samples = np.frombuffer(audio, dtype="<i2").astype(np.float32) / 32768

    found = []
    for segment in wanted:
        clip = samples[
            int(segment.start * SAMPLE_RATE) : int(segment.end * SAMPLE_RATE)
        ]
        if len(clip) >= MIN_SECONDS * SAMPLE_RATE:
            found.append((segment, clip, prosody.measure(clip, segment.words)))

    usual = prosody.usual_voice([measured for _, _, measured in found])
    model = EmotionModel()
    results = []
    for segment, clip, measured in found:
        prediction = model.predict(clip)
        relative = prosody.compare(measured, usual)
        results.append(
            {
                "id": segment.id,
                "voice": {
                    "model": prediction,
                    "prosody": measured,
                    "relative": relative,
                    "cues": {
                        "shouting": prosody.shouting(relative),
                        "crying": prosody.crying(prediction["sounds"]),
                        "trembling": prosody.trembling(measured, usual),
                    },
                },
            }
        )
    return {"model": EmotionModel.name, "segments": results}
