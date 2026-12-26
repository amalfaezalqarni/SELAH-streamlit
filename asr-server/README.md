# Models: speech-to-text, speakers and Qwen3

## Speech-to-text

SELAH turns recordings into text with the engine named in `ASR_ENGINE`. The
model that wrote each transcript is saved with it. One engine never replaces
the other silently.

| | `whisper` | `jais` |
| --- | --- | --- |
| Model | OpenAI Whisper large-v3-turbo, 8-bit | IFM/Jais-ASR |
| License | MIT | Apache 2.0 |
| Status | Tested with SELAH | **Not yet run with SELAH.** Only the connection and its error handling were tested, against a stand-in server |
| Runs on | CPU, inside the API server | Its own server |
| Needs | About 2 GB of memory, 1 GB of disk | About 12 GB of GPU memory at full size; the 4-bit files are about 3.7 GB |
| Timestamps | One per speech chunk | One per speech chunk; the model gives none |

### Whisper

1. Install `ffmpeg`. On Replit, add it as a system dependency.
2. Run `asr-server/setup-whisper.sh`.
3. Set `ASR_ENGINE=whisper`.

### Jais-ASR

1. Install `ffmpeg`, `cmake` and a C++ compiler.
2. Run `asr-server/setup-jais.sh`, then `asr-server/start-jais.sh`. These
   scripts follow the published instructions but have not been run to the end.
3. Set `ASR_ENGINE=jais` and `JAIS_ASR_URL=http://127.0.0.1:8090`.

A vLLM server on a GPU machine offers the same endpoint. Point `JAIS_ASR_URL`
at it, and set `JAIS_ASR_API_KEY` if it needs a key.

## Speakers

`asr-server/setup-speakers.sh` downloads two models (about 35 MB) that run in a
separate process of the API server:

- pyannote segmentation 3.0 (MIT) finds where each voice starts and stops.
- 3D-Speaker CAM++ (Apache 2.0) recognises the same voice again.

They are used only when both people share one track. If every call has exactly
two people, set `SPEAKERS_PER_CALL=2`.

## Qwen3

1. `asr-server/setup-qwen.sh` builds llama.cpp and downloads Qwen3 4B Instruct
   2507 (Apache 2.0, 4-bit, 2.5 GB).
2. `asr-server/start-qwen.sh` serves it on port 8091. On a GPU add `-ngl 99`.
3. Set `QWEN_URL=http://127.0.0.1:8091`.

It uses about 6 GB of memory. Any server that offers the OpenAI chat API with
JSON schema output works, so `QWEN_URL` can also point to vLLM with a larger
Qwen3. Qwen3 8B was compared on one report: it was slower and its Arabic was no
better, so the 4B is the default.

## Other settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `AUDIO_STORAGE` | local folder | Set to `replit` for Replit Object Storage (not tested yet). Needed in a published app, which loses local files on every deploy |
| `AUDIO_STORAGE_DIR` | `.data/audio` | Local folder for audio |
| `MAX_UPLOAD_MB` | 500 | Largest upload |
| `WHISPER_THREADS` | 4 | CPU threads |
| `WHISPER_MODEL_DIR` | `asr-server/models/whisper` | Model folder |
| `SPEAKER_MODEL_DIR` | `asr-server/models/speakers` | Model folder |
| `FFMPEG_PATH` | `ffmpeg` | ffmpeg program |

## How a recording is processed

1. ffmpeg converts it to 16 kHz and removes rumble below 80 Hz. Noise removal
   is left out because it can erase quiet words.
2. The audio is split by speaker and at pauses, into chunks of up to 24 seconds.
3. Each chunk is transcribed and saved, so an interrupted job continues where
   it stopped.
4. Text that is cut off or stuck in a loop is tried again in smaller pieces. If
   that fails, the chunk is marked `[غير واضح]` (unclear).

Temporary failures are retried with growing delays. Permanent ones, such as a
damaged file or a recording without speech, set the status to Failed with a
reason.
