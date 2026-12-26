import { asc, eq } from "drizzle-orm";
import {
  db,
  recordingsTable,
  reportsTable,
  sentenceEmotionsTable,
  transcriptSegmentsTable,
  voiceEmotionsTable,
  type Recording,
} from "@workspace/db";
import { combine } from "./insights";

/** Everything saved about one call, with words and voice combined. */
export async function loadCall({ id }: Pick<Recording, "id">) {
  const [recordings, segments, sentences, voices, reports] = await Promise.all([
    db
      .select({ speakers: recordingsTable.speakers })
      .from(recordingsTable)
      .where(eq(recordingsTable.id, id)),
    db
      .select()
      .from(transcriptSegmentsTable)
      .where(eq(transcriptSegmentsTable.recordingId, id))
      .orderBy(asc(transcriptSegmentsTable.position)),
    db
      .select()
      .from(sentenceEmotionsTable)
      .where(eq(sentenceEmotionsTable.recordingId, id))
      .orderBy(
        asc(sentenceEmotionsTable.segment),
        asc(sentenceEmotionsTable.sentence),
      ),
    db
      .select()
      .from(voiceEmotionsTable)
      .where(eq(voiceEmotionsTable.recordingId, id))
      .orderBy(asc(voiceEmotionsTable.segment)),
    db.select().from(reportsTable).where(eq(reportsTable.recordingId, id)),
  ]);
  const starts = new Map(segments.map((s) => [s.position, s.startSec]));
  const voiceOf = new Map(voices.map((row) => [row.segment, row.voice]));
  const scored = sentences.map(({ segment, sentence, text, textEmotion }) => ({
    segment,
    sentence,
    startSec: starts.get(segment) ?? 0,
    text,
    textEmotion,
    combined: combine(textEmotion, voiceOf.get(segment) ?? null),
  }));
  return {
    speakers: recordings[0]?.speakers ?? [],
    segments,
    sentences,
    voices,
    scored,
    report: reports[0] ?? null,
  };
}
