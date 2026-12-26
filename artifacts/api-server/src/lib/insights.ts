import type {
  CombinedEmotion,
  Emotion,
  TextEmotion,
  VoiceEmotion,
} from "@workspace/db";

/**
 * Everything here is plain arithmetic on saved results. The numbers are
 * reasoned choices, not values fitted to labelled Arabic calls.
 */

export type Tone = "positive" | "negative" | "neutral";

const TONES: Record<Emotion, Tone> = {
  Anger: "negative",
  Frustration: "negative",
  Annoyance: "negative",
  Sadness: "negative",
  Disappointment: "negative",
  Anxiety: "negative",
  Fear: "negative",
  Dissatisfaction: "negative",
  Confusion: "neutral",
  Neutrality: "neutral",
  Happiness: "positive",
  Satisfaction: "positive",
  Joy: "positive",
  Gratitude: "positive",
  Relief: "positive",
};
export const toneOf = (emotion: Emotion): Tone => TONES[emotion];

const VOICE_TONES: Record<string, Tone> = {
  happy: "positive",
  sad: "negative",
  angry: "negative",
  fearful: "negative",
  disgusted: "negative",
};
const MIN_VOICE_CONFIDENCE = 0.5;

/**
 * The words decide the emotion. The voice model is weak on Arabic, so the
 * voice may only make that result a little more or less certain.
 */
export function combine(
  text: TextEmotion,
  voice: VoiceEmotion | null,
): CombinedEmotion {
  const voiceTone =
    voice && voice.model.confidence >= MIN_VOICE_CONFIDENCE
      ? VOICE_TONES[voice.model.label]
      : undefined;
  const tone = toneOf(text.primary);
  let agreement: CombinedEmotion["agreement"] = "no_voice_signal";
  if (!voice) agreement = "voice_missing";
  else if (voiceTone) agreement = voiceTone === tone ? "agrees" : "conflicts";

  const change = { agrees: 5, conflicts: -15 }[agreement as string] ?? 0;
  const confidence = Math.max(0, Math.min(95, text.confidence + change));
  // A raised voice says how strongly anger is shown, never that it is anger.
  const raised =
    voice?.cues.shouting.status === "possible" &&
    ["Anger", "Frustration", "Annoyance"].includes(text.primary);
  return {
    primary: text.primary,
    secondary: text.secondary,
    intensity: Math.min(100, text.intensity + (raised ? 10 : 0)),
    confidence,
    agreement,
    needsReview: agreement === "conflicts" || text.sarcasm || confidence < 50,
  };
}

export type ScoredSentence = {
  segment: number;
  sentence: number;
  startSec: number;
  combined: CombinedEmotion;
};

const signed = ({ primary, intensity }: CombinedEmotion) =>
  ({ positive: 1, negative: -1, neutral: 0 })[toneOf(primary)] * intensity;

/** The emotion with the most weight, counting how strong and sure it was. */
export function dominantEmotion(sentences: ScoredSentence[]): Emotion | null {
  const totals = new Map<Emotion, number>();
  for (const { combined } of sentences) {
    const weight =
      // Small, so that neutral only wins when little else was expressed.
      Math.max(combined.intensity, 5) * (combined.confidence / 100);
    totals.set(combined.primary, (totals.get(combined.primary) ?? 0) + weight);
  }
  return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export type Phase = {
  part: "start" | "middle" | "end";
  emotion: Emotion;
  intensity: number;
};
export type Turn = {
  segment: number;
  sentence: number;
  startSec: number;
  from: Emotion;
  to: Emotion;
};
export type Course = {
  phases: Phase[];
  /** Moments where the customer went from a good to a bad tone or back. */
  turns: Turn[];
  dominant: Emotion | null;
  /**
   * 0-100, 50 is neutral: the tone of the customer's last third of the call.
   * An estimate, not a survey answer.
   */
  satisfaction: number | null;
};

export function describeCourse(sentences: ScoredSentence[]): Course {
  if (!sentences.length) {
    return { phases: [], turns: [], dominant: null, satisfaction: null };
  }
  const size = Math.max(1, Math.ceil(sentences.length / 3));
  const phases = (["start", "middle", "end"] as const).flatMap((part, i) => {
    const slice = sentences.slice(i * size, (i + 1) * size);
    const emotion = dominantEmotion(slice);
    if (!emotion) return [];
    const same = slice.filter((s) => s.combined.primary === emotion);
    const sum = same.reduce((total, s) => total + s.combined.intensity, 0);
    return [{ part, emotion, intensity: Math.round(sum / same.length) }];
  });

  const turns: Turn[] = [];
  let before: ScoredSentence | undefined;
  for (const sentence of sentences) {
    const value = signed(sentence.combined);
    if (Math.abs(value) < 30) continue;
    if (before && Math.sign(signed(before.combined)) !== Math.sign(value)) {
      turns.push({
        segment: sentence.segment,
        sentence: sentence.sentence,
        startSec: sentence.startSec,
        from: before.combined.primary,
        to: sentence.combined.primary,
      });
    }
    before = sentence;
  }

  const last = sentences.slice(-size);
  const tone = last.reduce((sum, s) => sum + signed(s.combined), 0);
  return {
    phases,
    turns,
    dominant: dominantEmotion(sentences),
    satisfaction: Math.round(50 + tone / last.length / 2),
  };
}
