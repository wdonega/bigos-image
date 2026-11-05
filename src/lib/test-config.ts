import type { Config } from "./config.ts";

// Config fixture for unit tests, matching the defaults in .env.example.
export const testConfig: Config = {
  comfyUrl: "http://comfy.test",
  redisUrl: "redis://127.0.0.1:6379",
  storageDir: "storage-test",
  maxRefs: 10,
  maxPixels: 4_194_304,
  minSide: 512,
  maxAspectRatio: 4,
  maxInputPixels: 4_194_304,
  maxRefsTotalPixels: 10_485_760,
  maxUploadBytes: 20 * 1024 * 1024,
  retentionMs: 24 * 3_600_000,
  jobTimeoutMs: 15 * 60_000,
  steps: { normal: 25, high: 40 },
  llm: null,
  comfyWakeMs: 30_000,
  music: { timeoutMs: 20 * 60_000 },
  effects: { defaultSeconds: 5, maxSeconds: 10, timeoutMs: 40 * 60_000 },
  restore: {
    maxUploadBytes: 2048 * 1024 * 1024,
    maxSeconds: { upscale: 60, clean: 1800 },
    chunkFrames: 601,
    chunkTimeoutMs: 90 * 60_000,
    upscaler: "gguf",
    factors: { upscale: 50, clean: 1.7 },
    warnMinutes: [20, 40, 60],
  },
  video: { pixels: { normal: 921_600, high: 2_073_600 }, maxRefs: 9, timeoutMs: 40 * 60_000, sparseMaxSeconds: 8 },
};
