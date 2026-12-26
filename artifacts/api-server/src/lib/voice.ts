import { readFile } from "node:fs/promises";
import type { VoiceEmotion } from "@workspace/db";
import { TransientError, UserFacingError } from "./errors";
import { logger } from "./logger";

/** The Python service in ml-service/. */
export async function askMlService(pathname: string, init: RequestInit) {
  const url = process.env.ML_SERVICE_URL;
  if (!url) {
    throw new UserFacingError(
      "The Python service is not set up: ML_SERVICE_URL is missing.",
      503,
    );
  }
  let response: Response;
  try {
    response = await fetch(`${url.replace(/\/+$/, "")}${pathname}`, {
      signal: AbortSignal.timeout(280_000),
      ...init,
    });
  } catch (err) {
    throw new TransientError("The Python service could not be reached.", {
      cause: err,
    });
  }
  if (response.ok) return response;
  const body = (await response.text()).slice(0, 500);
  logger.warn({ status: response.status, body }, "Python service failed");
  throw new TransientError(`The Python service failed (${response.status}).`);
}

export type VoiceInput = {
  position: number;
  startSec: number;
  endSec: number;
  text: string;
};

/** Looks at the sound only. Words are counted for the speaking rate. */
export async function analyseVoice(pcmPath: string, segments: VoiceInput[]) {
  const form = new FormData();
  form.set(
    "audio",
    new Blob([new Uint8Array(await readFile(pcmPath))]),
    "audio.pcm",
  );
  form.set(
    "segments",
    JSON.stringify(
      segments.map((segment) => ({
        id: segment.position,
        start: segment.startSec,
        end: segment.endSec,
        words: segment.text.split(/\s+/).filter(Boolean).length,
      })),
    ),
  );
  const response = await askMlService("/voice", { method: "POST", body: form });
  return (await response.json()) as {
    model: string;
    segments: { id: number; voice: VoiceEmotion }[];
  };
}
