import { describe, expect, it } from "vitest";
import { buildVideo } from "../workflow/build";
import { findNodeId } from "../workflow/graph";
import { loadTemplate } from "../workflow/templates";
import { stagedProgress } from "./progress";

describe("stagedProgress (two-pass video)", () => {
  const graph = buildVideo(loadTemplate("video_fl2va"), {
    prompt: "x",
    width: 1280,
    height: 736,
    frames: 124,
    seed: 1,
    images: [],
    sparse: true,
  });
  const id = (title: string) => findNodeId(graph, title);

  it("gives each sampler its slice instead of filling the bar on pass 1", () => {
    const share = stagedProgress(graph);
    expect(share(id("@pass1_sampler"), 0)).toBe(0);
    expect(share(id("@pass1_sampler"), 1)).toBe(0.5);
    expect(share(id("@upscale"), 0)).toBe(0.5);
    expect(share(id("@pass2_sampler"), 0.5)).toBeCloseTo(0.675);
    expect(share(id("@save"), 0)).toBe(0.95);
  });

  it("places the untitled decoders between pass 2 and the save, and ignores nodes before pass 1", () => {
    const share = stagedProgress(graph);
    expect(share(id("@video"), 0)).toBeNull();
    share(id("@pass2_sampler"), 1);
    expect(share("61", 0)).toBe(0.8);
    expect(share("61", 1)).toBe(0.95);
  });
});
