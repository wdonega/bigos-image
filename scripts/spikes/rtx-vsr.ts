// Spike: NVIDIA RTX Video Super Resolution (Comfy-Org ComfyUI_Nvidia_VFX_Nodes) on existing videos.
// Usage: node --env-file=.env scripts/spikes/rtx-vsr.ts <video.mp4>... [--filter=name]
// Writes MP4s and report-<ts>.json to storage/spikes/rtx-vsr/.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ComfyClient, type ImageRef } from "../../src/lib/comfy/client.ts";
import { runPrompt } from "../../src/lib/comfy/run.ts";
import { getConfig } from "../../src/lib/config.ts";
import { type ApiGraph, findNodeId } from "../../src/lib/workflow/graph.ts";

type Case = { name: string; pass1?: string; quality: string; scale: number };
const cases: Case[] = [
  { name: "ultra-x2", quality: "ULTRA", scale: 2 },
  { name: "denoise+ultra-x2", pass1: "DENOISE_HIGH", quality: "ULTRA", scale: 2 },
];

const args = process.argv.slice(2);
const filter = args.find((a) => a.startsWith("--filter="))?.slice(9);
const videos = args.filter((a) => !a.startsWith("--"));
const config = getConfig();
const outDir = path.resolve(config.storageDir, "spikes", "rtx-vsr");
mkdirSync(outDir, { recursive: true });
const client = new ComfyClient({ baseUrl: config.comfyUrl, clientId: `bigos-spike-${Date.now()}`, timeoutMs: 120_000 });

const report: Record<string, unknown>[] = [];
for (const video of videos) {
  const base = path.basename(video, path.extname(video));
  const uploaded = await client.uploadImage(readFileSync(video), `bigos-spike-rtx-${base}.mp4`, "video/mp4");
  for (const c of cases.filter((x) => !filter || x.name.includes(filter))) {
    const graph = JSON.parse(readFileSync("workflows/news/upscale_rtx_vsr_api.json", "utf8")) as ApiGraph;
    graph[findNodeId(graph, "@video_in")].inputs.file = uploaded;
    const up = graph[findNodeId(graph, "@upscale")];
    Object.assign(up.inputs, { quality: c.quality, "resize_type.scale": c.scale });
    if (!c.pass1) {
      const p1 = findNodeId(graph, "@pass1");
      up.inputs.images = graph[p1].inputs.images;
      delete graph[p1];
    } else graph[findNodeId(graph, "@pass1")].inputs.quality = c.pass1;
    const name = `${base}-${c.name}`;
    process.stdout.write(`${name} `);
    const t0 = Date.now();
    try {
      const { entry } = await runPrompt(client, graph, {
        timeoutMs: 120 * 60_000,
        onProgress: (p) => process.stdout.write(p.phase === "running" ? "." : p.phase === "waiting" ? "w" : ""),
      });
      const seconds = (Date.now() - t0) / 1000;
      const out = (entry.outputs ?? {})[findNodeId(graph, "@save")] as Record<string, ImageRef[]> | undefined;
      const file = (out?.images ?? out?.videos ?? out?.gifs)?.[0];
      if (!file) throw new Error(`no output: ${JSON.stringify(out)}`);
      const mp4 = await client.view(file);
      writeFileSync(path.join(outDir, `${name}.mp4`), mp4);
      const row = { name, seconds, output: file, bytes: mp4.length };
      console.log(` ${seconds.toFixed(0)}s`, JSON.stringify(row));
      report.push(row);
    } catch (err) {
      console.log(" FAILED", err instanceof Error ? err.message : err, (err as { details?: unknown }).details ?? "");
      report.push({ name, error: String(err), details: (err as { details?: unknown }).details });
    }
  }
}
writeFileSync(path.join(outDir, `report-${Date.now()}.json`), JSON.stringify(report, null, 2));
