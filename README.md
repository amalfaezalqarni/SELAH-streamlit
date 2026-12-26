# SELAH

Call-center quality app: upload a call, get its transcript, who said what, the
customer's emotions, and a final report. Supervisors and employees each have
their own interface, in Arabic (right to left) and English.

Everything runs on your own computer or server. No audio, text or result is
sent to an outside service.

## Start on Windows

For Windows 10 or 11, 64-bit, with an Intel or AMD processor. SELAH is set up to
work with 8 GB of memory and without a graphics card. Have 8 GB of free disk and
an internet connection for the first start.

1. Install **Python 3.13 (64-bit)** from https://www.python.org/downloads/windows/.
   If you already have Python 3.11 to 3.14, skip this.
2. Right-click the ZIP and choose **Extract All**. Use a short path such as
   `C:\SELAH`, and not a OneDrive folder. Do not start SELAH from inside the ZIP.
3. Open the extracted folder and double-click **start-windows.bat**. If Windows
   shows "Windows protected your PC", choose **More info**, then **Run anyway**.
4. The first start installs the Python packages, which takes a few minutes. If
   Windows asks for permission to install the Microsoft Visual C++ files, allow it.
5. SELAH opens in your browser at http://localhost:8501. Create your account
   there. It is the supervisor account.
6. The app downloads its AI models once, 3.3 GB, and shows the progress. You can
   look around and upload calls meanwhile. Their analysis starts when the download
   is finished. If it is interrupted, press **Try again**, and it goes on from
   where it stopped.

Keep the black window open while you use SELAH, and close it to stop. Next time,
double-click `start-windows.bat` again; it starts within seconds and needs no
internet.

To start it by hand in PowerShell, in the SELAH folder:

    py -3.13 -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt
    .venv\Scripts\python -m streamlit run streamlit_app.py

On a Mac with an Apple chip or on Linux, run `start-mac-linux.command` instead.

### Your first test

1. Open **Audio Upload** and add a WAV, MP3 or M4A file. Start with one or two
   minutes of talk.
2. Wait until its status is **Analysed**. If it says **Choose the customer**, open
   the call, pick the customer under **Speakers** and press **Save and analyse**.
3. Open the call. Click a coloured customer sentence to see why it got its
   emotion, click a time to hear that part, and open **Final report** for the PDF.

To see the employee's side, add an employee under **Agents**, sign out, and sign in
as that person.

### How it fits into 8 GB

Only one AI model is in memory at a time. Each is closed before the next starts:

| Step | Model | Memory of all of SELAH |
| --- | --- | --- |
| Waiting | none | 0.5 GB |
| Speech to text | Whisper large-v3-turbo | about 2.4 GB |
| Emotion and report | Qwen3-4B | about 3.7 GB |

These are the same models as on a larger computer. What changes below 12 GB is how
Qwen3 runs: with a smaller working memory it needs 3.1 GB instead of 6.7 GB, and
calls with more than about 17 minutes of talk are reduced to notes before the
report.

**Close other programs and spare browser tabs while a call is analysed.** Windows
itself uses a large part of the 8 GB. When Qwen3 does not get its memory, it nearly
stops, and the app then shows a warning.

A smaller language model, Qwen3-1.7B, was tried and rejected. It took half the time
and 1.5 GB less, but it gave four out of four plain facts and questions a negative
emotion and did not notice sarcasm. Qwen3-4B got those right.

Intel Iris Xe graphics are not used: they share the same 8 GB, so they would not
make room.

### If something goes wrong

- The reason is in `.data\logs`: `server.log` and `voice.log`.
- "SELAH is already open": another window of it is still running. Close it.
- To start with an empty SELAH, stop it and delete the folder `.data`. This deletes
  all accounts, recordings and results.

### What differs from the React website

Both interfaces use the same server and analysis. In Streamlit:

- the player is the browser's own, without the 1.5x button in the page; use its menu
  for the speed;
- the bell for notifications, which was always empty, is not there;
- the example pages have fewer filters and no example PDF;
- the call list, dashboard, upload, call page, reports, accounts, employee page and
  Arabic layout all work the same way.

### Let colleagues use it

`.streamlit/config.toml` lets only this computer open SELAH. To open it to your
network, change `address` to `"0.0.0.0"`. The connection is then not encrypted, so
do this only in a network you trust, or put it behind HTTPS.

## Parts

| Part | Folder | Written in |
| --- | --- | --- |
| Streamlit app | `streamlit_app.py`, `selah_streamlit` | Python |
| Website | `artifacts/call-center-qa` | React, TypeScript |
| API server and job queue | `artifacts/api-server` | Express, TypeScript |
| Database | `lib/db` | PostgreSQL, Drizzle. The Streamlit app has it built in (PGlite) |
| Voice analysis and PDF | `ml-service` | Python (`ml-service/requirements.txt`) |
| Speech, speaker and language models | `asr-server` | Setup and start scripts |

## Install the React website

Only needed if you want the website instead of the Streamlit app.

