// Progress bar for graphs that run several long nodes in a row (spec §14, decision 35). ComfyUI
// reports 0→100% per node, so a raw value/max fills the bar during the first sampler and then
// sits at 100%. Each stage gets a slice of the bar instead.
import type { ApiGraph } from "../workflow/graph.ts";

export type Stage = { title: string; from: number; to: number };

/**
 * Two-pass video: shares from the end-to-end runs (5 s and 10 s at 720p: pass 1 ≈ half the time,
 * then upscale + pass 2, then decoding video and audio and writing the MP4).
 */
export const VIDEO_STAGES: Stage[] = [
  { title: "@pass1_sampler", from: 0, to: 0.5 },
  { title: "@upscale", from: 0.5, to: 0.55 },
  { title: "@pass2_sampler", from: 0.55, to: 0.8 },
  { title: "@save", from: 0.95, to: 1 },
];
/** Untitled nodes right after pass 2 (the video and audio decoders). */
const AFTER_PASS2 = { from: 0.8, to: 0.95 };

/**
 * Returns a function from (node id, fraction done of that node) to a share of the whole bar, or
 * null when the node says nothing about the position (e.g. loaders before pass 1).
 */
export function stagedProgress(graph: ApiGraph, stages: Stage[] = VIDEO_STAGES) {
  const byNode = new Map<string, Stage>();
  for (const stage of stages) {
    const id = Object.keys(graph).find((k) => graph[k]._meta?.title === stage.title);
    if (id) byNode.set(id, stage);
  }
  let last: Stage | null = null;
  return (node: string, fraction: number): number | null => {
    const f = Math.min(Math.max(fraction, 0), 1);
    const stage = byNode.get(node);
    if (stage) last = stage;
    const range = stage ?? (last?.title === "@pass2_sampler" ? AFTER_PASS2 : null);
    return range ? range.from + (range.to - range.from) * f : null;
  };
}
