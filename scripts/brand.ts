/**
 * Draws the site's raster images from the mark in public/favicon.svg: the home-screen icons (192 and 512 pixels, and a
 * maskable 512 with room around the mark) and the 1200 by 630 link-preview image.
 *
 *   node scripts/brand.ts
 *
 * It needs the Chromium that Playwright uses (npx playwright install chromium), or another named in CHROME.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "@playwright/test";

import { openScene, type Packed } from "../src/app/scenes.ts";
import { bbox } from "../src/reader/geometry.ts";

const root = join(import.meta.dirname, "..");
const mark = readFileSync(join(root, "public/favicon.svg"), "utf8");
const face = `@font-face{font-family:Hand;src:url(data:font/woff2;base64,${readFileSync(join(root, "public/assets/fonts/recursive.v1.woff2")).toString("base64")}) format("woff2");font-weight:400 800;font-variation-settings:"CASL" 1}`;
// The first look's paper, ink, and wash (src/styles/tokens.css).
const PAPER = "#eef8fa", INK = "#062333", WASH = "#b7f0ed", DOTS = "#b6cccf";

const browser = await chromium.launch({ executablePath: process.env.CHROME });
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function icon(size: number, file: string, maskable = false) {
  // A maskable icon is cut to a circle or a squircle by the phone, so the mark sits inside the middle 80% on the tile's
  // own color, and the tile's rounded corners are left to the phone.
  const tile = /<rect [^>]*fill="([^"]+)"/.exec(mark)![1];
  const svg = maskable ? mark.replace(/(<rect [^>]*)rx="[\d.]+"/, '$1rx="0"') : mark;
  const inner = maskable ? `<div style="width:${size}px;height:${size}px;background:${tile};display:grid;place-items:center"><div style="width:${size * 0.72}px;height:${size * 0.72}px">${svg}</div></div>` : svg;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:100%;height:100%}</style><div style="width:${size}px;height:${size}px">${inner}</div>`);
  await page.screenshot({ path: join(root, "public", file), omitBackground: !maskable });
}

await icon(192, "icon-192.png");
await icon(512, "icon-512.png");
await icon(512, "icon-maskable-512.png", true);

// The link preview: the name beside a drawing somebody might make, and the diagram it turns into.
const { scene, strokes } = openScene(JSON.parse(readFileSync(join(root, "public/people/first.v1.json"), "utf8")) as Packed);
type P = readonly (readonly [number, number])[];
const path = (p: P, closed = false) => `<path d="M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}${closed ? "Z" : ""}"/>`;
/** A group fitted to a box on the picture. */
const fitted = (inner: string, all: P, x: number, y: number, w: number, h: number) => {
  const b = bbox(all.map(([a, c]) => [a, c])), k = Math.min(w / b.w, h / b.h);
  return `<g transform="translate(${x + (w - b.w * k) / 2 - b.x0 * k} ${y + (h - b.h * k) / 2 - b.y0 * k}) scale(${k})">${inner}</g>`;
};
const ink = `<g stroke-width="2.6">${strokes.map((s) => path(s.pts)).join("")}</g>`;
const head = (p: P) => {
  const [x, y] = p[p.length - 1], [a, b] = p[Math.max(0, p.length - 4)], l = Math.hypot(x - a, y - b) || 1, u = (x - a) / l, v = (y - b) / l;
  return `<path d="M${x} ${y}L${x - 10 * u + 5 * v} ${y - 10 * v - 5 * u}L${x - 10 * u - 5 * v} ${y - 10 * v + 5 * u}Z" fill="${INK}"/>`;
};
const words = (l: { text: string[]; at: readonly [number, number]; size: number } | null, paper: boolean) =>
  l ? l.text.map((t, i) => `<text x="${l.at[0]}" y="${l.at[1] + l.size * (0.35 + 1.3 * (i - (l.text.length - 1) / 2))}" font-size="${l.size}"${paper ? ` paint-order="stroke" stroke="${PAPER}" stroke-width="7"` : ""}>${t}</text>`).join("") : "";
const moved = (w: (typeof scene.twins)[number]) =>
  w.ink.filter((m) => m.stays).map((m) => {
    const k = Math.min(m.to.w / m.box.w, m.to.h / m.box.h);
    return `<g stroke-width="${1.9 / k}" transform="translate(${m.to.cx - m.box.cx * k} ${m.to.cy - m.box.cy * k}) scale(${k})">${m.strokes.map((s) => path(s.pts)).join("")}</g>`;
  });
const diagram = [...scene.twins].sort((a, b) => Number(b.kind === "edge") - Number(a.kind === "edge")).map((w) => (w.kind === "edge" ? path(w.to) + head(w.to) : (w.ghost ? "" : `<g fill="${WASH}">${path(w.to, true)}</g>`) + moved(w).join("")) + `<g fill="${INK}" stroke="none">${words(w.label, w.kind === "edge")}</g>`).join("");
const all: P = scene.twins.flatMap((w) => [...w.to, ...(w.label ? [[w.label.at[0], w.label.at[1] + 10] as const] : []), ...w.ink.filter((m) => m.stays).flatMap((m) => [[m.to.cx - m.to.w / 2, m.to.cy - m.to.h / 2] as const, [m.to.cx + m.to.w / 2, m.to.cy + m.to.h / 2] as const])]);

await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<style>${face}
html,body{margin:0}
.og{position:relative;width:1200px;height:630px;background:${PAPER} radial-gradient(${DOTS} 1.3px,transparent 1.6px) 0 0/26px 26px;color:${INK};font-family:Hand}
.brand{position:absolute;left:72px;top:64px;display:flex;align-items:center;gap:16px;font-size:40px;font-weight:700;letter-spacing:-0.02em}
.brand svg{width:64px;height:64px}
h1{position:absolute;left:72px;bottom:64px;width:520px;margin:0;font-size:88px;line-height:1;font-weight:750;letter-spacing:-0.04em}
.art{position:absolute;inset:0}
</style>
<div class="og"><svg class="art" viewBox="0 0 1200 630" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" font-family="Hand" font-weight="600" text-anchor="middle">
${fitted(ink, strokes.flatMap((s) => s.pts), 580, 50, 270, 530)}${fitted(diagram, all, 890, 50, 250, 530)}
</svg><div class="brand">${mark}<span>mermaidify</span></div><h1>Draw it. It’s a diagram.</h1></div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(root, "public/og.png") });
await browser.close();
console.log("wrote public/icon-192.png, icon-512.png, icon-maskable-512.png, and og.png");
