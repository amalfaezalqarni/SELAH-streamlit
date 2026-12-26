/**
 * Runs as its own process, because speaker separation blocks its thread for
 * minutes on long calls. Usage: diarize.mjs <16 kHz mono PCM> <model folder>
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import sherpa from "sherpa-onnx-node";

const [pcmPath, modelDir] = process.argv.slice(2);
if (!pcmPath || !modelDir) throw new Error("Missing arguments");
const numThreads = Number(process.env.DIARIZATION_THREADS ?? 4);

const diarization = new sherpa.OfflineSpeakerDiarization({
  segmentation: {
    pyannote: { model: path.join(modelDir, "segmentation.onnx") },
    numThreads,
  },
  embedding: { model: path.join(modelDir, "embedding.onnx"), numThreads },
  // 0.65 made the fewest mistakes on Arabic test dialogues. The threshold is
  // only used while the number of speakers is open (-1).
  clustering: {
    numClusters: Number(process.env.SPEAKERS_PER_CALL ?? -1),
    threshold: Number(process.env.DIARIZATION_THRESHOLD ?? 0.65),
  },
  minDurationOn: 0.2,
  minDurationOff: 0.3,
});

const pcm = readFileSync(pcmPath);
const samples = new Float32Array(Math.floor(pcm.length / 2));
for (let i = 0; i < samples.length; i += 1) {
  samples[i] = pcm.readInt16LE(i * 2) / 32768;
}
process.stdout.write(JSON.stringify(diarization.process(samples)));
