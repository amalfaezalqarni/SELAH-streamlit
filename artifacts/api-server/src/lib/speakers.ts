import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  chunkRegions,
  FRAME_SEC,
  measureLevels,
  speechRegions,
  type Chunk,
  type Levels,
  type Span,
  type Tracks,
} from "./audio";
import { UserFacingError } from "./errors";
import { fromRoot } from "./paths";

/** A channel counts as someone's own when it is this much louder. */
const SEPARATION_DB = 10;
/** Two people talking for at least this long marks a segment as overlapping. */
const MIN_OVERLAP_SEC = 0.3;
/** Shorter changes of speaker are taken as mistakes of the model. */
const MIN_TURN_SEC = 0.3;

export type SpeakerChunk = Chunk & {
  /** Null when no speaker could be told apart. */
  speaker: number | null;
  overlap: boolean;
  /** The file to transcribe this chunk from. */
  pcm: string;
  gain: number;
};
export type Layout = {
  channelMode: "separate" | "mixed";
  durationSec: number;
  chunks: SpeakerChunk[];
};

const isLoud = (track: Levels) => (frame: number) =>
  track.threshold !== null && (track.levels[frame] ?? -100) >= track.threshold;

/**
 * Whether each channel holds one side of the call. Many "stereo" files are one
 * mix stored twice, or have both voices on both sides.
 */
export function channelsAreSeparate(left: Levels, right: Levels): boolean {
  if (left.threshold === null || right.threshold === null) return false;
  const leftLoud = isLoud(left);
  const rightLoud = isLoud(right);
  let loud = 0;
  let leftOnly = 0;
  let rightOnly = 0;
  for (let i = 0; i < left.levels.length; i += 1) {
    if (!leftLoud(i) && !rightLoud(i)) continue;
    loud += 1;
    const difference = left.levels[i]! - (right.levels[i] ?? -100);
    if (difference >= SEPARATION_DB) leftOnly += 1;
    else if (difference <= -SEPARATION_DB) rightOnly += 1;
  }
  return (
    (leftOnly + rightOnly) / loud >= 0.7 &&
    Math.min(leftOnly, rightOnly) / loud >= 0.03
  );
}

type Turn = Span & { speaker: number | null };

/** Joins stretches of speech until someone else speaks in between. */
function toTurns(spans: Turn[]): (Turn & { regions: Span[] })[] {
  const turns: (Turn & { regions: Span[] })[] = [];
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const last = turns.at(-1);
    const region = { from: span.from, to: span.to };
    if (last && last.speaker === span.speaker) {
      last.to = Math.max(last.to, span.to);
      last.regions.push(region);
    } else {
      turns.push({ ...span, regions: [region] });
    }
  }
  return turns;
}

function layoutSeparate(tracks: Tracks, left: Levels, right: Levels): Layout {
  const sides = [
    { own: left, other: right, pcm: tracks.left },
    { own: right, other: left, pcm: tracks.right },
  ];
  const end = left.levels.length;
  // Quieter speech on the other side is that person leaking into this channel.
  const speaking = sides.map(({ own, other }) => {
    const loud = isLoud(own);
    return (i: number) =>
      loud(i) && own.levels[i]! > (other.levels[i] ?? -100) - SEPARATION_DB;
  });
  const spans = speaking.flatMap((isSpeech, speaker) =>
    speechRegions(isSpeech, { from: 0, to: end })
      .filter((region) => (region.to - region.from) * FRAME_SEC >= 0.15)
      .map((region) => ({ ...region, speaker })),
  );
  const chunks = toTurns(spans).flatMap((turn) => {
    const { own, pcm } = sides[turn.speaker!]!;
    const other = speaking[1 - turn.speaker!]!;
    // The other voice is on the other channel, so padding is always safe.
    return chunkRegions(turn.regions, own.levels, { from: 0, to: end }).map(
      (chunk) => ({
        ...chunk,
        speaker: turn.speaker,
        overlap: overlaps(chunk, other),
        pcm,
        gain: own.gain,
      }),
    );
  });
  chunks.sort((a, b) => a.startSec - b.startSec);
  return { channelMode: "separate", durationSec: left.durationSec, chunks };
}

function overlaps(chunk: Chunk, isOther: (frame: number) => boolean) {
  let frames = 0;
  const to = Math.floor(chunk.endSec / FRAME_SEC);
  for (let i = Math.ceil(chunk.startSec / FRAME_SEC); i < to; i += 1) {
    if (isOther(i)) frames += 1;
  }
  return frames * FRAME_SEC >= MIN_OVERLAP_SEC;
}

