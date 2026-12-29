// Generated flowcharts and state diagrams, labeled by the reader, for the stroke sorter: nested shapes, dashes, dots.
import { writeFileSync } from "node:fs";
import { generate } from "../../test/gen.ts";
import { generateStates } from "../../test/gen-state.ts";
import { recognize } from "../../src/reader/recognize.ts";
import * as D from "../../test/draw.ts";
import { TEMPLATES } from "../../src/app/templates.ts";
const out: string[] = [], r1 = (v: number) => Math.round(v * 10) / 10;
function add(strokes: any[], diagram: "flowchart" | "state", split: string) {
  const m = recognize(strokes, { diagram }), lab = strokes.map(() => 3);
  for (const e of m.edges) for (const i of e.strokes) lab[i] = 1;
  for (const n of [...m.nodes, ...m.groups]) for (const i of n.strokes) lab[i] = 0;
  out.push(JSON.stringify({ split, strokes: strokes.map((s) => s.pts.map((p: any) => [r1(p[0]), r1(p[1])])), lab, nodes: m.nodes.map((n) => ({ x: r1(n.bb.cx), y: r1(n.bb.cy), w: r1(n.bb.w), h: r1(n.bb.h) })), names: [], state: diagram === "state" }));
}
// Seeds well away from the benchmark's own.
for (const c of generate(777001, 2600)) add(c.strokes, "flowchart", "train");
for (const c of generateStates(777002, 2200)) add(c.strokes, "state", "train");
for (const c of generate(888001, 300)) add(c.strokes, "flowchart", "test");
for (const c of generateStates(888002, 300)) add(c.strokes, "state", "test");
for (let k = 0; k < 6; k++) for (const t of TEMPLATES) add(t.parts().map((p) => ({ pts: p.pts })), t.diagram, "train");
// Boxes in boxes, groups around shapes, dots in rings, two-way arrows, and marks filled in.
let s = 5; const R = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
D.reset(77);
for (let k = 0; k < 2200; k++) {
  const S: any[] = [], n = 2 + Math.floor(R() * 4), across = R() < 0.5; let at = 60;
  const spots: number[][] = [];
  for (let i = 0; i < n; i++) {
    const w = 80 + R() * 90, h = 44 + R() * 40, x = across ? at : 100 + R() * 30, y = across ? 100 + R() * 30 : at, q = R(), cx = x + w / 2, cy = y + h / 2;
    if (q < 0.3) S.push(D.box(x, y, w, h), D.box(x + 7 + R() * 4, y + 6 + R() * 3, w - 15 - R() * 5, h - 13 - R() * 4));
    else if (q < 0.4) S.push(D.triangle(x, y, w, h, R() < 0.4));
    else if (q < 0.5) S.push(D.parallelogram(x, y, w, h, R() < 0.5));
    else if (q < 0.6) S.push(D.invTrapezoid(x, y, w, h));
    else if (q < 0.72) { const r = 20 + R() * 12; S.push(D.ellipse(cx, cy, r, r), D.ellipse(cx, cy, r * 0.6, r * 0.6)); }
    else if (q < 0.82) { const r = 11 + R() * 5; S.push(D.ellipse(cx, cy, r, r), D.scribble(cx, cy, r * 0.4)); }
    else S.push(D.box(x, y, w, h));
    spots.push([x, y, w, h]); at += (across ? w : h) + 60 + R() * 60;
  }
  for (let i = 0; i + 1 < n; i++) {
    const a = spots[i], b = spots[i + 1], head = (["hook", "v", "none"] as const)[Math.floor(R() * 3)];
    const path: any = across ? [[a[0] + a[2] + 5, a[1] + a[3] / 2], [b[0] - 5, b[1] + b[3] / 2]] : [[a[0] + a[2] / 2, a[1] + a[3] + 5], [b[0] + b[2] / 2, b[1] - 5]];
    S.push(...(R() < 0.2 ? D.dashed(path, head) : D.arrow(path, head)));
  }
  if (R() < 0.35 && n > 2) { const g = spots.slice(0, 2), x0 = Math.min(...g.map((b) => b[0])) - 18, y0 = Math.min(...g.map((b) => b[1])) - 26, x1 = Math.max(...g.map((b) => b[0] + b[2])) + 18, y1 = Math.max(...g.map((b) => b[1] + b[3])) + 16; S.push(D.box(x0, y0, x1 - x0, y1 - y0)); }
  add(S, "flowchart", k < 2000 ? "train" : "test");
}
writeFileSync("data/gen.jsonl", out.join("\n") + "\n"); console.log(out.length);
