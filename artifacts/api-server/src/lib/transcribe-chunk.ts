import { readChunkWav, type Chunk } from "./audio";
import { logger } from "./logger";
import {
  hasRunawayRepetition,
  UnreliableTextError,
  type TranscriptionEngine,
} from "./transcription";

/** Halves a chunk when its text is cut off or stuck in a loop. */
export async function transcribeChunk(
  engine: TranscriptionEngine,
  pcm: string,
  chunk: Chunk,
  gain: number,
  depth = 0,
): Promise<string> {
  const duration = chunk.endSec - chunk.startSec;
  let text = "";
  try {
    text = await engine.transcribe(
      await readChunkWav(pcm, chunk, gain),
      duration,
    );
    if (!hasRunawayRepetition(text)) return text;
  } catch (err) {
    if (!(err instanceof UnreliableTextError)) throw err;
  }
  if (depth >= 2 || duration < 4) {
    logger.warn({ chunk }, "No reliable text for this part of the audio");
    return "[غير واضح]"; // "unclear": never store text known to be wrong.
  }
  const middle = chunk.startSec + duration / 2;
  const halves = [
    { startSec: chunk.startSec, endSec: middle },
    { startSec: middle, endSec: chunk.endSec },
  ];
  const texts: string[] = [];
  for (const half of halves) {
    texts.push(await transcribeChunk(engine, pcm, half, gain, depth + 1));
  }
  return texts.filter(Boolean).join(" ");
}
