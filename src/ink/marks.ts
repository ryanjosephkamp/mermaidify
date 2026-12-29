/**
 * Handwriting and drawings beside the shapes and lines. A mark is some of the drawing's strokes that together are a name
 * or a drawing of a thing. The reader reads the shapes and lines with the marks set aside, and each mark then goes to
 * the shape it is in or the line it is beside; one that stands alone becomes a shape of its own. A mark may also say
 * only that strokes are surely outlines, or surely lines, which helps the reader put them together.
 */
import { bbox, dist, inside, lineDist, pathLength, polyDist, type Box, type Point } from "../reader/geometry.ts";
import { drawnZoom, recognize, type ReadOptions, type Reading, type ReadEdge, type ReadShape, type Stroke } from "../reader/recognize.ts";

export interface InkStroke extends Stroke {
  id: number;
}
export interface Mark {
  kind: "writing" | "thing" | "outline" | "line";
  /** The strokes it was drawn with, by id. */
  ids: number[];
  /** What it says, or the name of what it shows, and the next best answers. */
  text: string;
  others: string[];
  /** How sure the first answer is, from 0 to 1. */
  sure: number;
}
export interface InkReading extends Reading {
  /** The writing that names each shape or line, and the drawing in each shape, by the shape's or the line's id. */
  written: Record<string, Mark>;
  things: Record<string, Mark>;
  /** Writing that names nothing: notes on the page. */
  notes: Mark[];
  /** Shapes no outline was drawn for: a thing, or a word with a line to it, standing on its own. */
  bare: string[];
}

/** How far a line's name may be from the line, a thing's name from the thing, and a line's end from a bare word, in screen pixels. */
const BESIDE = 64, CAPTION = 44, TOUCH = 34, MARGIN = 9;

/** The most of a word a line's end may have passed, as a share of the word's length, for the word to stand at that end. */
const BEHIND = 0.4;

const boxGap = (a: Box, b: Box) => Math.hypot(Math.max(a.x0 - b.x1, b.x0 - a.x1, 0), Math.max(a.y0 - b.y1, b.y0 - a.y1, 0));
/** How far a box is from a line: 0 when the line runs through it. */
export function boxToLine(b: Box, line: readonly Point[]): number {
  let m = Infinity;
  const corners: Point[] = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
  for (const [x, y] of line) m = Math.min(m, Math.hypot(Math.max(b.x0 - x, x - b.x1, 0), Math.max(b.y0 - y, y - b.y1, 0)));
  for (const c of corners) m = Math.min(m, lineDist(c, line));
  return m;
}
/** Whether a line passes a box, which lies at its side and not off one of its ends. */
function passes(b: Box, line: readonly Point[]): boolean {
  const c: Point = [b.cx, b.cy], all = pathLength(line);
  let near = Infinity, at = 0, gone = 0;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1], dx = line[i][0] - x0, dy = line[i][1] - y0, l = Math.hypot(dx, dy), t = l ? Math.max(0, Math.min(1, ((c[0] - x0) * dx + (c[1] - y0) * dy) / (l * l))) : 0;
    const d = Math.hypot(x0 + dx * t - c[0], y0 + dy * t - c[1]);
    if (d < near) (near = d), (at = gone + t * l);
    gone += l;
  }
  return at > all * 0.1 && at < all * 0.9;
}
/** A box drawn around a mark, as a hand would, so the reader finds a shape there. */
function around(b: Box, m: number): Point[] {
  const x0 = b.x0 - m, y0 = b.y0 - m, x1 = b.x1 + m, y1 = b.y1 + m, out: Point[] = [], c: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  for (let i = 0; i < 4; i++) for (let k = 0; k < 12; k++) out.push([c[i][0] + ((c[i + 1][0] - c[i][0]) * k) / 12, c[i][1] + ((c[i + 1][1] - c[i][1]) * k) / 12]);
  out.push(c[4]);
  return out;
}

