// Spike: DENO-style 2-pass MiniMax H3 Ref2VA (8 steps small + latent 3D upscale + last 2 steps)
// vs. the app's current single-pass Ref2VA graph at the same final size.
// Usage: node --env-file=.env scripts/spikes/h3-2pass.ts [name-filter]
// Writes MP4s and report-<ts>.json to storage/spikes/h3-2pass/.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ComfyClient } from "../../src/lib/comfy/client.ts";
import { runPrompt } from "../../src/lib/comfy/run.ts";
import { getConfig } from "../../src/lib/config.ts";
import { videoFrames } from "../../src/lib/video.ts";
import { type ApiGraph, findNodeId } from "../../src/lib/workflow/graph.ts";

type Case = {
  name: string;
  file: string;
  width: number;
  height: number;
  scale?: number; // 2-pass only: latent upscale factor
  sparse?: boolean; // 2-pass only: keep BlockSparseAttention on pass 2
  lowvram2?: boolean; // 2-pass only: keep head-group/FF-chunk patches on pass 2 (default true; they clash with sparse)
  single?: "sparse" | "nolowvram"; // 1-pass app graph: drop head-group/FF-chunk patches, optionally add sparse attention
  seconds?: number; // default 5
  prompt?: string; // overrides the default prompt
  t2v?: boolean; // text only: no reference image, text-to-video prompt
  patch?: (g: ApiGraph) => void; // last-mile graph tweak (steps, LoRA, sigmas)
};

const PROMPT = `subject_definitions:
<Subject 1> is the cat painter shown in <Picture 1>, preserving its look and colors.

summary: [reference generation] The target video follows <Subject 1> painting at an easel.

detailed_description: Animated, cozy. <Subject 1> dips a brush into the palette and paints a paw print on the canvas, then turns to the camera and smiles. Slow push-in. Warm studio light, dust in the sunbeams.

overall_soundscape: soft brush strokes on canvas, a quiet purr, room tone. Only ambient sound and sound effects are heard.

non_diegetic_music: soft playful piano`;

const T2V_PROMPT = `detailed_description: Live-action, cinematic. A golden retriever runs along a sunny beach at the water's edge, splashing through small waves, the camera tracking alongside at dog height. It stops, shakes the water off its fur in slow motion, then barks happily at a seagull taking off. Warm late-afternoon light, gentle sea spray, soft focus background of dunes.

overall_soundscape: waves breaking softly, paws splashing in shallow water, a happy bark, a seagull call, light wind.

non_diegetic_music: N/A`;

const MARKET_PROMPT = `summary: A lively 15-second single-shot scene at a Brazilian open-air street market on a sunny Sunday morning, full of action from start to finish.

detailed_description: Live-action, cinematic, handheld camera with natural movement. The shot opens on a fruit stall piled with mangoes, pineapples and watermelons under a striped blue-and-white canopy. A cheerful middle-aged vendor in a yellow apron cuts a pineapple in half with one swift stroke and holds it up toward the camera, shouting to passers-by. Behind him, a little girl in a red dress lets go of a bunch of colorful balloons, which drift up into the bright blue sky; she points at them, laughing. The camera pans right, following the balloons, and reveals a teenage boy on a bicycle weaving between shoppers, ringing his bell. He swerves to avoid a scruffy brown dog that darts across his path chasing a rolling orange that fell from a basket. An elderly woman with a straw hat bends down, picks up the orange and tosses it back to the vendor, who catches it with one hand and bows theatrically. In the background, a street musician plays a fast samba rhythm on a pandeiro while two friends dance a few steps. The camera ends with a slow push-in on the vendor laughing, juice dripping from the pineapple, sunlight flaring through the canopy. Warm morning light, vivid saturated colors, shallow depth of field, dust and sparkles in the air.

overall_soundscape: busy market crowd chatter, the thunk of the knife through the pineapple, the vendor shouting <d>[Portuguese]Olha o abacaxi docinho, freguesa!</d>, a child laughing, a bicycle bell ringing twice, a dog barking, the soft thump of the orange caught in a hand, the pandeiro playing an upbeat samba rhythm, distant car horns.

non_diegetic_music: N/A`;

