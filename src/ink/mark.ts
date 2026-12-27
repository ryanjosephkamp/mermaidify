/** Finds a drawing's marks: which strokes are writing and drawings of things, which belong together, and what each says or shows. */
import { bbox, dist, inside, pathLength, type Box, type Point } from "../reader/geometry.ts";
import { drawnZoom, recognize } from "../reader/recognize.ts";
import type { InkStroke, Mark } from "./marks.ts";
import type { Net } from "./net.ts";
import type { Ink } from "./prepare.ts";
import { sort } from "./sorter.ts";
import { spell, type Lexicon } from "./spell.ts";
import { nameThing } from "./things.ts";
import { letters } from "./words.ts";

export interface Nets {
  sorter: Net;
  /** The sorter taught further on sheets that hold no diagram; it speaks only when a sheet looks like one of those. */
  doodle: Net;
  words: Net;
  things: Net;
  list: Lexicon | null;
}
const OUTLINE = 0, LINE = 1, WRITING = 2, THING = 3;
/** How sure the sorter must be before the reader is told that a stroke is an outline, or a line. */
export const SURE = { outline: 0.6, line: 0.6 };
/** The most strokes sorted at once; a bigger drawing is sorted in parts, each with its neighbors around it. */
const ONCE = 220, PART = 110;
/** The most strokes a sheet with no diagram on it is taken to have. */
const DOODLE = 48;

/** How many letters tall a straight stroke is when it can be no letter's. */
const LONG = 2.6;

function sortAll(net: Net, strokes: Ink, unit: number): Float32Array[] {
  if (strokes.length <= ONCE) return sort(net, strokes, unit);
  const mid = strokes.map((s) => { const b = bbox(s); return [b.cx, b.cy] as Point; }), out: Float32Array[] = [];
  for (let from = 0; from < strokes.length; from += PART) {
    const own = strokes.map((_, i) => i).slice(from, from + PART), c = bbox(own.map((i) => mid[i]));
    const near = strokes.map((_, i) => i).filter((i) => i < from || i >= from + PART).sort((a, b) => dist(mid[a], [c.cx, c.cy]) - dist(mid[b], [c.cx, c.cy])).slice(0, ONCE - own.length);
    const all = [...own, ...near].sort((a, b) => a - b), p = sort(net, all.map((i) => strokes[i]), unit);
    all.forEach((i, k) => i >= from && i < from + PART && (out[i] = p[k]));
  }
  return out;
}

/**
 * What each stroke is. A sheet of doodles and words alone is told by the sorter that knows those best; everything else
 * by the one that knows diagrams. The first strokes of a diagram can pass for a doodle, a box with a circle in it for
 * a camera, so the doodle must be named more surely than the other sorter takes the strokes for outlines and lines.
 */
function sortSheet(nets: Nets, strokes: Ink, unit: number): Float32Array[] {
  const p = sortAll(nets.sorter, strokes, unit);
  if (strokes.length > DOODLE) return p;
  const q = sort(nets.doodle, strokes, unit), k = q.map((r) => r.indexOf(Math.max(...r)));
  if (!k.includes(THING) || k.some((x) => x === OUTLINE || x === LINE)) return p;
  const diagram = p.reduce((a, r) => a + r[OUTLINE] + r[LINE], 0) / p.length, named = nameThing(nets.things, strokes.filter((_, i) => k[i] === THING), 1)[0]?.p ?? 0;
  if (diagram + (strokes.length <= 2 ? 0.3 : 0) >= named + 0.5) return p;
  // Shapes with a line from one to another, and nothing left over, are a diagram however much they look like an hourglass,
  // and so is one shape with a frame drawn around it, which could pass for a camera.
  const r = recognize(strokes.map((pts, id) => ({ id, pts: [...pts] })));
  return !r.unused.length && (r.edges.some((e) => e.from !== e.to) || (strokes.length === 2 && r.groups.length > 0)) ? p : q;
}

/** Sets of things that belong together, joined pair by pair. */
function sets(n: number, joined: (a: number, b: number) => boolean): number[][] {
  const up = Array.from({ length: n }, (_, i) => i), top = (i: number): number => (up[i] === i ? i : (up[i] = top(up[i])));
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (top(a) !== top(b) && joined(a, b)) up[top(a)] = top(b);
  const out = new Map<number, number[]>();
  for (let i = 0; i < n; i++) out.set(top(i), [...(out.get(top(i)) ?? []), i]);
  return [...out.values()];
}
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);