export type Diarized = { start: number; end: number; speaker: number };

/** Exported for tests. */
export function layoutMixed(
  segments: Diarized[],
  mono: Levels,
  pcm: string,
): Layout {
  const count = mono.levels.length;
  const active: number[][] = Array.from({ length: count }, () => []);
  for (const segment of segments) {
    const to = Math.min(Math.ceil(segment.end / FRAME_SEC), count);
    for (let i = Math.floor(segment.start / FRAME_SEC); i < to; i += 1) {
      if (!active[i]!.includes(segment.speaker)) {
        active[i]!.push(segment.speaker);
      }
    }
  }

  // One speaker per frame. In an overlap, whoever was already talking keeps
  // the turn; the segment is marked, because one microphone can't split it.
  const loud = isLoud(mono);
  let runs: Turn[] = [];
  let current: number | null = null;
  for (let i = 0; i < count; i += 1) {
    const here = active[i]!;
    if (!loud(i) && !here.length) continue;
    if (!here.length) current = null;
    else if (current === null || !here.includes(current)) current = here[0]!;
    const last = runs.at(-1);
    if (last && last.speaker === current && i - last.to <= 1) last.to = i + 1;
    else runs.push({ from: i, to: i + 1, speaker: current });
  }

  // Sound next to a turn that the model left out is the edge of that turn.
  const near = 0.5 / FRAME_SEC;
  runs = runs.map((run, i) => {
    const long = (run.to - run.from) * FRAME_SEC >= MIN_TURN_SEC;
    if (long && (run.speaker !== null || run.to - run.from > 2 * near)) {
      return run;
    }
    const before = runs[i - 1];
    const after = runs[i + 1];
    const neighbour =
      before && before.speaker !== null && run.from - before.to <= near
        ? before
        : after && after.speaker !== null && after.from - run.to <= near
          ? after
          : undefined;
    return neighbour ? { ...run, speaker: neighbour.speaker } : run;
  });

  const spans = runs.flatMap((run) =>
    speechRegions((i) => loud(i) || active[i]!.length > 0, run).map(
      (region) => ({ ...region, speaker: run.speaker }),
    ),
  );
  const turns = toTurns(spans);
  const chunks = turns.flatMap((turn, i) => {
    const limits = {
      from: turns[i - 1]?.to ?? 0,
      to: turns[i + 1]?.from ?? count,
    };
    return chunkRegions(turn.regions, mono.levels, limits).map((chunk) => ({
      ...chunk,
      speaker: turn.speaker,
      overlap: overlaps(chunk, (frame) => active[frame]!.length > 1),
      pcm,
      gain: mono.gain,
    }));
  });
  return { channelMode: "mixed", durationSec: mono.durationSec, chunks };
}

const modelDir = () =>
  fromRoot(process.env.SPEAKER_MODEL_DIR ?? "asr-server/models/speakers");

async function diarize(pcm: string): Promise<Diarized[]> {
  for (const file of ["segmentation.onnx", "embedding.onnx"]) {
    await access(path.join(modelDir(), file)).catch((err: unknown) => {
      throw new UserFacingError(
        "The speaker model files are missing. Run asr-server/setup-speakers.sh.",
        503,
        { cause: err },
      );
    });
  }
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL("./diarize.mjs", import.meta.url)), pcm, modelDir()],
    { maxBuffer: 64 * 1024 * 1024, timeout: 60 * 60_000 },
  );
  // The native library may print notes before the result.
  return JSON.parse(stdout.slice(stdout.lastIndexOf("\n") + 1)) as Diarized[];
}

/** Finds who speaks when, without deciding who the customer is. */
export async function findSpeakerChunks(tracks: Tracks): Promise<Layout> {
  const [mono, left, right] = await Promise.all([
    measureLevels(tracks.mono),
    measureLevels(tracks.left),
    measureLevels(tracks.right),
  ]);
  if (channelsAreSeparate(left, right)) {
    return layoutSeparate(tracks, left, right);
  }
  if (mono.threshold === null) {
    return { channelMode: "mixed", durationSec: mono.durationSec, chunks: [] };
  }
  return layoutMixed(await diarize(tracks.mono), mono, tracks.mono);
}
