import path from "node:path";
import { access } from "node:fs/promises";
import { TransientError, UserFacingError } from "./errors";
import { SAMPLE_RATE } from "./audio";
import { logger } from "./logger";
import { fromRoot } from "./paths";
import { askWhisper, stopWhisper } from "./whisper-process";

export interface TranscriptionEngine {
  /** Saved with each transcript, so it is clear which model wrote it. */
  readonly name: string;
  /** Throws when the engine cannot be used. */
  check(): Promise<void>;
  /** Text of one chunk (a 16 kHz mono WAV). Empty when no words are heard. */
  transcribe(wav: Buffer, durationSec: number): Promise<string>;
  /** Gives the memory back that the engine uses on this computer. */
  release(): Promise<void>;
}

/** Thrown when the text is unusable but a shorter chunk may work. */
export class UnreliableTextError extends Error {}

/** Models sometimes get stuck and repeat a word or phrase many times. */
export function hasRunawayRepetition(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  for (let size = 1; size <= 6; size += 1) {
    const limit = size === 1 ? 8 : 5;
    let repeats = 1;
    for (let i = size; i + size <= words.length; i += size) {
      const same = words
        .slice(i, i + size)
        .every((word, k) => word === words[i - size + k]);
      repeats = same ? repeats + 1 : 1;
      if (repeats >= limit) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Jais-ASR (IFM / MBZUAI, Apache 2.0), served by llama.cpp or vLLM. Both offer
// the same /v1/audio/transcriptions endpoint. See asr-server/README.md.

const NO_SPEECH_TAG = "[IFM-NoTranscript]";
const JAIS_MAX_TOKENS = 512;
// Below Node's own 300 s limit on waiting for a response.
const JAIS_TIMEOUT_MS = 280_000;

class JaisEngine implements TranscriptionEngine {
  readonly name = process.env.JAIS_ASR_MODEL ?? "IFM/Jais-ASR";

  constructor(private readonly baseUrl: string) {}

  private async request(pathname: string, init: RequestInit) {
    const headers: Record<string, string> = {};
    if (process.env.JAIS_ASR_API_KEY) {
      headers.authorization = `Bearer ${process.env.JAIS_ASR_API_KEY}`;
    }
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${pathname}`, {
        ...init,
        headers,
      });
    } catch (err) {
      throw new TransientError("The Jais-ASR server could not be reached.", {
        cause: err,
      });
    }
    if (response.ok) return response;
    const body = (await response.text()).slice(0, 500);
    logger.warn({ status: response.status, body }, "Jais-ASR request failed");
    if (response.status === 401 || response.status === 403) {
      throw new UserFacingError("The Jais-ASR server rejected its API key.");
    }
    if (response.status >= 500 || response.status === 429) {
      throw new TransientError(
        `The Jais-ASR server is busy or failing (${response.status}).`,
      );
    }
    throw new UserFacingError(
      `The Jais-ASR server refused the audio (${response.status}).`,
    );
  }

  async check() {
    await this.request("/health", { signal: AbortSignal.timeout(10_000) });
  }

  // The model runs on its own server.
  async release() {}

  async transcribe(wav: Buffer) {
    const form = new FormData();
    form.set(
      "file",
      new Blob([new Uint8Array(wav)], { type: "audio/wav" }),
      "chunk.wav",
    );
    form.set("model", this.name);
    form.set("temperature", "0");
    form.set("max_tokens", String(JAIS_MAX_TOKENS));
    const response = await this.request("/v1/audio/transcriptions", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(JAIS_TIMEOUT_MS),
    });
    const body = (await response.json()) as {
      text?: unknown;
      usage?: { output_tokens?: number };
    };
    if (typeof body.text !== "string") {
      throw new TransientError("The Jais-ASR server sent an invalid reply.");
    }
    if ((body.usage?.output_tokens ?? 0) >= JAIS_MAX_TOKENS) {
      throw new UnreliableTextError("Output was cut off");
    }
    if (body.text.includes(NO_SPEECH_TAG)) return "";
    return body.text.trim();
  }
}

// ---------------------------------------------------------------------------
// Whisper large-v3-turbo (OpenAI, MIT), run on the CPU.

/**
 * Subtitle credits from Whisper's training data. It is known to write them
 * over silence or noise, and nobody says them on a support call.
 */
const WHISPER_INVENTED =
  /^(اشتركوا في القناة|لا تنسوا الاشتراك في القناة|ترجمة نانسي قنقر|شكرا للمشاهدة|شكرا على المشاهدة)$/;

class WhisperEngine implements TranscriptionEngine {
  readonly name = "openai/whisper-large-v3-turbo";
  constructor(private readonly dir: string) {}

  private file(name: string) {
    return path.join(this.dir, name);
  }

  async check() {
    try {
      await access(this.file("turbo-encoder.int8.onnx"));
      await access(this.file("turbo-decoder.int8.onnx"));
      await access(this.file("turbo-tokens.txt"));
    } catch (err) {
      throw new UserFacingError(
        "The Whisper model files are missing. Run asr-server/setup-whisper.sh.",
        503,
        { cause: err },
      );
    }
  }

  release() {
    return stopWhisper();
  }

  async transcribe(wav: Buffer) {
    const samples = new Float32Array((wav.length - 44) / 2);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = wav.readInt16LE(44 + i * 2) / 32768;
    }
    const reply = await askWhisper(this.dir, {
      samples,
      sampleRate: SAMPLE_RATE,
    });
    const text = reply.trim();
    const plain = text.replace(/[\u064B-\u0652.،!]/g, "").trim();
    if (WHISPER_INVENTED.test(plain)) {
      throw new UnreliableTextError("Whisper wrote a subtitle credit");
    }
    return text;
  }
}

let engine: TranscriptionEngine | undefined;

/**
 * The engine is always chosen explicitly. A failing Jais-ASR server never
 * falls back to Whisper silently.
 */
export function getEngine(): TranscriptionEngine {
  if (engine) return engine;
  const choice = process.env.ASR_ENGINE;
  if (choice === "jais") {
    const url = process.env.JAIS_ASR_URL;
    if (!url) {
      throw new UserFacingError(
        "Transcription is not set up: JAIS_ASR_URL is missing.",
        503,
      );
    }
    engine = new JaisEngine(url.replace(/\/+$/, ""));
  } else if (choice === "whisper") {
    engine = new WhisperEngine(
      fromRoot(process.env.WHISPER_MODEL_DIR ?? "asr-server/models/whisper"),
    );
  } else {
    throw new UserFacingError(
      "Transcription is not set up: set ASR_ENGINE to jais or whisper.",
      503,
    );
  }
  return engine;
}
