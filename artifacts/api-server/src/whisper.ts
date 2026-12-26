/**
 * Runs Whisper as its own process, so that all of its memory is free again once
 * a call is transcribed. Usage: whisper.mjs <model folder>, started with `fork`.
 */
import path from "node:path";
import sherpa from "sherpa-onnx-node";
import type { WhisperReply, WhisperRequest } from "./lib/whisper-process";

const modelDir = process.argv[2];
if (!modelDir) throw new Error("Missing model folder");
const file = (name: string) => path.join(modelDir, name);

const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16_000, featureDim: 80 },
  modelConfig: {
    whisper: {
      encoder: file("turbo-encoder.int8.onnx"),
      decoder: file("turbo-decoder.int8.onnx"),
      language: "ar",
      task: "transcribe",
      tailPaddings: -1,
    },
    tokens: file("turbo-tokens.txt"),
    numThreads: Number(process.env.WHISPER_THREADS ?? 4),
    provider: "cpu",
  },
});

process.on("message", ({ samples, sampleRate }: WhisperRequest) => {
  const stream = recognizer.createStream();
  // The defaults cut off fast Arabic speech.
  stream.setOption("max_tokens_per_second", "20");
  stream.setOption("max_context_tokens", "440");
  stream.acceptWaveform({ samples, sampleRate });
  recognizer.decode(stream);
  const reply: WhisperReply = { text: recognizer.getResult(stream).text };
  process.send!(reply);
});
// The server has stopped, or no longer needs the model.
process.on("disconnect", () => process.exit(0));