You need Linux, macOS or WSL with Node 22+, pnpm 10, Python 3.11+, `ffmpeg`,
`cmake`, a C++ compiler, `curl`, and PostgreSQL. Have 16 GB of memory and about
10 GB of free disk.

1. Run `scripts/setup-local.sh`. The first run creates `.env`.
2. Set `DATABASE_URL` in `.env` and run the script again. It downloads about
   6 GB of models.
3. Create the first supervisor. The command asks for a password:

       set -a; . ./.env; set +a
       pnpm --filter @workspace/api-server run create-user --username sara --name "Sara"

4. Run `scripts/start-local.sh` and open http://localhost:3000.

With an NVIDIA GPU, run the setup with `CMAKE_FLAGS=-DGGML_CUDA=ON` and start
with `scripts/start-local.sh -ngl 99`.

`.env.example` explains every setting.

### On Replit

Put the settings under Secrets, then run `pnpm --filter @workspace/db run push`
and the create-user command in the Shell. Set `AUDIO_STORAGE=replit`, because a
published app loses its local files on every deploy.

The three model servers need more memory and processing power than a small
Replit machine has. Run them on another machine, reach it over a private
connection, and set `QWEN_URL`, `ML_SERVICE_URL` and `JAIS_ASR_URL`. The Python
service has no password, so never put it on the open internet. This version has
not been run on Replit.

## Check it with your own calls, privately

1. Install SELAH on a computer inside your company, as above.
2. Upload a few real calls. The recordings stay in `.data/audio` and the
   results in your database, both on that computer.
3. Open each call and compare: the transcript with what you hear, the speakers,
   and the emotion of each customer sentence.
4. Use **JSON** on the call page to save the full analysis of one call.
5. Delete a recording in Audio Upload to remove its audio and all its results.

Do this before you rely on any number. See "What was not tested".

## Who can do what

| | Supervisor | Employee |
| --- | --- | --- |
| Upload | Yes; the analysis starts at once | Yes; they press Start analysis |
| See calls | All | Only calls they uploaded or were linked to |
| Transcript and customer emotions | All | Their own calls |
| Final report and PDF | All | Only when a supervisor shares it |
| Dashboard, employee figures, accounts | Yes | No |
| Delete | Any recording | Only before the analysis starts |

The server checks every rule on every request. Passwords are stored as scrypt
hashes, sessions end after 12 hours, and repeated wrong passwords are blocked
for 15 minutes.

## How a call is analysed

1. **Speakers.** When each stereo channel holds one person, the channels are
   used, and overlapping speech is kept apart. Otherwise the voices in the mix
   are told apart (pyannote segmentation 3.0 and CAM++), and segments where both
   talk are marked.
2. **Transcript.** Whisper or Jais-ASR writes each turn, with start and end
   times. See `asr-server/README.md`.
3. **Roles.** SELAH looks for evidence in what each person says, such as "how
   can I help you" or "I called you three times". Who speaks first is never
   used. Without enough evidence the speaker stays **unknown** and the analysis
   waits until someone picks the customer. If your phone system always records
   employees on one channel, set `AGENT_CHANNEL`.
4. **Voice.** The customer's audio is measured and passed to a speech emotion
   model. See `ml-service/README.md`.
5. **Words.** Qwen3 judges each customer sentence with the conversation as
   context. Employee sentences are never analysed.
6. **Report.** Qwen3 writes the summary, main issue, complaints, requests and
   conclusions. Statements must point to real lines of the call, and complaints
   and requests to lines by the customer; others are dropped. Calls with more than
   about 40 minutes of talk (17 with less than 12 GB of memory) are first reduced to
   notes.

### Emotion from words

The 15 labels are Anger, Frustration, Annoyance, Sadness, Disappointment,
Anxiety, Fear, Confusion, Dissatisfaction, Happiness, Satisfaction, Joy,
Gratitude, Relief and Neutrality.

- **Appraisal Theory:** the model first decides whether the customer's goal is
  blocked, threatened, helped or achieved, and who they hold responsible. Only
  then does it pick an emotion.
- **Emotion Recognition in Conversations:** each sentence is read in its
  exchange, which is what reveals sarcasm. Long calls are read in parts.
- **GoEmotions** helped to define how close labels differ. It is an English data
  set of Reddit comments and proves nothing about accuracy in Arabic.

Every sentence is stored as JSON:

```json
{
  "primary": "Frustration", "secondary": "Anger",
  "intensity": 80, "confidence": 95,
  "indicators": ["..."],
  "evidence": "Sarcastic praise after a week without internet",
  "appraisal": { "goal": "blocked", "responsible": "company" },
  "negation": false, "sarcasm": true
}
```

Intensity is how strong the emotion is. Confidence is how sure the model says it
is; it is not a measured accuracy, and it is usually high.

### How words and voice are combined

Fixed rules in `artifacts/api-server/src/lib/insights.ts`:

- The words decide the emotion. The voice can never change it.
- When a clear voice signal agrees, confidence rises by 5. When it disagrees,
  confidence falls by 15 and the sentence is marked "Please check".
