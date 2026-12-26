import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, asc, eq, isNull, lt, lte, or } from "drizzle-orm";
import {
  closeDb,
  db,
  isEmbedded,
  recordingsTable,
  reportsTable,
  sentenceEmotionsTable,
  transcriptSegmentsTable,
  voiceEmotionsTable,
  type Recording,
  type Stage,
} from "@workspace/db";
import { decodeToPcm, type Tracks } from "./audio";
import { splitLines, splitSentences, toLines } from "./conversation";
import { TransientError, UserFacingError } from "./errors";
import { loadCall } from "./call";
import { describeCourse } from "./insights";
import { modelName } from "./llm";
import { logger } from "./logger";
import { startQwen, stopQwen } from "./qwen-process";
import { writeReport } from "./report";
import { assignRoles } from "./roles";
import { findSpeakerChunks } from "./speakers";
import { audioPath } from "./storage";
import { analyseSentence } from "./text-emotion";
import { transcribeChunk } from "./transcribe-chunk";
import { getEngine } from "./transcription";
import { analyseVoice } from "./voice";

const POLL_MS = 5_000;
/** Longer than any single step; renewed as work is saved. */
const LOCK_MS = 15 * 60_000;
const MAX_ATTEMPTS = 6;

/** Raised when the recording was deleted while it was being processed. */
class GoneError extends Error {}

async function claimNext(): Promise<Recording | undefined> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(recordingsTable)
      .where(
        and(
          eq(recordingsTable.status, "Processing"),
          lte(recordingsTable.nextAttemptAt, now),
          or(
            isNull(recordingsTable.lockedUntil),
            lt(recordingsTable.lockedUntil, now),
          ),
        ),
      )
      .orderBy(asc(recordingsTable.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!row) return undefined;
    const [claimed] = await tx
      .update(recordingsTable)
      .set({
        attempts: row.attempts + 1,
        lockedUntil: new Date(now.getTime() + LOCK_MS),
      })
      .where(eq(recordingsTable.id, row.id))
      .returning();
    return claimed;
  });
}

async function update(id: string, values: Partial<Recording>) {
  const rows = await db
    .update(recordingsTable)
    .set(values)
    .where(eq(recordingsTable.id, id))
    .returning({ id: recordingsTable.id });
  if (!rows.length) throw new GoneError();
}

/** Saves one finished piece of work, unless the recording was deleted. */
async function saveStep(
  id: string,
  values: Partial<Recording>,
  insert: (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ) => Promise<unknown>,
) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .update(recordingsTable)
      .set({
        ...values,
        // Progress was made, so earlier failures no longer count.
        attempts: 1,
        lockedUntil: new Date(Date.now() + LOCK_MS),
      })
      .where(eq(recordingsTable.id, id))
      .returning({ id: recordingsTable.id });
    if (!rows.length) throw new GoneError();
    await insert(tx);
  });
}

async function transcribe(recording: Recording, tracks: Tracks) {
  const engine = getEngine();
  await engine.check();
  const layout = await findSpeakerChunks(tracks);
  const { chunks, durationSec, channelMode } = layout;
  if (!chunks.length) {
    throw new UserFacingError("No speech was found in this recording.", 422);
  }

  // Chunks are found the same way every time, so an interrupted recording
  // continues where it stopped. Another model or older layout starts again.
  if (
    recording.engine !== engine.name ||
    recording.chunksTotal !== chunks.length ||
    recording.channelMode !== channelMode
  ) {
    await db
      .delete(transcriptSegmentsTable)
      .where(eq(transcriptSegmentsTable.recordingId, recording.id));
  }
  const finished = await db
    .select({
      position: transcriptSegmentsTable.position,
      text: transcriptSegmentsTable.text,
    })
    .from(transcriptSegmentsTable)
    .where(eq(transcriptSegmentsTable.recordingId, recording.id));
  const done = new Map(finished.map((row) => [row.position, row.text]));
  await update(recording.id, {
    durationSec,
    channelMode,
    engine: engine.name,
    chunksTotal: chunks.length,
    chunksDone: done.size,
  });

  for (const [position, chunk] of chunks.entries()) {
    if (done.has(position)) continue;
    const { pcm, gain, startSec, endSec, speaker, overlap } = chunk;
    const text = await transcribeChunk(engine, pcm, { startSec, endSec }, gain);
    await saveStep(recording.id, { chunksDone: done.size + 1 }, (tx) =>
      tx.insert(transcriptSegmentsTable).values({
        recordingId: recording.id,
        position,
        startSec,
        endSec,
        text,
        speaker,
        overlap,
      }),
    );
    done.set(position, text);
  }
  if (![...done.values()].some(Boolean)) {
    throw new UserFacingError("No words were heard in this recording.", 422);
  }

  const ids = [...new Set(chunks.map((chunk) => chunk.speaker))]
    .filter((id) => id !== null)
    .sort((a, b) => a - b);
  const agentChannel = process.env.AGENT_CHANNEL;
  const speakers = assignRoles(
    ids.map((id) => {
      const own = [...chunks.entries()].filter(([, c]) => c.speaker === id);
      return {
        id,
        text: own.map(([position]) => done.get(position)).join(" . "),
        speechSec: own.reduce((sum, [, c]) => sum + c.endSec - c.startSec, 0),
      };
    }),
    channelMode === "separate" &&
      (agentChannel === "left" || agentChannel === "right")
      ? { agentSpeaker: agentChannel === "left" ? 0 : 1 }
      : {},
  );
  await update(recording.id, { speakers });
}