/** Writing's strokes as lines of text, the top one first, each in the order it was written. */
export function textLines(strokes: Ink): number[][] {
  const b = strokes.map((s) => bbox(s)), hs = b.map((x) => x.h).sort((p, q) => p - q), tall = hs[Math.floor(hs.length * 0.7)] || 1;
  const big = b.flatMap((x, i) => (x.h >= tall * 0.45 ? [i] : []));
  const rows = sets(big.length, (p, q) => { const x = b[big[p]], y = b[big[q]]; return overlap(x.y0, x.y1, y.y0, y.y1) > 0.45 * Math.min(x.h, y.h); }).map((r) => r.map((k) => big[k]));
  const mid = (r: number[]) => { const q = bbox(r.map((i): Point => [b[i].cx, b[i].cy])); return q.cy; };
  for (let i = 0; i < b.length; i++) if (!big.includes(i)) {
    // A dot, a dash, or a cross goes with the row whose letters are nearest.
    let best = 0, d = Infinity;
    rows.forEach((r, k) => { for (const j of r) if (big.includes(j)) { const g = Math.hypot(Math.max(b[j].x0 - b[i].x1, b[i].x0 - b[j].x1, 0), Math.max(b[j].y0 - b[i].y1, b[i].y0 - b[j].y1, 0) * 1.5); if (g < d) [d, best] = [g, k]; } });
    rows[best]?.push(i);
  }
  if (!rows.length) rows.push(b.map((_, i) => i));
  return rows.sort((p, q) => mid(p) - mid(q)).map((r) => inOrder(r, b, tall));
}
/** The order written, except that a letter put in later goes to its place. */
function inOrder(row: number[], b: Box[], tall: number): number[] {
  const out: number[] = [];
  for (const i of row.sort((p, q) => p - q)) {
    const after = out.filter((j) => b[j].cx > b[i].cx + tall * 0.5 && b[j].h > tall * 0.45).length;
    if (b[i].h > tall * 0.45 && after >= 2) out.splice(out.findIndex((j) => b[j].cx > b[i].cx && b[j].h > tall * 0.45), 0, i);
    else out.push(i);
  }
  return out;
}

export function readWriting(nets: Nets, strokes: Ink): Omit<Mark, "ids" | "kind"> {
  const rows = textLines(strokes).map((r) => spell(letters(nets.words, r.map((i) => strokes[i])), nets.words.chars, nets.list, 4)).filter((r) => r.length);
  if (!rows.length) return { text: "", others: [], sure: 0 };
  const odds = rows.map((r) => 1 / r.reduce((a, x) => a + Math.exp(Math.max(-30, x.score - r[0].score)), 0)), weak = odds.indexOf(Math.min(...odds));
  const text = (k: number) => rows.map((r, i) => (i === weak ? (r[k] ?? r[0]) : r[0]).text).join(" ");
  return { text: text(0), others: rows[weak].slice(1).map((_, k) => text(k + 1)), sure: Math.min(...odds) };
}

/** How sure the sorter must be of a thing's strokes, or its name of the thing, for the strokes to be one and not the start of a shape. */
const REAL = { strokes: 0.93, name: 0.6 };
/** How sure its name must be when one stroke is all there is of it, and that stroke is a clean circle, box, or diamond. */
const PLAIN = 0.8;

export function findMarks(nets: Nets, strokes: readonly InkStroke[]): Mark[] {
  const all = strokes.filter((s) => s.pts.length > 0);
  if (!all.length) return [];
  const px = 1 / drawnZoom(all), p = sortSheet(nets, all.map((s) => s.pts), 100 * px), { marks, doubt } = marksFrom(nets, all, p, px);
  if (!doubt.length) return marks;
  // Strokes that make no thing after all are read again as whatever else they looked most like.
  for (const i of doubt) p[i][THING] = 0;
  return marksFrom(nets, all, p, px).marks;
}

