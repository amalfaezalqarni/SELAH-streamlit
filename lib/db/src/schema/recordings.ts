import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const RECORDING_STATUSES = [
  "Uploaded",
  "Processing",
  "Processed",
  "Failed",
] as const;

/** The step a recording is in, or stopped at. */
export const STAGES = [
  "transcribing",
  /** Waiting for a person to say who the customer is. */
  "speakers",
  "voice",
  "text",
  "report",
  "done",
] as const;
export type Stage = (typeof STAGES)[number];

export const SPEAKER_ROLES = ["customer", "employee", "unknown"] as const;
export type SpeakerRole = (typeof SPEAKER_ROLES)[number];

export type Speaker = {
  id: number;
  role: SpeakerRole;
  /** 0-1; how strong the evidence for the role is. */
  confidence: number;
  /** Why the role was given, in plain words. */
  evidence: string[];
  source: "words" | "channel" | "person";
  speechSec: number;
};

export const recordingsTable = pgTable("recordings", {
  id: uuid("id").primaryKey().defaultRandom(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storageKey: text("storage_key").notNull(),
  status: text("status", { enum: RECORDING_STATUSES })
    .notNull()
    .default("Processing"),
  stage: text("stage", { enum: STAGES }).notNull().default("transcribing"),
  uploadedBy: uuid("uploaded_by").references(() => usersTable.id, {
    onDelete: "set null",
  }),
  /** The employee who handled the call. */
  employeeId: uuid("employee_id").references(() => usersTable.id, {
    onDelete: "set null",
  }),
  /** Whether that employee may open the final report. */
  reportShared: boolean("report_shared").notNull().default(false),
  /** separate: one speaker per stereo channel. mixed: voices share the audio. */
  channelMode: text("channel_mode", { enum: ["separate", "mixed"] }),
  speakers: jsonb("speakers").$type<Speaker[]>().notNull().default([]),
  /** Seconds spent in each step. */
  timings: jsonb("timings")
    .$type<Record<string, number>>()
    .notNull()
    .default({}),
  /** Why the analysis stopped early, when the transcript itself is fine. */
  analysisNote: text("analysis_note"),
  /** Shown to the user when status is Failed. */
  errorMessage: text("error_message"),
  durationSec: doublePrecision("duration_sec"),
  /** Speech chunks found in the audio, and how many are transcribed so far. */
  chunksTotal: integer("chunks_total"),
  chunksDone: integer("chunks_done").notNull().default(0),
  /** The model that actually produced the transcript. */
  engine: text("engine"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  /** Held by the worker that is processing this row; expires if it dies. */
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Recording = typeof recordingsTable.$inferSelect;
