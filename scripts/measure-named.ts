/**
 * Scores the reader on drawings people made with the names written in: from Google's Didi set (see test/didi/README.md).
 *
 *   node scripts/measure-named.ts [file] [--floor] [--json] [--plain] [--misses] [--write]
 *
 * Shapes, looks, and arrows are scored as scripts/measure.ts scores them. A name is found when the reading gives its
 * shape or line some name, and right when that is what the chart says; letters' case is let go in "any case".
 * --write keeps the figures in test/didi/named.figures.json, which the docs print.
 * --plain reads each drawing without the ink networks, as if every stroke were a shape or a line.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { findMarks, type Nets } from "../src/ink/mark.ts";
import { nameOf, readInk, type InkReading, type InkStroke } from "../src/ink/marks.ts";
import { recognize } from "../src/reader/recognize.ts";
import { measure, type DidiCase, type DidiNode } from "./measure.ts";
import { loadNets } from "./ink/nets.ts";

export interface NamedCase extends Omit<DidiCase, "nodes" | "edges" | "rankdir"> {
  nodes: (DidiNode & { name: string })[];
  edges: [number, number, string][];
}
/** What the docs print: each a count and what it is out of. */
export interface NamedFigures extends Record<"found" | "looks" | "arrows" | "names" | "namesExact" | "namesSeen" | "lineNames" | "whole" | "all", [number, number]> {
  things: number;
  drawings: number;
}
export const FLOOR = { found: 0.985, looks: 0.91, arrows: 0.92, names: 0.87, lineNames: 0.56 };

export function measureNamed(cases: readonly NamedCase[], nets: Nets | null) {
  const inkMs: number[] = [], reads = new Map<string, InkReading>(), byStrokes = new Map(cases.map((c) => [c.strokes, c]));
  const read = (strokes: DidiCase["strokes"]) => {
    const list: InkStroke[] = strokes.map((pts, id) => ({ id, pts })), t = performance.now(), marks = nets ? findMarks(nets, list) : [];
    inkMs.push(performance.now() - t);
    const r = nets ? readInk(list, marks) : { ...recognize(list), written: {}, things: {}, notes: [], bare: [] };
    reads.set(byStrokes.get(strokes)!.key, r);
    return r;
  };
  const shapes = measure(cases.map((c) => ({ ...c, rankdir: "", edges: c.edges.map((e): [number, number] => [e[0], e[1]]) })), read);
  const n = { shape: { all: 0, found: 0, right: 0, any: 0 }, line: { all: 0, found: 0, right: 0, any: 0 } }, wrong: string[] = [];
  let whole = 0;
  for (const c of cases) {
    const r = reads.get(c.key)!, of = c.nodes.map((T) => r.nodes.filter((x) => Math.abs(x.bb.cx - T.x) < T.w / 2 && Math.abs(x.bb.cy - T.y) < T.h / 2).sort((a, b) => Math.hypot(a.bb.cx - T.x, a.bb.cy - T.y) - Math.hypot(b.bb.cx - T.x, b.bb.cy - T.y))[0]);
    let all = !shapes.misses.some((m) => m.key === c.key);
    const tally = (k: "shape" | "line", want: string, got: string) => {
      n[k].all++;
      n[k].found += +!!got;
      n[k].right += +(got === want);
      n[k].any += +(got.toLowerCase() === want.toLowerCase());
      if (got.toLowerCase() !== want.toLowerCase()) (all = false), wrong.push(`${want} → ${got || "nothing"}`);
    };
    c.nodes.forEach((T, i) => T.name && tally("shape", T.name, of[i] ? nameOf(r, of[i].id) : ""));
    for (const [a, b, name] of c.edges) if (name) {
      const e = r.edges.find((x) => x.from === of[a]?.id && x.to === of[b]?.id);
      tally("line", name, e ? nameOf(r, e.id) : "");
    }
    whole += +all;
  }
  inkMs.sort((a, b) => a - b);
  return { shapes, names: n, whole, wrong, inkMs: { median: inkMs[inkMs.length >> 1], most: inkMs[inkMs.length - 1] } };
}

if (import.meta.main) {
  const args = process.argv.slice(2), file = args.find((a) => !a.startsWith("--")) ?? "test/didi/named.json.gz", plain = args.includes("--plain");
  const nets = plain ? null : await loadNets();
  const cases: NamedCase[] = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")), m = measureNamed(cases, nets);
  const pct = (a: number, b: number) => ((100 * a) / Math.max(1, b)).toFixed(1) + "%", s = m.shapes, n = m.names;
  if (args.includes("--json")) console.log(JSON.stringify({ ...m, wrong: undefined, shapes: { ...s, misses: undefined } }));
  else {
    console.log(`${s.drawings} drawings with names, from ${file}${plain ? ", read without the ink networks" : ""}`);
    console.log(`  shapes found    ${pct(s.found, s.shapes)} (${s.found} of ${s.shapes}), ${s.extraShapes} extra`);
    console.log(`  looks right     ${pct(s.looksRight, s.looks)} (${s.looksRight} of ${s.looks})`);
    console.log(`  arrows right    ${pct(s.arrowsRight, s.arrows)} (${s.arrowsRight} of ${s.arrows}), ${s.extraArrows} extra`);
    console.log(`  shapes' names   ${pct(n.shape.right, n.shape.all)} right, ${pct(n.shape.any, n.shape.all)} any case, ${pct(n.shape.found, n.shape.all)} found, of ${n.shape.all}`);
    console.log(`  lines' names    ${pct(n.line.right, n.line.all)} right, ${pct(n.line.any, n.line.all)} any case, ${pct(n.line.found, n.line.all)} found, of ${n.line.all}`);
    console.log(`  whole drawings  ${pct(s.whole, s.drawings)} shapes and arrows, ${pct(m.whole, s.drawings)} with every name`);
    console.log(`  time            ink ${m.inkMs.median?.toFixed(1)} ms in the middle, ${m.inkMs.most?.toFixed(0)} ms at most`);
    if (args.includes("--misses")) console.log(m.wrong.slice(0, 120).join(" | ") + "\n" + s.misses.slice(0, 60).map((x) => `  ${x.key}: ${x.why}`).join("\n"));
  }
  if (args.includes("--write") && nets) {
    const f: NamedFigures = { things: nets.things.names.length, drawings: s.drawings, found: [s.found, s.shapes], looks: [s.looksRight, s.looks], arrows: [s.arrowsRight, s.arrows], names: [n.shape.any, n.shape.all], namesExact: [n.shape.right, n.shape.all], namesSeen: [n.shape.found, n.shape.all], lineNames: [n.line.any, n.line.all], whole: [s.whole, s.drawings], all: [m.whole, s.drawings] };
    writeFileSync(new URL("../test/didi/named.figures.json", import.meta.url), JSON.stringify(f, null, 2) + "\n");
  }
  if (args.includes("--floor")) {
    const got = { found: s.found / s.shapes, looks: s.looksRight / s.looks, arrows: s.arrowsRight / s.arrows, names: n.shape.any / n.shape.all, lineNames: n.line.any / n.line.all };
    const low = (Object.keys(FLOOR) as (keyof typeof FLOOR)[]).filter((k) => got[k] < FLOOR[k]).map((k) => `${k} ${pct(got[k], 1)} < ${pct(FLOOR[k], 1)}`);
    if (low.length) {
      console.error("Below the floor: " + low.join(", "));
      process.exit(1);
    }
  }
}