/** The customer's words, one sentence at a time. */
async function analyseText(recording: Recording) {
  const { segments, speakers, sentences } = await loadCall(recording);
  const done = new Set(sentences.map((s) => `${s.segment}.${s.sentence}`));
  const parts = splitLines(toLines(segments, speakers));
  const seen = new Set<number>();
  for (const part of parts) {
    for (const line of part) {
      // The first lines of a part repeat the end of the one before.
      if (line.role !== "customer" || seen.has(line.segment)) continue;
      seen.add(line.segment);
      for (const [index, text] of splitSentences(line.text).entries()) {
        if (done.has(`${line.segment}.${index}`)) continue;
        if (!text.replace("[غير واضح]", "").trim()) continue;
        const textEmotion = await analyseSentence(part, line.segment, text);
        await saveStep(recording.id, {}, (tx) =>
          tx.insert(sentenceEmotionsTable).values({
            recordingId: recording.id,
            segment: line.segment,
            sentence: index,
            text,
            textEmotion,
          }),
        );
      }
    }
  }
}

/** The customer's voice. Returns a note when this part had to be left out. */
async function analyseSound(recording: Recording, tracks: Tracks) {
  const { segments, speakers } = await loadCall(recording);
  const customer = speakers.find((speaker) => speaker.role === "customer");
  const roles = new Map(speakers.map((speaker) => [speaker.id, speaker.role]));
  const own = segments.filter(
    (segment) =>
      segment.speaker !== null &&
      roles.get(segment.speaker) === "customer" &&
      // In mixed audio the other person's voice would be measured as well.
      !(segment.overlap && recording.channelMode === "mixed"),
  );
  let pcm = tracks.mono;
  if (recording.channelMode === "separate") {
    pcm = customer?.id === 0 ? tracks.left : tracks.right;
  }
  try {
    const result = await analyseVoice(pcm, own);
    await saveStep(recording.id, {}, async (tx) => {
      await tx
        .delete(voiceEmotionsTable)
        .where(eq(voiceEmotionsTable.recordingId, recording.id));
      if (!result.segments.length) return;
      await tx.insert(voiceEmotionsTable).values(
        result.segments.map(({ id, voice }) => ({
          recordingId: recording.id,
          segment: id,
          voice,
        })),
      );
    });
    return null;
  } catch (err) {
    if (err instanceof GoneError) throw err;
    logger.error({ err, recordingId: recording.id }, "Voice analysis failed");
    const reason = err instanceof Error ? err.message : "Unknown error.";
    return `The voice was not analysed, so emotions rest on the words alone. ${reason}`;
  }
}

async function createReport(recording: Recording) {
  const { segments, speakers, scored } = await loadCall(recording);
  const model = await modelName();
  const report = await writeReport(
    toLines(segments, speakers),
    describeCourse(scored),
  );
  await saveStep(recording.id, {}, (tx) =>
    tx
      .insert(reportsTable)
      .values({ recordingId: recording.id, model, report })
      .onConflictDoUpdate({
        target: reportsTable.recordingId,
        set: { model, report, createdAt: new Date() },
      }),
  );
}

