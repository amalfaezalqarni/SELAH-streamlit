import {
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { recordingsTable } from "./recordings";

export const EMOTIONS = [
  "Anger",
  "Frustration",
  "Annoyance",
  "Sadness",
  "Disappointment",
  "Anxiety",
  "Fear",
  "Confusion",
  "Dissatisfaction",
  "Happiness",
  "Satisfaction",
  "Joy",
  "Gratitude",
  "Relief",
  "Neutrality",
] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** Qwen3's reading of one customer sentence. Uses the words only. */
export type TextEmotion = {
  primary: Emotion;
  secondary: Emotion | null;
  /** 0-100: how strong the emotion is. Independent of confidence. */
  intensity: number;
  /** 0-100: how sure the model says it is. Not a measured accuracy. */
  confidence: number;
  /** Words of the sentence that carry emotion in this context. */
  indicators: string[];
  /** The model's own reason, in English. */
  evidence: string;
  appraisal: { goal: string; responsible: string };
  negation: boolean;
  sarcasm: boolean;
};

export type VoiceCue = {
  status: "possible" | "not_detected" | "unclear";
  basis: string;
};

/** What was measured in, or predicted from, the audio of one segment. */
export type VoiceEmotion = {
  model: {
    label: string;
    confidence: number;
    probabilities: Record<string, number>;
    sounds: Record<string, number>;
  };
  prosody: {
    pitchHz: number | null;
    pitchRangeSemitones: number | null;
    levelDb: number;
    wordsPerSecond: number | null;
    pauseShare: number;
    brightnessDb: number;
    tremorSemitones: number | null;
  };
  /** Difference from this customer's own usual voice in this call. */
  relative: {
    pitchSemitones: number | null;
    levelDb: number;
    rateRatio: number | null;
    brightnessDb: number;
  } | null;
  cues: { shouting: VoiceCue; crying: VoiceCue; trembling: VoiceCue };
};

export type CombinedEmotion = {
  primary: Emotion;
  secondary: Emotion | null;
  intensity: number;
  confidence: number;
  agreement: "agrees" | "conflicts" | "no_voice_signal" | "voice_missing";
  needsReview: boolean;
};

export const sentenceEmotionsTable = pgTable(
  "sentence_emotions",
  {
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordingsTable.id, { onDelete: "cascade" }),
    /** Position of the transcript segment that holds the sentence. */
    segment: integer("segment").notNull(),
    sentence: integer("sentence").notNull(),
    text: text("text").notNull(),
    textEmotion: jsonb("text_emotion").$type<TextEmotion>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.recordingId, table.segment, table.sentence] }),
  ],
);

export const voiceEmotionsTable = pgTable(
  "voice_emotions",
  {
    recordingId: uuid("recording_id")
      .notNull()
      .references(() => recordingsTable.id, { onDelete: "cascade" }),
    segment: integer("segment").notNull(),
    voice: jsonb("voice").$type<VoiceEmotion>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.recordingId, table.segment] })],
);

export const ISSUE_CATEGORIES = [
  "technical_fault",
  "billing",
  "delay",
  "repeated_contact",
  "staff_behaviour",
  "product_quality",
  "cancellation_or_refund",
  "information_request",
  "other",
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export type Bilingual = { en: string; ar: string };
/** An AI statement with the transcript segments it rests on. */
export type Supported = Bilingual & { segments: number[] };

export type CallReport = {
  category: IssueCategory;
  summary: Bilingual;
  mainIssue: Supported;
  complaints: Supported[];
  requests: Supported[];
  conclusions: Supported[];
};

export const reportsTable = pgTable("reports", {
  recordingId: uuid("recording_id")
    .primaryKey()
    .references(() => recordingsTable.id, { onDelete: "cascade" }),
  model: text("model").notNull(),
  report: jsonb("report").$type<CallReport>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
