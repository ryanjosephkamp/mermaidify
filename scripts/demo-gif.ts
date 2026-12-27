/**
 * Records docs/demo.gif for the README: a flowchart drawn stroke by stroke, words and doodles and all, read, and then
 * turned into its diagram. Frames are taken one at a time, so the result is the same on every run; ffmpeg joins them, each
 * shown for its own time.
 *
 *   npx vite preview --port 4372 &   (after npm run build)
 *   node scripts/demo-gif.ts [http://localhost:4372/] [docs/demo.gif]
 *
 * It needs Playwright's Chromium, or another named in CHROME, and ffmpeg.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { chromium } from "@playwright/test";

import { strokesIn, type Packed } from "../src/app/scenes.ts";
import { bbox } from "../src/reader/geometry.ts";

const [url = "http://localhost:4372/", out = "docs/demo.gif"] = process.argv.slice(2);
const W = 1040, H = 760;
const dir = mkdtempSync(join(tmpdir(), "mermaidify-gif-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: "light", reducedMotion: "reduce" });
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForTimeout(600);

const frames: { file: string; seconds: number }[] = [];
const shot = async (seconds: number) => {
  const file = join(dir, `f${String(frames.length).padStart(4, "0")}.png`);
  await page.screenshot({ path: file });
  frames.push({ file, seconds });
};
const pointer = (type: string, x: number, y: number, buttons: number) =>
  page.evaluate(
    ({ type, x, y, buttons }) => {
      const c = document.getElementById("pad")!, r = c.getBoundingClientRect();
      c.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse", isPrimary: true, clientX: r.left + x, clientY: r.top + y, buttons, button: type === "pointermove" ? -1 : 0, bubbles: true, cancelable: true }));
    },
    { type, x, y, buttons },
  );

// A drawing somebody might make, drawn in the middle of the sheet.
const strokes = strokesIn(JSON.parse(readFileSync(join(import.meta.dirname, "../public/people/first.v1.json"), "utf8")) as Packed).map((s) => s.pts), b = bbox(strokes.flat());
// It fits between the header and the tools.
const k = Math.min(1, 500 / b.h, 520 / b.w), x = 318 - b.cx * k, y = 318 - b.cy * k;
await shot(0.8);
for (const [n, q] of strokes.entries()) {
  const pts = q.map(([a, c]) => [a * k + x, c * k + y]), chunk = Math.max(9, Math.ceil(pts.length / 2));
  await pointer("pointerdown", pts[0][0], pts[0][1], 1);
  for (let i = 1; i < pts.length; i++) {
    await pointer("pointermove", pts[i][0], pts[i][1], 1);
    if (i % chunk === 0) await shot(0.05);
  }
  await pointer("pointerup", pts[pts.length - 1][0], pts[pts.length - 1][1], 0);
  await shot(0.06);
  // What is there so far is read as the hand rests between one part and the next.
  const next = strokes[n + 1] && bbox(strokes[n + 1]), here = bbox(q);
  if (next && Math.hypot(next.cx - here.cx, next.cy - here.cy) > 60) {
    await page.waitForTimeout(1500);
    await shot(0.16);
  }
}
// Read, with its washes and its names; then turned into the diagram with the slider, a step a frame.
await page.waitForFunction(() => /doodles/.test(document.getElementById("read")!.textContent ?? ""), null, { timeout: 30_000 });
await page.waitForTimeout(900);
await shot(1.6);
await page.locator("#go").click();
await page.locator("#diagram.is-shown > svg").waitFor();
await page.waitForTimeout(500);
const tide = async (t: number, seconds: number) => {
  await page.locator("#tide").evaluate((el, v) => {
    (el as HTMLInputElement).value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, t);
  await page.waitForTimeout(40);
  await shot(seconds);
};
const STEPS = 26;
for (let i = 0; i <= STEPS; i++) await tide(i / STEPS, i ? 0.05 : 0.5);
await tide(1, 3.2);
await browser.close();

const list = join(dir, "list.txt");
writeFileSync(list, ["ffconcat version 1.0", ...frames.flatMap((f) => [`file '${f.file}'`, `duration ${f.seconds}`]), `file '${frames[frames.length - 1].file}'`].join("\n") + "\n");
mkdirSync(dirname(out), { recursive: true });
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-vf", "split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle", "-fps_mode", "vfr", "-loop", "0", out]);
rmSync(dir, { recursive: true });
console.log(`wrote ${out}: ${frames.length} frames, ${Math.round(statSync(out).size / 1024)} KB`);
