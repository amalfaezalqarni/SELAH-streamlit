/** The parts of sherpa-onnx-node that SELAH uses; the package ships no types. */
declare module "sherpa-onnx-node" {
  export interface OfflineStream {
    setOption(key: string, value: string): void;
    acceptWaveform(audio: { samples: Float32Array; sampleRate: number }): void;
  }
  export interface OfflineRecognizer {
    createStream(): OfflineStream;
    decode(stream: OfflineStream): void;
    getResult(stream: OfflineStream): { text: string };
  }
  export interface OfflineSpeakerDiarization {
    process(
      samples: Float32Array,
    ): { start: number; end: number; speaker: number }[];
  }
  const module: {
    OfflineSpeakerDiarization: new (
      config: unknown,
    ) => OfflineSpeakerDiarization;
    OfflineRecognizer: new (config: unknown) => OfflineRecognizer;
  };
  export default module;
}