- Possible shouting adds 10 to the intensity of a sentence whose words already
  show anger, frustration or annoyance. Loudness never creates anger, and
  crying never creates sadness.

Both results stay stored separately, and the call page shows both.

The **satisfaction indicator** (0-100, 50 is neutral) is the average tone of the
last third of the customer's sentences. It is an estimate, not a survey. These
rules are reasoned choices, not values fitted to labelled Arabic calls.


## Tests and measurements

Measured on 24 December 2026 on 4 CPU cores with 16 GB of memory and no GPU.
The test speech is public or made for the test. No real customer call was used.

| Test | Result |
| --- | --- |
| Whisper, 77 seconds of clear formal Arabic | 10.1% of words wrong |
| Whisper, 81 seconds of real voices at phone quality (8 kHz MP3, stereo) | 22.7% of words wrong |
| Whisper, 4 min 49 s of real voices reading news text, stereo | 19.6% of 542 words wrong |
| Speaker, same phone-quality stereo file | Right 99.6% of the time |
| Speaker, the 4 min 49 s stereo file | Right 99.9% of the time |
| Speaker, two real voices mixed on one track, 3 short files | Right 100%, 100% and 72.5% of the time |
| The same third file with `SPEAKERS_PER_CALL=2` | Right 82.8% of the time |
| Employee and customer, scripted call in synthetic voices, stereo and mixed | Both found correctly |
| Employee and customer, speech with no evidence of roles | Left unknown, as intended |
| Emotion from words, 10 sentences in Saudi and Hijazi style | All 10 labels judged acceptable |
| Emotion from words, 6 plain facts and questions on support topics | All 6 neutral |
| Emotion from words, 15 sentences of formal news text | 8 given a feeling that was not there |
| Installed from this ZIP and started with `start-local.sh`, 14-second call | Transcript, emotions, report and PDF all made |
| Streamlit app, every page in Chrome, English and Arabic | All pages open and work |
| Streamlit app installed from this ZIP, download stopped halfway by force | Went on where it stopped; accounts and uploads kept |
| Emotion from words with the 8 GB settings, 12 sentences in Saudi style | 11 acceptable; one thank-you was called Frustration |
| Permissions, about 45 requests with different accounts | All as intended |

The first 16 emotion sentences were written and judged by the developer (an AI),
so they show that negation, sarcasm and neutral facts can work, not how accurate
the labels are. News text is unlike a support call, but the result shows that
Qwen3 can mistake a topic for a feeling, with high confidence. For the voice
model, see the measurements in `ml-service/README.md`.

### Processing time

| Call | Speech to text | Voice | Words | Report | Total |
| --- | --- | --- | --- | --- | --- |
| 89 seconds, stereo | 30 s | 3 s | 143 s | 104 s | 4 min 40 s |
| 89 seconds, one track | 60 s | 8 s | 128 s | 119 s | 5 min 15 s |
| 4 min 49 s, stereo, real voices | 144 s | 7 s | 331 s | 79 s | 9 min 21 s |

With the settings for 8 GB of memory, the Streamlit app took 5 min 49 s for the
first call: 51 s, 3 s, 167 s and 126 s.

The last call was interrupted by a restart, so its speech-to-text time is worked
out from 25 of its 28 turns. **On this computer the target of five minutes was
met only for the 89-second stereo call, and it is not met for a five-minute
call.** Qwen3 takes most of the time, which depends on how much the customer
says. A GPU should shorten it, but that was not measured.

## What was not tested

- **Real Saudi and Hijazi calls.** No openly licensed recordings could be
  reached, so accuracy on these dialects is unknown for the transcript, the
  speakers and the emotions.
- **Jais-ASR.** Its connection was tested only against a stand-in server.
- **Emotion accuracy.** No Arabic calls labelled by people were available.
- **Windows and macOS.** Everything ran on one Linux machine. For Windows, only the
  parts were checked: every package and program exists in a Windows version, and
  the start file installs the system files they need.
- **Replit and a GPU.**
- **Long calls through the whole analysis.** The longest recording taken through every
  step was 4 min 49 s. The report step alone was tried on a written call of 152
  lines: the problem, visit time and compensation were right, but the list of
  complaints was empty. It took 4 min 46 s.
  Reports written from notes, for calls with more than about 40 minutes of
  talk, kept the main facts in a test but got details wrong. Check them
  against the transcript.
- **Many people using it at once.** Calls are analysed one at a time.

## Models and licences

| Part | Licence |
| --- | --- |
| Whisper large-v3-turbo (OpenAI) | MIT |
| pyannote segmentation 3.0 | MIT |
| CAM++ speaker model (3D-Speaker) | Apache 2.0 |
| Qwen3-4B-Instruct-2507 | Apache 2.0 |
| SenseVoiceSmall | FunASR Model License 1.1 |
| IBM Plex Sans Arabic, Inter | SIL Open Font License 1.1 |

Read the FunASR licence before commercial use. The models are downloaded by the
setup scripts or the Streamlit app and are not part of this project's files.
