import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { TransientError } from "./errors";

export type WhisperRequest = { samples: Float32Array; sampleRate: number };
export type WhisperReply = { text: string };

let child: ChildProcess | undefined;

/** Text of one piece of audio. Starts Whisper when it is not running yet. */
export function askWhisper(
  modelDir: string,
  request: WhisperRequest,
): Promise<string> {
  child ??= fork(
    fileURLToPath(new URL("./whisper.mjs", import.meta.url)),
    [modelDir],
    { serialization: "advanced" },
  );
  const whisper = child;
  return new Promise((resolve, reject) => {
    const settle = () => {
      whisper.off("message", onReply);
      whisper.off("error", onEnd);
      whisper.off("exit", onEnd);
    };
    const onReply = (reply: WhisperReply) => {
      settle();
      resolve(reply.text);
    };
    const onEnd = () => {
      settle();
      if (child === whisper) child = undefined;
      reject(
        new TransientError(
          "Whisper stopped. The computer may be out of memory.",
        ),
      );
    };
    whisper.on("message", onReply);
    whisper.on("error", onEnd);
    whisper.on("exit", onEnd);
    whisper.send(request, (err) => err && onEnd());
  });
}

/** Ends Whisper and gives its memory back. */
export async function stopWhisper(): Promise<void> {
  const whisper = child;
  child = undefined;
  if (!whisper || whisper.exitCode !== null) return;
  const ended = new Promise((resolve) => whisper.once("exit", resolve));
  whisper.kill();
  await ended;
}
