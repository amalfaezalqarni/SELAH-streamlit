import { randomUUID } from "node:crypto";
import { open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Router, type IRouter, type Request } from "express";
import multer from "multer";
import { and, asc, desc, eq, ne, or } from "drizzle-orm";
import {
  db,
  recordingsTable,
  reportsTable,
  sentenceEmotionsTable,
  SPEAKER_ROLES,
  transcriptSegmentsTable,
  usersTable,
  voiceEmotionsTable,
  type Recording,
  type Speaker,
} from "@workspace/db";
import { requireSupervisor } from "../lib/auth";
import { loadCall } from "../lib/call";
import { UserFacingError } from "../lib/errors";
import { isUuid } from "../lib/ids";
import { describeCourse } from "../lib/insights";
import { logger } from "../lib/logger";
import { audioPath, deleteAudio, saveAudio } from "../lib/storage";
import { askMlService } from "../lib/voice";
import { runWorker } from "../lib/worker";

const router: IRouter = Router();

const AUDIO_TYPES: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
};
export const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB ?? 500);

const upload = multer({
  dest: tmpdir(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  // Without this, Arabic file names arrive garbled.
  defParamCharset: "utf8",
});

/** The first bytes must match the file extension. */
async function looksLikeAudio(file: string, ext: string) {
  const handle = await open(file, "r");
  try {
    const head = Buffer.alloc(12);
    await handle.read(head, 0, 12, 0);
    const text = head.toString("latin1");
    if (ext === ".wav") return /^(RIFF|RF64)....WAVE/s.test(text);
    if (ext === ".m4a") return text.slice(4, 8) === "ftyp";
    return text.startsWith("ID3") || (head[0] === 0xff && head[1]! >= 0xe0);
  } finally {
    await handle.close();
  }
}

function toApi(row: Recording) {
  return {
    id: row.id,
    fileName: row.fileName,
    createdAt: row.createdAt.toISOString(),
    sizeBytes: row.sizeBytes,
    status: row.status,
    errorMessage: row.errorMessage,
    durationSec: row.durationSec,
    chunksTotal: row.chunksTotal,
    chunksDone: row.chunksDone,
    engine: row.engine,
    stage: row.stage,
    analysisNote: row.analysisNote,
    employeeId: row.employeeId,
    reportShared: row.reportShared,
  };
}

/** Employees only ever reach recordings of their own calls. */
const isOwn = (row: Recording, userId: string) =>
  row.employeeId === userId || row.uploadedBy === userId;

async function findRecording(req: Request): Promise<Recording> {
  const id = String(req.params.id);
  const [row] = isUuid(id)
    ? await db.select().from(recordingsTable).where(eq(recordingsTable.id, id))
    : [];
  const user = req.user!;
  // The same answer for both cases, so ids of other calls can't be guessed.
  if (!row || (user.role !== "supervisor" && !isOwn(row, user.id))) {
    throw new UserFacingError("Recording not found.", 404);
  }
  return row;
}

router.get("/recordings", async (req, res) => {
  const user = req.user!;
  const rows = await db
    .select()
    .from(recordingsTable)
    .where(
      user.role === "supervisor"
        ? undefined
        : or(
            eq(recordingsTable.employeeId, user.id),
            eq(recordingsTable.uploadedBy, user.id),
          ),
    )
    .orderBy(desc(recordingsTable.createdAt));
  res.json(rows.map(toApi));
});

router.post("/recordings", upload.single("file"), async (req, res) => {
  const user = req.user!;
  const file = req.file;
  if (!file) throw new UserFacingError("Choose an audio file to upload.");
  try {
    const ext = path.extname(file.originalname).toLowerCase();
    const contentType = AUDIO_TYPES[ext];
    if (!contentType || !(await looksLikeAudio(file.path, ext))) {
      throw new UserFacingError("Please upload WAV, MP3, or M4A audio.", 415);
    }
    const id = randomUUID();
    const storageKey = `${id}${ext}`;
    await saveAudio(storageKey, file.path);
    const [row] = await db
      .insert(recordingsTable)
      .values({
        id,
        fileName: path.basename(file.originalname),
        contentType,
        sizeBytes: file.size,
        storageKey,
        uploadedBy: user.id,
        // Employees start the analysis themselves.
        ...(user.role === "employee"
          ? { employeeId: user.id, status: "Uploaded" as const }
          : {}),
      })
      .returning()
      .catch(async (err: unknown) => {
        await deleteAudio(storageKey).catch(() => {});
        throw err;
      });
    res.status(201).json(toApi(row!));
    if (row!.status === "Processing") void runWorker();
  } finally {
    await rm(file.path, { force: true });
  }
});

router.get("/recordings/:id/audio", async (req, res) => {
  const row = await findRecording(req);
  // sendFile answers range requests, which players need for seeking.
  res.sendFile(await audioPath(row.storageKey), {
    dotfiles: "allow",
    headers: {
      "Content-Type": row.contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
});

router.get("/recordings/:id/transcript", async (req, res) => {
  const row = await findRecording(req);
  const segments = await db
    .select({
      startSec: transcriptSegmentsTable.startSec,
      endSec: transcriptSegmentsTable.endSec,
      text: transcriptSegmentsTable.text,
      speaker: transcriptSegmentsTable.speaker,
      overlap: transcriptSegmentsTable.overlap,
    })
    .from(transcriptSegmentsTable)
    .where(
      and(
        eq(transcriptSegmentsTable.recordingId, row.id),
        ne(transcriptSegmentsTable.text, ""),
      ),
    )
    .orderBy(asc(transcriptSegmentsTable.position));
  const roles = new Map(row.speakers.map((s) => [s.id, s.role]));
  res.json({
    status: row.status,
    engine: row.engine,
    segments: segments.map((segment) => ({
      ...segment,
      role: roles.get(segment.speaker ?? -1) ?? "unknown",
    })),
  });
});

async function queue(
  row: Recording,
  values: Partial<Recording> = {},
  database: Pick<typeof db, "update"> = db,
) {
  const [updated] = await database
    .update(recordingsTable)
    .set({
      status: "Processing",
      errorMessage: null,
      analysisNote: null,
      attempts: 0,
      lockedUntil: null,
      nextAttemptAt: new Date(),
      ...values,
    })
    .where(
      and(
        eq(recordingsTable.id, row.id),
        // Never interrupts a recording that is being processed.
        ne(recordingsTable.status, "Processing"),
      ),
    )
    .returning();
  if (!updated) {
    throw new UserFacingError(
      "This recording is already being processed.",
      409,
    );
  }
  return updated;
}

router.post("/recordings/:id/retry", async (req, res) => {
  const row = await findRecording(req);
  if (row.status !== "Failed") {
    throw new UserFacingError("Only failed recordings can be retried.", 409);
  }
  res.json(toApi(await queue(row)));
  void runWorker();
});

/** Starts a new recording, or continues an analysis that stopped. */
router.post("/recordings/:id/analyze", async (req, res) => {
  const row = await findRecording(req);
  if (row.stage === "done") {
    throw new UserFacingError("This recording is already analysed.", 409);
  }
  res.json(toApi(await queue(row)));
  void runWorker();
});

/** Lets a person say who is who, after which the analysis runs again. */
router.put("/recordings/:id/speakers", async (req, res) => {
  const row = await findRecording(req);
  if (row.stage === "transcribing") {
    throw new UserFacingError("The transcript is not ready yet.", 409);
  }
  const roles = ((req.body ?? {}) as { roles?: unknown }).roles;
  if (!Array.isArray(roles) || roles.length !== row.speakers.length) {
    throw new UserFacingError("Choose a role for every speaker.");
  }
  const speakers = row.speakers.map((speaker, i): Speaker => {
    const role = SPEAKER_ROLES.find((r) => r === roles[i]);
    if (!role) throw new UserFacingError("Invalid role.");
    if (role === speaker.role) return speaker;
    return {
      ...speaker,
      role,
      confidence: role === "unknown" ? 0 : 1,
      evidence: ["Set by a person"],
      source: "person",
    };
  });
  const customers = speakers.filter((s) => s.role === "customer");
  if (!customers.length) {
    throw new UserFacingError("Choose who the customer is.");
  }
  const updated = await db.transaction(async (tx) => {
    const queued = await queue(row, { speakers, stage: "speakers" }, tx);
    for (const table of [
      sentenceEmotionsTable,
      voiceEmotionsTable,
      reportsTable,
    ]) {
      await tx.delete(table).where(eq(table.recordingId, row.id));
    }
    return queued;
  });
  res.json(toApi(updated));
  void runWorker();
});

router.patch("/recordings/:id", requireSupervisor, async (req, res) => {
  const row = await findRecording(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const values: Partial<Recording> = {};
  if (typeof body.reportShared === "boolean") {
    values.reportShared = body.reportShared;
  }
  if (body.employeeId === null) values.employeeId = null;
  else if (body.employeeId !== undefined) {
    const id = String(body.employeeId);
    const [employee] = isUuid(id)
      ? await db.select().from(usersTable).where(eq(usersTable.id, id))
      : [];
    if (employee?.role !== "employee") {
      throw new UserFacingError("Employee not found.", 404);
    }
    values.employeeId = id;
  }
  // A report shared with one employee is not passed on to the next.
  if (values.employeeId !== undefined && values.employeeId !== row.employeeId) {
    values.reportShared ??= false;
  }
  if (!Object.keys(values).length)
    throw new UserFacingError("Nothing to change.");
  const [updated] = await db
    .update(recordingsTable)
    .set(values)
    .where(eq(recordingsTable.id, row.id))
    .returning();
  res.json(toApi(updated!));
});

const mayReadReport = (req: Request, row: Recording) =>
  req.user!.role === "supervisor" ||
  (row.reportShared && row.employeeId === req.user!.id);

async function loadAnalysis(req: Request) {
  const row = await findRecording(req);
  const call = await loadCall(row);
  const [employee] = row.employeeId
    ? await db
        .select({ name: usersTable.displayName })
        .from(usersTable)
        .where(eq(usersTable.id, row.employeeId))
    : [];
  const voices = new Map(call.voices.map((v) => [v.segment, v.voice]));
  const roles = new Map(row.speakers.map((s) => [s.id, s.role]));
  return {
    recording: toApi(row),
    employeeName: employee?.name ?? null,
    channelMode: row.channelMode,
    speakers: row.speakers,
    segments: call.segments
      .filter((segment) => segment.text)
      .map((segment) => ({
        id: segment.position,
        startSec: segment.startSec,
        endSec: segment.endSec,
        text: segment.text,
        speaker: segment.speaker,
        role: roles.get(segment.speaker ?? -1) ?? ("unknown" as const),
        overlap: segment.overlap,
        voice: voices.get(segment.position) ?? null,
        sentences: call.scored
          .filter((sentence) => sentence.segment === segment.position)
          .map(({ sentence, text, textEmotion, combined }) => ({
            id: sentence,
            text,
            textEmotion,
            combined,
          })),
      })),
    course: describeCourse(call.scored),
    timings: row.timings,
    report:
      call.report && mayReadReport(req, row)
        ? {
            ...call.report.report,
            model: call.report.model,
            createdAt: call.report.createdAt.toISOString(),
          }
        : null,
    // Tells an employee that a report exists without showing it.
    reportStatus: !call.report
      ? ("not_ready" as const)
      : mayReadReport(req, row)
        ? ("available" as const)
        : ("not_shared" as const),
  };
}

router.get("/recordings/:id/analysis", async (req, res) => {
  res.json(await loadAnalysis(req));
});

router.get("/recordings/:id/report.pdf", async (req, res) => {
  const analysis = await loadAnalysis(req);
  if (!analysis.report) {
    throw new UserFacingError("This report is not available.", 404);
  }
  const language = req.query.lang === "ar" ? "ar" : "en";
  const pdf = await askMlService("/report.pdf", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...analysis, language }),
  });
  res
    .type("application/pdf")
    .setHeader(
      "Content-Disposition",
      `attachment; filename="selah-report-${analysis.recording.id.slice(0, 8)}-${language}.pdf"`,
    );
  res.send(Buffer.from(await pdf.arrayBuffer()));
});

router.delete("/recordings/:id", async (req, res) => {
  const row = await findRecording(req);
  if (req.user!.role !== "supervisor" && row.status !== "Uploaded") {
    throw new UserFacingError(
      "Only a supervisor can delete an analysed recording.",
      403,
    );
  }
  await db.delete(recordingsTable).where(eq(recordingsTable.id, row.id));
  // The row is gone either way; a leftover file is logged, not shown.
  await deleteAudio(row.storageKey).catch((err: unknown) =>
    logger.error({ err, storageKey: row.storageKey }, "Audio was not deleted"),
  );
  res.status(204).end();
});

export default router;
