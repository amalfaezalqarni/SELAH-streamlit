import { Router, type IRouter } from "express";
import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import {
  db,
  EMOTIONS,
  recordingsTable,
  reportsTable,
  sentenceEmotionsTable,
  usersTable,
  voiceEmotionsTable,
  type Emotion,
  type IssueCategory,
} from "@workspace/db";
import { UserFacingError } from "../lib/errors";
import { isUuid } from "../lib/ids";
import {
  combine,
  describeCourse,
  toneOf,
  type ScoredSentence,
} from "../lib/insights";

const router: IRouter = Router();

function readDate(value: unknown) {
  if (value === undefined || value === "") return undefined;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new UserFacingError("Invalid date.");
  return date;
}

const average = (values: number[]) =>
  values.length
    ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)
    : null;

/** `from` and `to` are exact moments, so the browser decides the time zone. */
router.get("/analytics", async (req, res) => {
  const { employeeId, emotion } = req.query;
  const from = readDate(req.query.from);
  const to = readDate(req.query.to);
  if (employeeId && !isUuid(String(employeeId))) {
    throw new UserFacingError("Invalid employee.");
  }
  if (emotion && !EMOTIONS.includes(emotion as Emotion)) {
    throw new UserFacingError("Invalid emotion.");
  }

  const calls = await db
    .select({
      id: recordingsTable.id,
      fileName: recordingsTable.fileName,
      createdAt: recordingsTable.createdAt,
      durationSec: recordingsTable.durationSec,
      employeeId: recordingsTable.employeeId,
      employeeName: usersTable.displayName,
      report: reportsTable.report,
    })
    .from(recordingsTable)
    .innerJoin(reportsTable, eq(reportsTable.recordingId, recordingsTable.id))
    .leftJoin(usersTable, eq(usersTable.id, recordingsTable.employeeId))
    .where(
      and(
        eq(recordingsTable.stage, "done"),
        from && gte(recordingsTable.createdAt, from),
        to && lt(recordingsTable.createdAt, to),
        employeeId
          ? eq(recordingsTable.employeeId, String(employeeId))
          : undefined,
      ),
    )
    .orderBy(desc(recordingsTable.createdAt));

  const ids = calls.map((call) => call.id);
  const [sentences, voices] = ids.length
    ? await Promise.all([
        db
          .select()
          .from(sentenceEmotionsTable)
          .where(inArray(sentenceEmotionsTable.recordingId, ids))
          .orderBy(
            sentenceEmotionsTable.segment,
            sentenceEmotionsTable.sentence,
          ),
        db
          .select()
          .from(voiceEmotionsTable)
          .where(inArray(voiceEmotionsTable.recordingId, ids)),
      ])
    : [[], []];
  const voiceOf = new Map(
    voices.map((row) => [`${row.recordingId}.${row.segment}`, row.voice]),
  );
  const byCall = new Map<string, ScoredSentence[]>();
  for (const row of sentences) {
    const voice = voiceOf.get(`${row.recordingId}.${row.segment}`) ?? null;
    const list = byCall.get(row.recordingId) ?? [];
    list.push({
      segment: row.segment,
      sentence: row.sentence,
      startSec: 0,
      combined: combine(row.textEmotion, voice),
    });
    byCall.set(row.recordingId, list);
  }

  const analysed = calls
    .map((call) => {
      const own = byCall.get(call.id) ?? [];
      const { dominant, satisfaction } = describeCourse(own);
      return {
        id: call.id,
        fileName: call.fileName,
        createdAt: call.createdAt.toISOString(),
        durationSec: call.durationSec,
        employeeId: call.employeeId,
        employeeName: call.employeeName,
        category: call.report.category,
        mainIssue: {
          en: call.report.mainIssue.en,
          ar: call.report.mainIssue.ar,
        },
        dominant,
        satisfaction,
        complaints: call.report.complaints.length,
        needsReview: own.filter((s) => s.combined.needsReview).length,
        emotions: own.map((s) => s.combined.primary),
      };
    })
    .filter((call) => !emotion || call.emotions.includes(emotion as Emotion));

  const emotionCounts = new Map<
    Emotion,
    { sentences: number; calls: number }
  >();
  const categories = new Map<IssueCategory, number>();
  const employees = new Map<string, typeof analysed>();
  for (const call of analysed) {
    for (const value of call.emotions) {
      const entry = emotionCounts.get(value) ?? { sentences: 0, calls: 0 };
      entry.sentences += 1;
      emotionCounts.set(value, entry);
    }
    for (const value of new Set(call.emotions)) {
      emotionCounts.get(value)!.calls += 1;
    }
    // Plain questions are not complaints.
    if (call.complaints) {
      categories.set(call.category, (categories.get(call.category) ?? 0) + 1);
    }
    if (call.employeeId) {
      const list = employees.get(call.employeeId) ?? [];
      list.push(call);
      employees.set(call.employeeId, list);
    }
  }
  const scores = (list: typeof analysed) =>
    list.flatMap((call) => call.satisfaction ?? []);
  const negativeEnding = (list: typeof analysed) =>
    list.filter((call) => (call.satisfaction ?? 50) < 40).length;

  res.json({
    totalCalls: analysed.length,
    totalSeconds: analysed.reduce((sum, c) => sum + (c.durationSec ?? 0), 0),
    satisfaction: average(scores(analysed)),
    negativeEndings: negativeEnding(analysed),
    emotions: [...emotionCounts]
      .map(([name, counts]) => ({
        emotion: name,
        tone: toneOf(name),
        ...counts,
      }))
      .sort((a, b) => b.sentences - a.sentences),
    complaints: [...categories]
      .map(([category, count]) => ({ category, calls: count }))
      .sort((a, b) => b.calls - a.calls),
    employees: [...employees.values()]
      .map((list) => ({
        id: list[0]!.employeeId!,
        name: list[0]!.employeeName ?? "",
        calls: list.length,
        satisfaction: average(scores(list)),
        negativeEndings: negativeEnding(list),
      }))
      .sort((a, b) => b.calls - a.calls),
    calls: analysed.map(({ emotions: _emotions, ...call }) => call),
  });
});

export default router;
