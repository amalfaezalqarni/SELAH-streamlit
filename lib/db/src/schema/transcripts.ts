import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { recordingsTable } from "./recordings";

/**
 * One row per speech chunk. Empty text means the model heard no words there;
 * the row is kept so that an interrupted job knows the chunk is finished.
 */
export const transcriptSegmentsTable = pgTable(
  "transcript_segments",
  {
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordingsTable.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    startSec: doublePrecision("start_sec").notNull(),
    endSec: doublePrecision("end_sec").notNull(),
    text: text("text").notNull(),
    /** Null when the speech could not be given to any speaker. */
    speaker: integer("speaker"),
    /** Someone else was talking during part of this segment. */
    overlap: boolean("overlap").notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.recordingId, table.position] })],
);

export type TranscriptSegment = typeof transcriptSegmentsTable.$inferSelect;