/** Goes through the stages from where the recording stands. */
async function processRecording(claimed: Recording) {
  let recording = claimed;
  const dir = await mkdtemp(path.join(tmpdir(), "selah-"));
  let decoded: Promise<Tracks> | undefined;
  const tracks = () =>
    (decoded ??= audioPath(recording.storageKey).then((file) =>
      decodeToPcm(file, dir),
    ));

  /** Runs one stage, notes how long it took, and moves on. */
  const run = async (
    next: Stage,
    work: () => Promise<Partial<Recording> | void>,
  ) => {
    const { stage, timings } = recording;
    const started = Date.now();
    const values = await work();
    const seconds = (Date.now() - started) / 1000;
    const [row] = await db
      .update(recordingsTable)
      .set({
        ...values,
        stage: next,
        attempts: 1,
        // Adds up when a stage was interrupted and continued.
        timings: { ...timings, [stage]: (timings[stage] ?? 0) + seconds },
        lockedUntil: new Date(Date.now() + LOCK_MS),
      })
      .where(eq(recordingsTable.id, recording.id))
      .returning();
    if (!row) throw new GoneError();
    recording = row;
  };

  try {
    if (recording.stage === "transcribing") {
      await run("speakers", async () => {
        try {
          await transcribe(recording, await tracks());
        } finally {
          // The next models need this memory.
          await getEngine().release();
        }
      });
    }
    if (recording.stage === "speakers") {
      const known = recording.speakers.some((s) => s.role === "customer");
      if (!known) {
        await update(recording.id, {
          status: "Processed",
          errorMessage: null,
          lockedUntil: null,
          analysisNote:
            "It is not clear who the customer is. Choose the customer below to continue with the emotion analysis.",
        });
        return;
      }
      await run("voice", async () => ({ analysisNote: null }));
    }
    if (recording.stage === "voice") {
      await run("text", async () => ({
        analysisNote: await analyseSound(recording, await tracks()),
      }));
    }
    if (recording.stage === "text" || recording.stage === "report") {
      await startQwen();
    }
    if (recording.stage === "text") {
      await run("report", () => analyseText(recording));
    }
    if (recording.stage === "report") {
      await run("done", () => createReport(recording));
    }
    await update(recording.id, {
      status: "Processed",
      errorMessage: null,
      lockedUntil: null,
    });
  } finally {
    await stopQwen();
    await rm(dir, { recursive: true, force: true });
  }
}

async function handleFailure(recording: Recording, err: unknown) {
  if (err instanceof GoneError) return;
  const [current] = await db
    .select({
      attempts: recordingsTable.attempts,
      stage: recordingsTable.stage,
    })
    .from(recordingsTable)
    .where(eq(recordingsTable.id, recording.id));
  if (!current) return;
  logger.error({ err, recordingId: recording.id }, "Processing failed");

  const retry =
    !(err instanceof UserFacingError) && current.attempts < MAX_ATTEMPTS;
  if (retry) {
    const delay = Math.min(10_000 * 3 ** (current.attempts - 1), 15 * 60_000);
    await update(recording.id, {
      lockedUntil: null,
      nextAttemptAt: new Date(Date.now() + delay),
    });
    return;
  }
  const reason =
    err instanceof UserFacingError || err instanceof TransientError
      ? err.message
      : "Something failed unexpectedly. The server log has the details.";
  // A finished transcript stays usable when only the analysis failed.
  const transcribed = current.stage !== "transcribing";
  await update(recording.id, {
    status: transcribed ? "Processed" : "Failed",
    lockedUntil: null,
    ...(transcribed
      ? { analysisNote: `The analysis stopped. ${reason}` }
      : { errorMessage: reason }),
  });
}

// When off, recordings wait, for example while the models are downloaded.
const enabled = process.env.WORKER !== "off";
let running = false;
let currentId: string | undefined;

/** Processes everything that is due, one recording at a time. */
export async function runWorker() {
  if (running || !enabled) return;
  running = true;
  try {
    for (;;) {
      const recording = await claimNext();
      if (!recording) return;
      currentId = recording.id;
      try {
        await processRecording(recording);
      } catch (err) {
        await handleFailure(recording, err).catch((failure: unknown) => {
          if (!(failure instanceof GoneError)) throw failure;
        });
      }
    }
  } catch (err) {
    logger.error({ err }, "Worker stopped; it will try again");
  } finally {
    running = false;
  }
}

/** Hands unfinished work back at once when the server is stopped. */
async function stopWorker() {
  if (currentId) {
    await db
      .update(recordingsTable)
      .set({ lockedUntil: null })
      .where(
        and(
          eq(recordingsTable.id, currentId),
          eq(recordingsTable.status, "Processing"),
        ),
      )
      .catch((err: unknown) => logger.error({ err }, "Lock was not released"));
  }
  await closeDb().catch(() => {});
  process.exit(0);
}

export async function startWorker() {
  process.once("SIGTERM", () => void stopWorker());
  process.once("SIGINT", () => void stopWorker());
  if (process.env.STOP_WITH_STDIN === "1") {
    // The program that started the server closes this when it ends itself. Unlike
    // signals, this works on every system.
    process.stdin.once("close", () => void stopWorker()).resume();
  }
  if (!enabled) return;
  if (isEmbedded) {
    // No other server can be at work on this database, so locks are left over.
    await db.update(recordingsTable).set({ lockedUntil: null });
  }
  setInterval(() => void runWorker(), POLL_MS).unref();
  void runWorker();
}
