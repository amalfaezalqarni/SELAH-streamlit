# Voice analysis and PDF reports

A small Python service that only the SELAH API server talks to. It listens on
this machine and stores nothing.

    ml-service/setup.sh    # once: packages and the voice model
    ml-service/start.sh    # http://127.0.0.1:8092

| Request | What it does |
| --- | --- |
| `POST /voice` | Emotion model and voice measurements for the customer's parts of a call |
| `POST /report.pdf` | The final report as a PDF, in English or Arabic |

## Emotion model: SenseVoiceSmall

`FunAudioLLM/SenseVoiceSmall`, ONNX int8 export from the sherpa-onnx project.
FunASR Model License 1.1: it may be used, changed and shared when the model
name and its makers are credited. It runs on a CPU, about 0.1 s per clip.

**Arabic is not one of its supported languages.** They are Chinese, Cantonese,
English, Japanese and Korean. It was chosen because it is a real speech emotion
model that is free to use and could be tested here.

What was measured on 450 Arabic clips from BAVED, a public set of single words
spoken with low, normal and high emotion:

- For most clips it answers "unknown". SELAH shows this as "No clear emotion".
- Its score for "not neutral" separates high from normal emotion only a little
  better than chance (AUC 0.63, where 0.5 is chance). Its scores for happy and
  angry together do somewhat better (AUC 0.75).
- BAVED labels strength, not kinds of emotion, so whether it names the *right*
  emotion in Arabic is unknown. Saudi and Hijazi calls were not tested.

For this reason the voice never decides the emotion. See "How words and voice
are combined" in the main README.

## Voice measurements

These come from signal processing (WORLD pitch tracker, NumPy), not from AI,
and none of them names an emotion.

| Value | Meaning |
| --- | --- |
| `pitchHz`, `pitchRangeSemitones` | Typical pitch, and how much it moves (prosody) |
| `levelDb` | Loudness of the spoken parts |
| `wordsPerSecond` | Speaking rate, from the transcript's word count |
| `pauseShare` | Share of silence inside the segment |
| `brightnessDb` | Energy at 1-3.4 kHz against 80-1000 Hz; rises with vocal effort (stress) |
| `tremorSemitones` | Pitch wobble at 4-12 Hz in long vowels |

`relative` compares a segment with the same customer's median in the same call,
when there are at least four segments.

| Sign | "Possible" when |
| --- | --- |
| Shouting | At least 6 dB louder, 3 semitones higher **and** 2 dB brighter than usual. Loudness alone is never enough |
| Trembling | Wobble of at least 0.6 semitones and twice the usual |
| Crying | The model's score for crying sounds is at least 50% |

The limits are reasoned choices. They were not tuned on labelled Arabic calls.
Phone systems that level out loudness hide shouting.