/**
 * An outline drawn around a mark in pieces that together were no shape the reader knows, such as an octagon in eight
 * lines: the way out from the mark's middle meets ink nearly all the way round. Its points, and the strokes it is of.
 */
function ringed(b: Box, loose: readonly (readonly [number, readonly Point[]])[], reach: number): { pts: Point[]; of: number[] } | null {
  const N = 40, hit = new Array<Point | null>(N).fill(null), far = new Array<number>(N).fill(Infinity), whose = new Array<number>(N).fill(-1), most = Math.max(b.w, b.h) * 0.5 + reach;
  for (const [i, p] of loose)
    for (let k = 1; k < p.length; k++) {
      const steps = Math.max(1, Math.ceil(dist(p[k - 1], p[k]) / 4));
      for (let q = 0; q <= steps; q++) {
        const x = p[k - 1][0] + ((p[k][0] - p[k - 1][0]) * q) / steps, y = p[k - 1][1] + ((p[k][1] - p[k - 1][1]) * q) / steps, dx = x - b.cx, dy = y - b.cy;
        // Measured as if the mark's box were square, so a long word's ring is looked at evenly.
        const d = Math.hypot(dx, dy), at = Math.floor(((Math.atan2(dy / (b.h + 20), dx / (b.w + 20)) / (2 * Math.PI) + 1) % 1) * N) % N;
        if (d < far[at] && d < most * 1.6) (far[at] = d), (hit[at] = [x, y]), (whose[at] = i);
      }
    }
  const pts = hit.filter((h): h is Point => h !== null);
  if (pts.length < 0.82 * N) return null;
  const ring = bbox(pts);
  if (ring.x0 > b.x0 + 4 || ring.x1 < b.x1 - 4 || ring.y0 > b.y0 + 4 || ring.y1 < b.y1 - 4) return null;
  return { pts: [...pts, pts[0]], of: [...new Set(whose)].filter((i) => i >= 0) };
}