const LENGTH = 124; // 5 s at 24 fps
const cases: Case[] = [
  { name: "2pass-1.2x-sparse", file: "news/video_ref2va_2pass_api.json", width: 896, height: 512, scale: 1.2, sparse: true, lowvram2: false },
  { name: "2pass-1.5x-sparse", file: "news/video_ref2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: true, lowvram2: false },
  { name: "2pass-1.2x-dense", file: "news/video_ref2va_2pass_api.json", width: 896, height: 512, scale: 1.2, sparse: false },
  { name: "2pass-1.5x-dense", file: "news/video_ref2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: false },
  { name: "current-1344x768", file: "api/video_ref2va_api.json", width: 1344, height: 768 },
  { name: "t2v-2pass-1.5x-dense", file: "news/video_ref2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: false, t2v: true },
  { name: "t2v-fl2va-2pass-1.5x", file: "news/video_fl2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: false, t2v: true },
  { name: "t2v-fl2va-2pass-1.5x-sparse", file: "news/video_fl2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: true, lowvram2: false, t2v: true },
  { name: "t2v-current-1344x768", file: "api/video_fl2va_api.json", width: 1344, height: 768, t2v: true },
  { name: "t2v15-current", file: "api/video_fl2va_api.json", width: 1344, height: 768, t2v: true, seconds: 15, prompt: MARKET_PROMPT },
  { name: "t2v15-fl2va-2pass-sparse", file: "news/video_fl2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: true, lowvram2: false, t2v: true, seconds: 15, prompt: MARKET_PROMPT },
  { name: "t2v15-fl2va-2pass-dense", file: "news/video_fl2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: false, t2v: true, seconds: 15, prompt: MARKET_PROMPT },
  // 2-pass dense refining with the last 3 sigmas instead of 2.
  { name: "t2v15-fl2va-2pass-dense-r3", file: "news/video_fl2va_2pass_api.json", width: 896, height: 512, scale: 1.5, sparse: false, t2v: true, seconds: 15, prompt: MARKET_PROMPT,
    patch: (g) => { g[findNodeId(g, "@split")].inputs.step = 5; } },
  // App graph, TaoMate LoRA, 6 interpolated sigmas instead of 3.
  { name: "t2v15-current-6step", file: "api/video_fl2va_api.json", width: 1344, height: 768, t2v: true, seconds: 15, prompt: MARKET_PROMPT,
    patch: (g) => { g[findNodeId(g, "Three-Step Sigma Schedule")].inputs.sigmas = "1.0, 0.98, 0.961165, 0.91, 0.853333, 0.45, 0.0"; } },
  // App graph, author's Acc-8Step LoRA + euler/simple 8 steps, single pass at full size.
  { name: "t2v15-current-acc8", file: "api/video_fl2va_api.json", width: 1344, height: 768, t2v: true, seconds: 15, prompt: MARKET_PROMPT,
    patch: (g) => {
      g[findNodeId(g, "TaoMate 3-Step LoRA · strength 1.0")].inputs.lora_name = "MiniMax-H3-FL2VA-Acc-8Step_pruned_comfy.safetensors";
      g[findNodeId(g, "Video Sampler")].inputs.sampler_name = "euler";
      g[findNodeId(g, "Three-Step Sigma Schedule")] = { class_type: "BasicScheduler", _meta: { title: "Eight-Step Schedule" }, inputs: { model: ["1", 0], scheduler: "simple", steps: 8, denoise: 1.0 } };
    } },
  { name: "t2v-1pass-nolowvram", file: "api/video_fl2va_api.json", width: 1344, height: 768, t2v: true, single: "nolowvram" },
  { name: "t2v-1pass-sparse", file: "api/video_fl2va_api.json", width: 1344, height: 768, t2v: true, single: "sparse" },
];

const config = getConfig();
const filter = process.argv[2];
const selected = filter ? cases.filter((c) => c.name.includes(filter)) : cases;
const outDir = path.resolve(config.storageDir, "spikes", "h3-2pass");
mkdirSync(outDir, { recursive: true });
const client = new ComfyClient({ baseUrl: config.comfyUrl, clientId: `bigos-spike-${Date.now()}`, timeoutMs: 120_000 });

async function vramFree(): Promise<number | null> {
  const stats = (await client.systemStats()) as { devices?: { vram_free?: number }[] };
  return stats.devices?.[0]?.vram_free ?? null;
}

type FileRef = { filename: string; subfolder: string; type: string };
function outputFile(entry: { outputs?: Record<string, unknown> }, nodeId: string): FileRef | undefined {
  const out = (entry.outputs ?? {})[nodeId] as Record<string, FileRef[]> | undefined;
  return (out?.gifs ?? out?.videos ?? out?.images)?.[0];
}

const refName = await client.uploadImage(readFileSync("docs/icons/icon_warm.png"), "bigos-spike-ref.png");
const report: Record<string, unknown>[] = [];
for (const c of selected) {
  const graph = JSON.parse(readFileSync(path.join("workflows", c.file), "utf8")) as ApiGraph;
  const videoNode = graph[findNodeId(graph, "@video")];
  Object.assign(videoNode.inputs, { prompt: c.prompt ?? (c.t2v ? T2V_PROMPT : PROMPT), width: c.width, height: c.height, length: c.seconds ? videoFrames(c.seconds) : LENGTH });
  graph[findNodeId(graph, "@seed")].inputs.noise_seed = 42;
  const imageId = Object.keys(graph).find((k) => graph[k]._meta?.title === "@image_1");
  if (imageId && c.t2v) {
    delete graph[imageId];
    for (const key of Object.keys(videoNode.inputs)) if (key.startsWith("ref_images.")) delete videoNode.inputs[key];
  } else if (imageId) graph[imageId].inputs.image = refName;
  if (c.scale) graph[findNodeId(graph, "@upscale")].inputs["mode.scale"] = c.scale;
  if (c.sparse === false) {
    // Bypass BlockSparseAttention: the pass-2 guider takes the model straight from its input.
    const sparseId = findNodeId(graph, "@sparse");
    const upstream = graph[sparseId].inputs.model;
    for (const node of Object.values(graph)) {
      if (node.class_type === "BasicGuider" && JSON.stringify(node.inputs.model) === JSON.stringify([sparseId, 0])) node.inputs.model = upstream;
    }
    delete graph[sparseId];
  }
  if (c.lowvram2 === false) {
    // Drop pass-2 head-group + FF-chunk patches: whoever consumed the FF chunks now reads the attention backend.
    const ff = findNodeId(graph, "Pass 2 FF Chunks");
    const backend = findNodeId(graph, "Pass 2 Attention");
    for (const node of Object.values(graph)) if (JSON.stringify(node.inputs.model) === JSON.stringify([ff, 0])) node.inputs.model = [backend, 0];
    delete graph[ff];
    delete graph[findNodeId(graph, "Pass 2 Head Groups")];
  }
  if (c.single) {
    // App graph: backend -> head groups -> FF chunks -> guider. Guider reads the backend (or sparse on top of it).
    const backend = findNodeId(graph, "Comfy Kitchen Attention");
    const ff = findNodeId(graph, "Feed-Forward Chunks");
    delete graph[findNodeId(graph, "Attention Head Groups")];
    delete graph[ff];
    let source: [string, number] = [backend, 0];
    if (c.single === "sparse") {
      graph.sparse1 = {
        class_type: "BlockSparseAttention",
        _meta: { title: "@sparse" },
        inputs: { model: [backend, 0], selection: "sol-attn", "selection.tau": 1.3, start_percent: 0.2, end_percent: 1.0, dense_blocks: "", min_tokens: 12288, extra_tokens: 256, sink_conditioning: "exact_kv_and_rows", verbose: false },
      };
      source = ["sparse1", 0];
    }
    for (const node of Object.values(graph)) if (JSON.stringify(node.inputs.model) === JSON.stringify([ff, 0])) node.inputs.model = source;
  }
  c.patch?.(graph);
  const vramBefore = await vramFree();
  const t0 = Date.now();
  process.stdout.write(`${c.name} ${c.width}x${c.height}${c.scale ? ` x${c.scale}` : ""} `);
  try {
    const { entry } = await runPrompt(client, graph, {
      timeoutMs: 60 * 60_000,
      onProgress: (p) => process.stdout.write(p.phase === "running" ? "." : p.phase === "waiting" ? "w" : ""),
    });
    const seconds = (Date.now() - t0) / 1000;
    const row: Record<string, unknown> = { name: c.name, seconds, vramBefore, vramAfter: await vramFree() };
    for (const [title, suffix] of [["@save", ""], ["@save_pass1", "-pass1"]] as const) {
      const id = Object.keys(graph).find((k) => graph[k]._meta?.title === title);
      const file = id ? outputFile(entry, id) : undefined;
      if (!file) continue;
      const mp4 = await client.view(file);
      writeFileSync(path.join(outDir, `${c.name}${suffix}.mp4`), mp4);
      row[`output${suffix}`] = { ...file, bytes: mp4.length };
    }
    console.log(` ${seconds.toFixed(0)}s`, JSON.stringify(row));
    report.push(row);
  } catch (err) {
    console.log(" FAILED", err instanceof Error ? err.message : err, (err as { details?: unknown }).details ?? "");
    report.push({ name: c.name, error: String(err), details: (err as { details?: unknown }).details });
  }
}
writeFileSync(path.join(outDir, `report-${Date.now()}.json`), JSON.stringify(report, null, 2));
