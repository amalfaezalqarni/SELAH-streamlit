import { spawn } from "node:child_process";
import { open } from "node:fs/promises";
import path from "node:path";
import { UserFacingError } from "./errors";

export const SAMPLE_RATE = 16_000;
const BYTES_PER_SAMPLE = 2;
const FRAME_SAMPLES = 480; // 30 ms
export const FRAME_SEC = FRAME_SAMPLES / SAMPLE_RATE;
const FRAME_BYTES = FRAME_SAMPLES * BYTES_PER_SAMPLE;

/** Longest piece sent to the model in one request. */
const MAX_CHUNK_SEC = 24;
/** A pause this long always ends a chunk, which keeps timestamps tight. */
const LONG_PAUSE_SEC = 0.8;
const MIN_CHUNK_SEC = 2;
/** Shorter gaps are treated as part of the surrounding speech. */
const MIN_PAUSE_SEC = 0.25;
/** Kept around speech so that word edges are not clipped. */
const PADDING_SEC = 0.2;

export type Chunk = { startSec: number; endSec: number };
export type Levels = {
  /** Loudness of each 30 ms frame in dBFS. */
  levels: number[];
  durationSec: number;
  /** Frames louder than this hold speech. Null when nothing is audible. */
  threshold: number | null;
  /** Constant volume change that brings quiet calls to a normal level. */
  gain: number;
};
/** Frame numbers; `to` is exclusive. */
export type Span = { from: number; to: number };
export type Tracks = { mono: string; left: string; right: string };

/**
 * Converts any uploaded file to 16 kHz PCM: a mono mix, and both channels
 * (equal when the file is mono). Only rumble below 80 Hz is filtered. Noise
 * removal is left out on purpose because it can erase quiet words.
 */
export async function decodeToPcm(input: string, dir: string): Promise<Tracks> {
  const tracks = {
    mono: path.join(dir, "mono.pcm"),
    left: path.join(dir, "left.pcm"),
    right: path.join(dir, "right.pcm"),
  };
  const output = (label: string, file: string) => [
    "-map",
    label,
    "-f",
    "s16le",
    "-c:a",
    "pcm_s16le",
    file,
  ];
  const args = [
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    // Uploaded files may not make ffmpeg open other files or addresses.
    "-protocol_whitelist",
    "file",
    "-i",
    input,
    "-filter_complex",
    `[0:a:0]highpass=f=80,aresample=${SAMPLE_RATE},` +
      "aformat=channel_layouts=stereo,asplit=3[a][b][c];" +
      "[a]pan=mono|c0=0.5*c0+0.5*c1[mono];" +
      "[b]pan=mono|c0=c0[left];[c]pan=mono|c0=c1[right]",
    ...output("[mono]", tracks.mono),
    ...output("[left]", tracks.left),
    ...output("[right]", tracks.right),
  ];
  const { code, stderr } = await new Promise<{
    code: number | null;
    stderr: string;
  }>((resolve, reject) => {
    const child = spawn(process.env.FFMPEG_PATH ?? "ffmpeg", args, {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderrText = "";
    child.stderr.on("data", (data: Buffer) => {
      stderrText = (stderrText + data.toString()).slice(-2000);
    });
    child.on("error", reject);
    child.on("close", (exitCode) =>
      resolve({ code: exitCode, stderr: stderrText }),
    );
  });
  if (code !== 0) {
    throw new UserFacingError(
      "This file could not be read as audio. It may be damaged or incomplete.",
      422,
      { cause: stderr },
    );
  }
  return tracks;
}

/** Reads the file in blocks to keep memory low. */
export async function measureLevels(pcmPath: string): Promise<Levels> {
  const levels: number[] = [];
  let peak = 1;
  const buffer = Buffer.alloc(FRAME_BYTES * 2000);
  let position = 0;
  const file = await open(pcmPath, "r");
  try {
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
      if (bytesRead < BYTES_PER_SAMPLE) break;
      position += bytesRead;
      for (let start = 0; start < bytesRead; start += FRAME_BYTES) {
        const end = Math.min(start + FRAME_BYTES, bytesRead - 1);
        let sum = 0;
        let count = 0;
        for (let i = start; i < end; i += BYTES_PER_SAMPLE) {
          const sample = buffer.readInt16LE(i);
          sum += sample * sample;
          count += 1;
          const size = Math.abs(sample);
          if (size > peak) peak = size;
        }
        const rms = count ? Math.sqrt(sum / count) / 32768 : 0;
        levels.push(rms > 0 ? 20 * Math.log10(rms) : -100);
      }
    }
  } finally {
    await file.close();
  }
  const sorted = [...levels].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))] ?? -100;
  const speech = at(0.95);
  // Lift quiet calls towards -20 dBFS, never past the point of clipping.
  const wanted = 10 ** ((-20 - speech) / 20);
  return {
    levels,
    durationSec: position / BYTES_PER_SAMPLE / SAMPLE_RATE,
    threshold:
      speech < -60 // Digital silence or line hiss only.
        ? null
        : Math.min(Math.max(at(0.1) + 9, speech - 35), speech - 12),
    gain: Math.max(1, Math.min(wanted, (0.95 * 32768) / peak, 16)),
  };
}

