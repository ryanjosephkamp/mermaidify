/**
 * Prepares the drawings that draw themselves: the people's page's, and the one on an empty sheet.
 *
 *   node scripts/people.ts <folder with didi0.jsonl … and quickdraw/*.ndjson> <address of the dev server>
 *
 * scripts/people.json says which drawings, by their keys in Google's Didi and Quick, Draw! sets (both CC BY 4.0). Each
 * one is read as the page reads it, and drawn once by Mermaid to learn where everything goes, so the pages can play them
 * without loading either. The first visit's drawing is put together from both sets: outlined words, arrows, and doodles.
 */
import { createReadStream, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { chromium } from "@playwright/test";
import { findMarks } from "../src/ink/mark.ts";
import type { Mark } from "../src/ink/marks.ts";
import { bbox, type Point } from "../src/reader/geometry.ts";
import type { Targets } from "../src/app/tide.ts";
import { loadNets } from "./ink/nets.ts";

const [data, site] = process.argv.slice(2), picks: { diagrams: string[]; doodles: [string, string][]; first: Record<string, string> & { arrows: string[] } } = JSON.parse(readFileSync(new URL("people.json", import.meta.url), "utf8"));
interface Didi {
  key: string;
  strokes: Point[][];
  /** Each stroke's part: 0 an outline, 1 a line, 2 writing. */
  lab: number[];
  nodes: { label: string; x: number; y: number; w: number; h: number }[];
  edges: { a: number; b: number; label: string }[];
}
const lines = async (file: string, on: (line: string) => void) => {
  for await (const l of createInterface({ input: createReadStream(file) })) on(l);
};

// The drawings, by key.
const didi = new Map<string, Didi>(), wantDidi = new Set([...picks.diagrams, picks.first.ready, picks.first.wait, picks.first.yes, picks.first.no, ...picks.first.arrows]);
for (const f of readdirSync(data).filter((f) => /^didi\d+\.jsonl$/.test(f)))
  await lines(`${data}/${f}`, (l) => {
    const key = /^\{"key": ?"(\w+)"/.exec(l)?.[1];
    if (key && wantDidi.has(key)) didi.set(key, JSON.parse(l));
  });
const things = new Map<string, Point[][]>(), wantThings = new Map([...picks.doodles, ...(["pizza", "bicycle", "house"] as const).map((t): [string, string] => [t, picks.first[t]])].map(([word, key]) => [key, word]));
for (const word of new Set(wantThings.values()))
  await lines(`${data}/quickdraw/${word}.ndjson`, (l) => {
    const key = /"key_id":"(\d+)"/.exec(l)?.[1];
    if (key && wantThings.get(key) === word) things.set(key, JSON.parse(l).drawing.map(([x, y]: number[][]) => x.map((v, i): Point => [v, y[i]])));
  });
for (const k of [...wantDidi, ...wantThings.keys()]) if (!didi.has(k) && !things.has(k)) throw new Error("not found: " + k);

/** The same ink within a box, its top left corner at 0, 0. */
const sized = (s: Point[][], size: number): Point[][] => {
  const b = bbox(s.flat()), k = size / Math.max(b.w, b.h);
  return s.map((q) => q.map(([x, y]): Point => [(x - b.x0) * k, (y - b.y0) * k]));
};
const centered = (s: Point[][], w: number, cx: number, cy: number): Point[][] => {
  const b = bbox(s.flat()), k = w / b.w;
  return s.map((q) => q.map(([x, y]): Point => [cx + (x - b.cx) * k, cy + (y - b.cy) * k]));
};

// The empty sheet's: a pizza that waits until it is ready, then goes home by bicycle.
function first(): Point[][] {
  const f = picks.first, word = (key: string, label: string) => {
    const d = didi.get(key)!, n = d.nodes.find((x) => x.label === label)!, inside = (q: Point[], m: number) => q.every(([x, y]) => Math.abs(x - n.x) < n.w / 2 + m && Math.abs(y - n.y) < n.h / 2 + m);
    return d.strokes.filter((q, i) => d.lab[i] !== 1 && inside(q, 9));
  };
  const beside = (key: string) => {
    const d = didi.get(key)!, mid = (q: Point[]) => bbox(q);
    return d.strokes.filter((q, i) => d.lab[i] === 2 && d.nodes.every((n) => Math.abs(mid(q).cx - n.x) > n.w / 2 + 4 || Math.abs(mid(q).cy - n.y) > n.h / 2 + 4));
  };
  const arrow = (key: string, from: Point, to: Point): Point[][] => {
    const d = didi.get(key)!, s = d.strokes.filter((_, i) => d.lab[i] === 1), A = d.nodes[d.edges[0].a], pts = s.flat(), far = (p: { x: number; y: number }) => pts.reduce((a, q) => (Math.hypot(q[0] - p.x, q[1] - p.y) < Math.hypot(a[0] - p.x, a[1] - p.y) ? q : a));
    const a = far(A), b = far(d.nodes[d.edges[0].b]), u = [b[0] - a[0], b[1] - a[1]], v = [to[0] - from[0], to[1] - from[1]], L = u[0] ** 2 + u[1] ** 2, c = (u[0] * v[0] + u[1] * v[1]) / L, e = (u[0] * v[1] - u[1] * v[0]) / L;
    return s.map((q) => q.map(([x, y]): Point => [from[0] + (x - a[0]) * c - (y - a[1]) * e, from[1] + (x - a[0]) * e + (y - a[1]) * c]));
  };
  const [a1, a2, a3, a4, a5] = f.arrows;
  return [
    ...centered(things.get(f.pizza)!, 92, 150, 50),
    ...arrow(a1, [150, 104], [150, 164]),
    ...centered(word(f.ready, "Ready?"), 196, 150, 200),
    ...arrow(a2, [150, 240], [150, 322]),
    ...centered(beside(f.yes), 38, 186, 276),
    ...centered(things.get(f.bicycle)!, 116, 150, 372),
    ...arrow(a3, [150, 420], [150, 478]),
    ...centered(things.get(f.house)!, 104, 150, 534),
    ...arrow(a4, [246, 186], [334, 186]),
    ...centered(beside(f.no), 30, 290, 160),
    ...centered(word(f.wait, "Wait"), 104, 392, 200),
    ...arrow(a5, [336, 218], [244, 216]),
  ];
}

// Read them, then have the page's own Mermaid lay each one out.
const nets = await loadNets(), browser = await chromium.launch({ executablePath: process.env.CHROME || undefined }), page = await browser.newPage();
await page.goto(site);
await page.waitForTimeout(1500);
async function prepare(strokes: Point[][]) {
  const s = strokes.map((q) => q.map(([x, y]): Point => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])), marks = findMarks(nets, s.map((pts, id) => ({ id, pts })));
  const to = await page.evaluate(
    async ({ s, marks, mods }) => {
      const [{ readInk }, { thingName }, { picturesOf, codeWith }, { palette, render }, { targets }] = await Promise.all(mods.map((m) => import(m)));
      const ink = s.map((pts, id) => ({ id, pts, color: "ink" })), m = readInk(ink, marks), name = (id: string) => m.written[id]?.text || (m.things[id] ? thingName(m.things[id].text) : "");
      const look = palette(), own = picturesOf(m, ink, { ink: look.ink ?? "#123" }), names = Object.fromEntries([...m.nodes, ...m.groups, ...m.edges].map((x: { id: string }) => [x.id, name(x.id)])), code = codeWith(m, own, names), r = await render(code, { handDrawn: false }, own);
      if (!r.ok) throw new Error(JSON.stringify(r) + code);
      const box = document.createElement("div");
      box.style.cssText = "position:absolute;left:0;top:0;visibility:hidden";
      box.id = "diagram";
      document.getElementById("diagram")?.remove();
      document.body.append(box);
      box.innerHTML = r.svg;
      const svg = box.querySelector("svg")!;
      svg.style.width = svg.viewBox.baseVal.width + "px";
      return { t: targets(m, svg, name), code };
    },
    { s, marks, mods: ["/src/ink/marks.ts", "/src/ink/emoji.ts", "/src/app/pictures.ts", "/src/app/diagram.ts", "/src/app/tide.ts"] },
  );
  return { strokes: s, marks, to: to.t as Targets, code: to.code as string };
}
/** Points as whole tenths, each after the first as its step from the one before. */
const packed = (p: readonly Point[], unit = 10): number[] => {
  let [a, b] = [0, 0];
  return p.flatMap(([x, y]) => {
    const u = Math.round(x * unit), v = Math.round(y * unit), out = [u - a, v - b];
    [a, b] = [u, v];
    return out;
  });
};
const round = (x: number) => Math.round(x * 10) / 10;
const small = (d: Awaited<ReturnType<typeof prepare>>) => ({
  strokes: d.strokes.map((q) => packed(q)),
  marks: d.marks.map((m: Mark) => ({ ...m, sure: Math.round(m.sure * 1000) / 1000 })),
  to: {
    w: round(d.to.w),
    h: round(d.to.h),
    at: Object.fromEntries(Object.entries(d.to.at).map(([id, t]) => [id, { way: packed(t.way), ...(t.picture ? { picture: Object.fromEntries(Object.entries(t.picture).map(([k, v]) => [k, round(v)])) } : {}), label: t.label && { ...t.label, at: t.label.at.map(round) } }])),
  },
});

const one = await prepare(first());
console.log(one.code);
writeFileSync("public/people/first.v1.json", JSON.stringify(small(one)));
const diagrams = [];
for (const key of picks.diagrams) {
  const d = await prepare(didi.get(key)!.strokes);
  console.log(d.code.split("\n").slice(1).join(" · "));
  diagrams.push({ key, ...small(d) });
}
await browser.close();
writeFileSync("public/people/drawings.v1.json", JSON.stringify({ diagrams, doodles: picks.doodles.map(([word, key]) => ({ word, key, strokes: sized(things.get(key)!, 100).map((q) => packed(q, 2)) })) }));