export function readInk(strokes: readonly InkStroke[], marks: readonly Mark[], options: ReadOptions = {}): InkReading {
  const at = new Map(strokes.map((s, i) => [s.id, i])), parts = new Map(marks.flatMap((m) => (m.kind === "outline" || m.kind === "line" ? m.ids.map((id) => [id, m.kind as "outline" | "line"] as const) : [])));
  if (parts.size) strokes = strokes.map((s) => (parts.has(s.id) ? { ...s, part: parts.get(s.id) } : s));
  const live = marks.filter((m) => m.kind === "writing" || m.kind === "thing").map((m) => ({ ...m, ids: m.ids.filter((id) => at.has(id)) })).filter((m) => m.ids.length);
  if (!live.length) return { ...recognize(strokes, options), written: {}, things: {}, notes: [], bare: [] };
  const set = new Set(live.flatMap((m) => m.ids)), plain = strokes.flatMap((s, i) => (set.has(s.id) ? [] : [i])), zoom = drawnZoom(strokes);
  const boxes = new Map(live.map((m) => [m, bbox(m.ids.flatMap((id) => strokes[at.get(id)!].pts))]));
  const colorOf = (m: Mark) => strokes[at.get(m.ids[0])!].color, reach = (px: number) => px / zoom;
  /** Reads the shapes and lines, with a box around each mark in `alone`, or the outline drawn around it in pieces. */
  const rings = new Map<Mark, { pts: Point[]; of: number[] }>();
  const read = (alone: readonly Mark[]) => {
    const made: Stroke[] = alone.map((m) => ({ pts: rings.get(m)?.pts ?? around(boxes.get(m)!, reach(MARGIN)), color: colorOf(m), zoom }));
    const spent = new Set([...rings.values()].flatMap((r) => r.of));
    // A stroke of an outline already stands in it, so it is left as a dot of ink the reader passes over.
    const r = recognize([...plain.map((i) => (spent.has(i) ? { ...strokes[i], pts: strokes[i].pts.slice(0, 1) } : strokes[i])), ...made], options);
    return { r, of: (i: number) => (i < plain.length ? null : alone[i - plain.length]) };
  };
  const holds = (r: Reading, m: Mark): ReadShape | undefined => {
    const b = boxes.get(m)!, c: Point = [b.cx, b.cy];
    return r.nodes.filter((n) => inside(c, n.poly) && n.bb.w * n.bb.h > b.w * b.h * 0.5).sort((x, y) => x.bb.w * x.bb.h - y.bb.w * y.bb.h)[0];
  };
  let got = read([]);
  const first = got.r, loose = live.filter((m) => !holds(first, m));
  const things = loose.filter((m) => m.kind === "thing");
  // Lines reach the things first, so a word beside one of those lines is the line's name.
  if (things.length) got = read(things);
  // A word a line runs up to, where no shape is, is a shape too; one beside a thing is the thing's name, and one along a line the line's.
  const left = got.r.unused.filter((i) => i < plain.length).map((i) => strokes[plain[i]]).filter((s) => s && s.pts.length > 1);
  const nearThing = (m: Mark) => things.map((t) => [boxGap(boxes.get(t)!, boxes.get(m)!), t] as const).filter(([d]) => d < reach(CAPTION)).sort((a, b) => a[0] - b[0])[0]?.[1];
  const words = loose.filter((m) => {
    if (m.kind !== "writing" || nearThing(m)) return false;
    const b = boxes.get(m)!, box: Point[] = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
    return left.some((s) => {
      const l = pathLength(s.pts), n = s.pts.length - 1, from = (p: Point, way: readonly Point[]) => way.find((q) => dist(p, q) > Math.min(l * 0.3, reach(40))) ?? way[way.length - 1];
      return ([[s.pts[0], s.pts], [s.pts[n], [...s.pts].reverse()]] as const).some(([p, way]) => {
        const d = inside(p, box) ? 0 : polyDist(p, box);
        if (d >= reach(TOUCH)) return false;
        const q = from(p, way), k = dist(p, q) || 1;
        // The word lies ahead of the line's end; one the line runs along or under is the line's own name.
        const ahead = box.map((c) => ((c[0] - p[0]) * (p[0] - q[0]) + (c[1] - p[1]) * (p[1] - q[1])) / k), near = Math.min(...ahead), far = Math.max(...ahead);
        if (-near > (far - near) * BEHIND) return false;
        if (!d) return true;
        const on: Point = [p[0] + ((p[0] - q[0]) / k) * d * 1.3, p[1] + ((p[1] - q[1]) / k) * d * 1.3];
        return inside(on, box) || polyDist(on, box) < reach(MARGIN);
      });
    });
  });
  const spare = first.unused.map((i) => [plain[i], strokes[plain[i]].pts] as const);
  if (spare.length)
    for (const m of loose) {
      const ring = ringed(boxes.get(m)!, spare, reach(150));
      if (ring) rings.set(m, ring);
    }
  const alone = [...new Set([...things, ...words, ...rings.keys()])];
  if (alone.length) got = read(alone);
  const r = got.r, written: Record<string, Mark> = {}, drawn: Record<string, Mark> = {}, notes: Mark[] = [], bare: string[] = [], placed = new Map<Mark, string>();
  for (const n of r.nodes)
    for (const i of n.strokes) {
      const m = got.of(i);
      if (!m) continue;
      placed.set(m, n.id);
      if (!rings.has(m)) bare.push(n.id);
      (m.kind === "thing" ? drawn : written)[n.id] ??= m;
    }
  const join = (to: Record<string, Mark>, id: string, m: Mark) => {
    const was = to[id];
    if (!was) return void (to[id] = m);
    // Two marks for one shape read from the top down, or from the left.
    const [a, b] = [was, m].sort((x, y) => boxes.get(x)!.cy - boxes.get(y)!.cy || boxes.get(x)!.cx - boxes.get(y)!.cx);
    const both: Mark = { kind: m.kind, ids: [...a.ids, ...b.ids], text: `${a.text} ${b.text}`.trim(), others: [], sure: Math.min(a.sure, b.sure) };
    boxes.set(both, bbox(both.ids.flatMap((id) => strokes[at.get(id)!].pts)));
    to[id] = both;
  };
  const beside: { d: number; e: ReadEdge; m: Mark }[] = [];
  for (const m of live) {
    if (placed.has(m)) continue;
    const b = boxes.get(m)!, n = holds(r, m);
    if (n) {
      if (m.kind === "thing" && drawn[n.id]) continue;
      join(m.kind === "thing" ? drawn : written, n.id, m);
      continue;
    }
    if (m.kind === "thing") {
      notes.push(m);
      continue;
    }
    // Beside a thing it is the thing's name, unless a line passes nearer: a word at a line's side is the line's.
    const t = nearThing(m), own = t && placed.get(t), room = t ? boxGap(boxes.get(t)!, b) : 0;
    if (own && !r.edges.some((e) => boxToLine(b, e.pts) < room && passes(b, e.pts))) {
      join(written, own, m);
      continue;
    }
    // Along a line: the nearest with no name yet, unless the writing is the title of the group it is in.
    const g = r.groups.filter((x) => inside([b.cx, b.cy], x.poly)).sort((x, y) => x.bb.w * x.bb.h - y.bb.w * y.bb.h)[0];
    const along = r.edges.map((e) => [boxToLine(b, e.pts), e] as const).sort((x, y) => x[0] - y[0]), near = along[0], top = g ? b.y0 - g.bb.y0 : Infinity;
    if (near && near[0] < reach(BESIDE) && !(g && top < near[0])) beside.push(...along.filter(([d]) => d < reach(BESIDE)).map(([d, e]) => ({ d, e, m })));
    else if (g && top < Math.max(reach(60), g.bb.h * 0.35)) join(written, g.id, m);
    else {
      const over = r.groups.find((x) => b.cx > x.bb.x0 && b.cx < x.bb.x1 && x.bb.y0 - b.y1 >= -4 && x.bb.y0 - b.y1 < reach(CAPTION));
      if (over && !written[over.id]) join(written, over.id, m);
      else notes.push(m);
    }
  }
  // Lines side by side, there and back, each take the writing nearest to it; what is left over joins the nearest line's name.
  const named = new Set<Mark>();
  beside.sort((x, y) => x.d - y.d);
  for (const { e, m } of beside) if (!named.has(m) && !written[e.id]) (written[e.id] = m), named.add(m);
  for (const { e, m } of beside) if (!named.has(m)) join(written, e.id, m), named.add(m);
  const back = (list: number[]) => [...new Set(list.flatMap((i) => (i < plain.length ? [plain[i]] : (rings.get(got.of(i)!)?.of ?? got.of(i)!.ids.map((id) => at.get(id)!)))))], ringOf = new Set([...rings.values()].flatMap((x) => x.of));
  return {
    ...r,
    nodes: r.nodes.map((n) => ({ ...n, strokes: back(n.strokes) })),
    groups: r.groups.map((g) => ({ ...g, strokes: back(g.strokes) })),
    edges: r.edges.map((e) => ({ ...e, strokes: back(e.strokes) })),
    unused: r.unused.filter((i) => i < plain.length).map((i) => plain[i]).filter((i) => !ringOf.has(i)),
    written,
    things: drawn,
    notes,
    bare,
  };
}

/** What a name is made of when nothing was typed: the writing, or the name of the thing drawn. */
export const nameOf = (r: InkReading, id: string): string => r.written[id]?.text || (r.things[id] ? title(r.things[id].text) : "");
export const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