/** Stretches of speech, joined over short gaps. */
export function speechRegions(
  isSpeech: (frame: number) => boolean,
  span: Span,
): Span[] {
  const regions: Span[] = [];
  const minPause = Math.round(MIN_PAUSE_SEC / FRAME_SEC);
  for (let i = span.from; i < span.to; i += 1) {
    if (!isSpeech(i)) continue;
    const last = regions.at(-1);
    if (last && i - last.to <= minPause) last.to = i + 1;
    else regions.push({ from: i, to: i + 1 });
  }
  return regions;
}

/**
 * Turns one speaker's stretches of speech into pieces for the model. `limits`
 * keeps the padding from reaching into another speaker's turn.
 */
export function chunkRegions(
  regions: Span[],
  levels: number[],
  limits: Span,
): Chunk[] {
  // 1. Cut stretches that are too long at their quietest moment.
  const maxFrames = Math.floor((MAX_CHUNK_SEC - 2 * PADDING_SEC) / FRAME_SEC);
  const pieces: Span[] = [];
  for (const region of regions) {
    let { from } = region;
    while (region.to - from > maxFrames) {
      const windowStart = from + Math.floor(maxFrames * 0.6);
      let cut = windowStart;
      for (let i = windowStart; i < from + maxFrames; i += 1) {
        if (levels[i]! < levels[cut]!) cut = i;
      }
      pieces.push({ from, to: cut });
      from = cut;
    }
    pieces.push({ from, to: region.to });
  }

  // 2. Join neighbours so that the model gets whole phrases, ending a chunk at
  // every long pause.
  const seconds = (span: Span) => (span.to - span.from) * FRAME_SEC;
  const fits = (a: Span, b: Span) => b.to - a.from <= maxFrames;
  const phrases: Span[] = [];
  for (const piece of pieces) {
    const last = phrases.at(-1);
    const pause = last ? (piece.from - last.to) * FRAME_SEC : 0;
    if (last && fits(last, piece) && pause < LONG_PAUSE_SEC) {
      last.to = piece.to;
    } else {
      phrases.push({ ...piece });
    }
  }
  // Very short clips on their own make speech models invent words, so they are
  // attached to a neighbour where possible.
  const joined: Span[] = [];
  for (const phrase of phrases) {
    const last = joined.at(-1);
    const short =
      last && Math.min(seconds(last), seconds(phrase)) < MIN_CHUNK_SEC;
    if (last && short && fits(last, phrase)) last.to = phrase.to;
    else joined.push(phrase);
  }

  // 3. Add padding without overlapping the neighbouring chunk.
  return joined.map((chunk, i) => {
    const before = joined[i - 1]?.to ?? limits.from;
    const after = joined[i + 1]?.from ?? limits.to;
    const from = chunk.from * FRAME_SEC;
    const to = chunk.to * FRAME_SEC;
    return {
      startSec: Math.max(from - PADDING_SEC, (before * FRAME_SEC + from) / 2),
      endSec: Math.min(to + PADDING_SEC, (to + after * FRAME_SEC) / 2),
    };
  });
}

/** One chunk as a WAV file in memory. */
export async function readChunkWav(
  pcmPath: string,
  chunk: Chunk,
  gain: number,
): Promise<Buffer> {
  const from = Math.floor(chunk.startSec * SAMPLE_RATE) * BYTES_PER_SAMPLE;
  const to = Math.ceil(chunk.endSec * SAMPLE_RATE) * BYTES_PER_SAMPLE;
  const data = Buffer.alloc(to - from);
  const file = await open(pcmPath, "r");
  let length: number;
  try {
    length = (await file.read(data, 0, data.length, from)).bytesRead & ~1;
  } finally {
    await file.close();
  }
  if (gain !== 1) {
    for (let i = 0; i < length; i += BYTES_PER_SAMPLE) {
      const value = Math.round(data.readInt16LE(i) * gain);
      data.writeInt16LE(Math.max(-32768, Math.min(32767, value)), i);
    }
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * BYTES_PER_SAMPLE, 28);
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(length, 40);
  return Buffer.concat([header, data.subarray(0, length)]);
}