function marksFrom(nets: Nets, all: readonly InkStroke[], p: Float32Array[], px: number): { marks: Mark[]; doubt: number[] } {
  const ink = all.map((s) => s.pts), b = ink.map((s) => bbox(s)), doubt: number[] = [];
  const kind = p.map((r) => r.indexOf(Math.max(...r)));
  // A long straight stroke under a word is the line the word names, not an underline.
  const hs = b.flatMap((x, i) => (kind[i] === WRITING ? [x.h] : [])).sort((x, y) => x - y), letter = Math.max(8 * px, hs[Math.floor(hs.length * 0.7)] ?? 0);
  const straight = (q: readonly Point[]) => dist(q[0], q[q.length - 1]) > 0.88 * pathLength(q);
  kind.forEach((k, i) => { if (k === WRITING && dist(ink[i][0], ink[i][ink[i].length - 1]) > letter * LONG && straight(ink[i])) (kind[i] = LINE), (p[i][LINE] = 1); });
  // With what is surely writing or a thing set aside, the shapes say which strokes share a place.
  const part = (i: number) => (kind[i] === OUTLINE && p[i][OUTLINE] > SURE.outline ? "outline" : kind[i] === LINE && p[i][LINE] > SURE.line ? "line" : undefined);
  const shapes = () => { const rest = all.flatMap((_, i) => (kind[i] < WRITING ? [i] : [])); return { rest, r: recognize(rest.map((i) => ({ ...all[i], part: part(i) }))) }; };
  let { rest, r } = shapes();
  const within = (i: number, poly: readonly Point[]) => ink[i].filter((q) => inside(q, poly)).length >= 0.8 * ink[i].length;
  let changed = false;
  for (const n of r.nodes) {
    const own = new Set(n.strokes.map((k) => rest[k])), ins = all.flatMap((_, i) => (!own.has(i) && within(i, n.poly) ? [i] : []));
    const marks = ins.filter((i) => kind[i] >= WRITING);
    if (!marks.length) continue;
    // A stray bar or loop among letters is a letter's, and one among a drawing's strokes the drawing's.
    const sum = (k: number) => marks.reduce((a, i) => a + Math.log(p[i][k] + 1e-4), 0), most = sum(WRITING) >= sum(THING) ? WRITING : THING;
    for (const i of ins) {
      if (kind[i] < WRITING && p[i][kind[i]] < 0.97) (kind[i] = most), (changed = true);
      // One odd stroke among many follows the rest.
      else if (kind[i] >= WRITING && kind[i] !== most && marks.length >= 3 && marks.filter((j) => kind[j] !== most).length === 1 && p[i][kind[i]] < 0.95) kind[i] = most;
    }
  }
  if (changed) ({ rest, r } = shapes());
  // Two short strokes at a line's end are its head, however much they look like a letter.
  const ends = r.edges.flatMap((e) => [e.pts[0], e.pts[e.pts.length - 1]]).concat(r.unused.flatMap((k) => { const q = ink[rest[k]]; return q.length > 1 ? [q[0], q[q.length - 1]] : []; }));
  for (let i = 0; i < all.length; i++)
    if (kind[i] === WRITING && Math.max(b[i].w, b[i].h) < 30 * px && p[i][LINE] > 0.02 && ends.some((q) => q[0] > b[i].x0 - 7 * px && q[0] < b[i].x1 + 7 * px && q[1] > b[i].y0 - 7 * px && q[1] < b[i].y1 + 7 * px) && !all.some((_, j) => j !== i && kind[j] === WRITING && Math.hypot(Math.max(b[j].x0 - b[i].x1, b[i].x0 - b[j].x1, 0), Math.max(b[j].y0 - b[i].y1, b[i].y0 - b[j].y1, 0)) < 14 * px)) kind[i] = LINE;

  const place = (i: number) => r.nodes.filter((n) => within(i, n.poly)).sort((x, y) => x.bb.w * x.bb.h - y.bb.w * y.bb.h)[0]?.id ?? "";
  const where = all.map((_, i) => (kind[i] >= WRITING ? place(i) : "")), out: Mark[] = [];
  for (const k of [WRITING, THING]) {
    const idx = all.flatMap((_, i) => (kind[i] === k ? [i] : [])), high = idx.map((i) => b[i].h).sort((x, y) => x - y), tall = Math.max(8 * px, high[Math.floor(high.length * 0.6)] ?? 0);
    const groups = sets(idx.length, (x, y) => {
      const i = idx[x], j = idx[y];
      if (where[i] !== where[j]) return false;
      if (where[i]) return true;
      const gx = Math.max(b[j].x0 - b[i].x1, b[i].x0 - b[j].x1, 0), gy = Math.max(b[j].y0 - b[i].y1, b[i].y0 - b[j].y1, 0);
      // Letters stand a little apart, and lines of writing closer than that; a drawing's strokes nearly touch.
      return k === WRITING ? gx < tall * 1.3 && gy < tall * 0.7 : Math.hypot(gx, gy) < 16 * px;
    });
    for (const g of groups) {
      const ids = g.map((x) => idx[x]).sort((x, y) => x - y), own = ids.map((i) => ink[i]);
      if (k === WRITING) {
        const m = readWriting(nets, own);
        if (m.text) out.push({ kind: "writing", ids: ids.map((i) => all[i].id), ...m });
      } else {
        // A bar or two is a slip of the pen, not a drawing.
        if (own.length <= 2 && own.every(straight)) continue;
        const guess = nameThing(nets.things, own);
        const clean = own.length === 1 && recognize([{ pts: [...own[0]] }]).nodes.some((n) => n.kind === "circle" || n.kind === "rect" || n.kind === "diamond");
        if ((guess[0]?.p ?? 0) < (clean ? PLAIN : ids.reduce((a, i) => a + p[i][THING], 0) / ids.length < REAL.strokes ? REAL.name : 0)) {
          doubt.push(...ids.filter((i) => p[i][THING] > 0));
          continue;
        }
        if (guess.length) out.push({ kind: "thing", ids: ids.map((i) => all[i].id), text: guess[0].name, others: guess.slice(1).map((x) => x.name), sure: guess[0].p });
      }
    }
  }
  for (const what of ["outline", "line"] as const) {
    const ids = all.flatMap((s, i) => (part(i) === what ? [s.id] : []));
    if (ids.length) out.push({ kind: what, ids, text: "", others: [], sure: SURE[what] });
  }
  return { marks: out, doubt };
}
