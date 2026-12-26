import type { SpeakerRole, Speaker, TranscriptSegment } from "@workspace/db";

/** About 3,000 tokens of Arabic, which leaves room for the instructions. */
const MAX_PART_CHARS = 6000;

export type Line = {
  segment: number;
  role: SpeakerRole;
  text: string;
};

export function toLines(
  segments: TranscriptSegment[],
  speakers: Speaker[],
): Line[] {
  const roles = new Map(speakers.map((speaker) => [speaker.id, speaker.role]));
  return segments
    .filter((segment) => segment.text)
    .map((segment) => ({
      segment: segment.position,
      role:
        segment.speaker === null
          ? "unknown"
          : (roles.get(segment.speaker) ?? "unknown"),
      text: segment.text,
    }));
}

export const ROLE_LABELS = {
  customer: "CUSTOMER",
  employee: "Employee",
  unknown: "Unknown",
};

export const formatLines = (lines: Line[]) =>
  lines
    .map((line) => `[${line.segment}] ${ROLE_LABELS[line.role]}: ${line.text}`)
    .join("\n");

/** Long calls are read in parts that fit the model. */
export function splitLines(lines: Line[], maxChars = MAX_PART_CHARS): Line[][] {
  const parts: Line[][] = [];
  let size = Infinity;
  for (const line of lines) {
    if (size + line.text.length > maxChars) {
      // The last lines come along, so the next part is not without context.
      parts.push(parts.at(-1)?.slice(-6) ?? []);
      size = parts.at(-1)!.reduce((sum, l) => sum + l.text.length, 0);
    }
    parts.at(-1)!.push(line);
    size += line.text.length;
  }
  return parts;
}

const MAX_SENTENCE_WORDS = 30;
const MIN_SENTENCE_WORDS = 3;

const words = (text: string) => text.split(/\s+/).filter(Boolean);

/** Sentences of one segment. Speech recognition does not always punctuate. */
export function splitSentences(text: string): string[] {
  const pieces = text
    .split(/(?<=[.!?؟؛…])\s+|\n+/)
    .flatMap((sentence) =>
      words(sentence).length > MAX_SENTENCE_WORDS
        ? sentence.split(/(?<=[،,])\s+/)
        : [sentence],
    )
    .flatMap((sentence) => {
      const list = words(sentence);
      const count = Math.ceil(list.length / MAX_SENTENCE_WORDS);
      const size = Math.ceil(list.length / Math.max(count, 1));
      return Array.from({ length: count }, (_, i) =>
        list.slice(i * size, (i + 1) * size).join(" "),
      );
    });
  // "Yes." or "Okay." means little alone, so it stays with its neighbour.
  const sentences: string[] = [];
  for (const piece of pieces) {
    const last = sentences.at(-1);
    const short =
      last !== undefined &&
      Math.min(words(last).length, words(piece).length) < MIN_SENTENCE_WORDS;
    if (short) sentences[sentences.length - 1] = `${last} ${piece}`;
    else sentences.push(piece);
  }
  return sentences;
}
