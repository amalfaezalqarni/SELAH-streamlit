import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { TransientError } from "./errors";

/**
 * On a computer with little memory, Qwen3 runs only while it is needed.
 * QWEN_COMMAND holds the command that starts it, as a JSON list. Without it,
 * Qwen3 is expected to be running at QWEN_URL already.
 */
const command = process.env.QWEN_COMMAND
  ? (JSON.parse(process.env.QWEN_COMMAND) as [string, ...string[]])
  : undefined;
/** Reading the model from a slow disk can take minutes. */
const START_MS = 5 * 60_000;

let child: ChildProcess | undefined;

const isRunning = (process: ChildProcess) =>
  process.exitCode === null && process.signalCode === null;

export async function startQwen(): Promise<void> {
  if (!command || (child && isRunning(child))) return;
  const [program, ...args] = command;
  // guard.py stops Qwen3 when this input closes, even if this server crashes.
  const qwen = spawn(program, args, { stdio: ["pipe", "inherit", "inherit"] });
  child = qwen;
  let failed = false;
  qwen.once("error", () => (failed = true));
  const end = Date.now() + START_MS;
  while (!failed && isRunning(qwen) && Date.now() < end) {
    const ready = await fetch(`${process.env.QWEN_URL}/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) return;
    await sleep(250);
  }
  await stopQwen();
  throw new TransientError(
    "Qwen3 did not start. The computer may be out of memory.",
  );
}

/** Ends Qwen3 and gives its memory back. */
export async function stopQwen(): Promise<void> {
  const qwen = child;
  child = undefined;
  if (!qwen || !isRunning(qwen) || qwen.pid === undefined) return;
  const ended = new Promise((resolve) => qwen.once("exit", resolve));
  qwen.stdin!.end();
  await ended;
}
