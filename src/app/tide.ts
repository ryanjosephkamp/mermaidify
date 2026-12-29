/**
 * The drawing turning into its diagram, on the same sheet. Each shape's outline, each line, and each name in the ink is
 * paired with its own in the diagram Mermaid drew; between the two, points flow along straight ways, a little later
 * the farther along the drawing they are, so the ink runs into place rather than jumping.
 */
import { bbox, resample, type Point } from "../reader/geometry.ts";
import type { InkReading } from "../ink/marks.ts";
import type { Act, DrawnStroke, Look, View } from "./pad.ts";

export interface Twin {
  id: string;
  kind: "node" | "group" | "edge";
  color: string;
  /** The outline or the line, as drawn and as Mermaid has it, point for point, in drawing units. */
  from: Point[];
  to: Point[];
  /** How far along the drawing it is, from 0 to 1. */
  rank: number;
  /** The strokes it was drawn with. */
  own: DrawnStroke[];
  /** Writing on its way to the diagram's own lettering, or a thing's drawing on its way to its place there. */
  ink: { strokes: DrawnStroke[]; box: { cx: number; cy: number; w: number; h: number }; to: Box4; stays: boolean }[];
  label: { text: string[]; at: Point; size: number } | null;
  /** Heads at the far end, or at both. */
  heads: 0 | 1 | 2;
  /** The shapes a line joins. */
  ends?: [string, string];
  bare: boolean;
  /** Nothing outlines it in the diagram either: a drawing standing on its own. */
  ghost: boolean;
  dash: boolean;
  thick: boolean;
}
export interface Box4 {
  cx: number;
  cy: number;
  w: number;
  h: number;
}
export interface Scene {
  twins: Twin[];
  /** Strokes with no place in the diagram. */
  rest: DrawnStroke[];
  /** Where the diagram's top left corner is on the sheet, and its size. */
  x: number;
  y: number;
  w: number;
  h: number;
}
const POINTS = 72, LINE = 48;

/** An outline's points turned to start and run as another's do, so the two pair with the least travel. */
export function turned(from: readonly Point[], to: readonly Point[]): Point[] {
  const n = from.length, a = bbox(from), b = bbox(to), f = from.map(([x, y]): Point => [(x - a.cx) / (a.w || 1), (y - a.cy) / (a.h || 1)]), t = to.map(([x, y]): Point => [(x - b.cx) / (b.w || 1), (y - b.cy) / (b.h || 1)]);
  let best = Infinity, at = 0, way = 1;
  for (const d of [1, -1])
    for (let s = 0; s < n; s += 2) {
      let sum = 0;
      for (let i = 0; i < n && sum < best; i += 3) {
        const q = t[(((s + d * i) % n) + n) % n];
        sum += (f[i][0] - q[0]) ** 2 + (f[i][1] - q[1]) ** 2;
      }
      if (sum < best) [best, at, way] = [sum, s, d];
    }
  return from.map((_, i) => to[(((at + way * i) % n) + n) % n]);
}

const ringOf = (p: readonly Point[], n: number): Point[] => resample([...p, p[0]], n + 1).slice(0, n);

/** Where a shape or a line of the diagram is, from the diagram's top left corner. */
export interface Target {
  /** The outline or the line, evenly; empty when there is only a picture. */
  way: Point[];
  picture?: Box4;
  label: Twin["label"];
}
export interface Targets {
  w: number;
  h: number;
  /** By shape or line id. */
  at: Record<string, Target>;
}

/** Measures a diagram Mermaid drew. It is laid out already, whether it shows or not. */
export function targets(m: InkReading, svg: SVGSVGElement, labels: (id: string) => string): Targets {
  const vb = svg.viewBox.baseVal, root = svg.getScreenCTM()!.inverse();
  const place = (el: SVGGraphicsElement) => {
    const k = root.multiply(el.getScreenCTM()!);
    return (x: number, y: number): Point => [k.a * x + k.c * y + k.e - vb.x, k.b * x + k.d * y + k.f - vb.y];
  };
  const boxOf = (el: SVGGraphicsElement): Box4 => {
    const b = el.getBBox(), at = place(el), p = at(b.x, b.y), q = at(b.x + b.width, b.y + b.height);
    return { cx: (p[0] + q[0]) / 2, cy: (p[1] + q[1]) / 2, w: q[0] - p[0], h: q[1] - p[1] };
  };
  const sampled = (el: SVGGeometryElement, n: number, closed: boolean): Point[] => {
    const at = place(el), l = el.getTotalLength();
    return Array.from({ length: n }, (_, i) => {
      const q = el.getPointAtLength((l * i) / (closed ? n : n - 1));
      return at(q.x, q.y);
    });
  };
  const geometry = (g: Element): SVGGeometryElement | null => {
    let best: SVGGeometryElement | null = null, most = 0;
    for (const el of g.querySelectorAll<SVGGeometryElement>("rect, polygon, circle, ellipse, path")) {
      if (el.closest("foreignObject, .label, .cluster-label, svg svg")) continue;
      const b = el.getBBox(), area = (b.width + 1) * (b.height + 1);
      if (area > most * 1.02) [best, most] = [el, area];
    }
    return best;
  };
  const text = (g: Element | null | undefined, words: string): Twin["label"] => {
    const box = g?.querySelector<SVGGraphicsElement>("foreignObject") ?? null;
    if (!box || !words) return null;
    const b = boxOf(box), size = parseFloat(getComputedStyle(box.querySelector("p, span, div") ?? box).fontSize) || 15, range = document.createRange(), lines: string[] = [];
    // The words as the browser broke them into lines.
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let top = NaN;
    for (let n = walk.nextNode(); n; n = walk.nextNode())
      for (const w of (n.textContent ?? "").matchAll(/\S+/g)) {
        range.setStart(n, w.index);
        range.setEnd(n, w.index + w[0].length);
        const r = range.getBoundingClientRect();
        if (!(Math.abs(r.top - top) < r.height / 2)) lines.push(w[0]);
        else lines[lines.length - 1] += " " + w[0];
        top = r.top;
      }
    return { text: lines, at: [b.cx, b.cy], size };
  };
  const found = new Map<string, Element>(), at: Record<string, Target> = {};
  for (const g of svg.querySelectorAll("g.node, g.rough-node, g.icon-shape, g.image-shape, g.cluster, g.statediagram-cluster")) {
    const id = idOf(g);
    if (id && !found.has(id)) found.set(id, g);
  }
  for (const n of [...m.groups, ...m.nodes]) {
    const g = found.get(n.id);
    if (!g) continue;
    const el = geometry(g), pic = g.querySelector<SVGGraphicsElement>("svg, image");
    at[n.id] = { way: el ? sampled(el, POINTS, true) : [], ...(pic ? { picture: boxOf(pic.querySelector<SVGGraphicsElement>("g") ?? pic) } : {}), label: text(g, labels(n.id)) };
  }
  const taken = new Map<string, number>(), paths = [...svg.querySelectorAll<SVGPathElement>("path.flowchart-link, path.transition")];
  m.edges.forEach((e, k) => {
    const key = `L_${e.from}_${e.to}_`, nth = taken.get(key) ?? 0;
    taken.set(key, nth + 1);
    const like = paths.filter((p) => (p.getAttribute("data-id") ?? p.id).includes(key)), el = like[nth] ?? (m.diagram === "state" && paths.length === m.edges.length ? paths[k] : undefined);
    if (!el) return;
    const words = labels(e.id), g = words ? [...svg.querySelectorAll("g.edgeLabel")].find((x) => x.querySelector(`[data-id="${el.getAttribute("data-id") ?? el.id}"]`)) : null;
    at[e.id] = { way: sampled(el, LINE, false), label: text(g, words) };
  });
  return { w: vb.width, h: vb.height, at };
}

/** Pairs a drawing with a diagram's places, the diagram's middle on the drawing's. */
export function join(m: InkReading, strokes: readonly DrawnStroke[], t: Targets): Scene {
  const all = bbox(strokes.length ? strokes.flatMap((s) => s.pts) : [[0, 0]]), ox = all.cx - t.w / 2, oy = all.cy - t.h / 2;
  const put = ([x, y]: Point): Point => [x + ox, y + oy], moved = (b: Box4): Box4 => ({ ...b, cx: b.cx + ox, cy: b.cy + oy });
  const byId = new Map(strokes.map((s) => [s.id, s])), of = (ids: readonly number[]) => ids.flatMap((id) => byId.get(id) ?? []), own = (idx: readonly number[]) => idx.flatMap((i) => strokes[i] ?? []);
  const down = m.direction === "TD" || m.direction === "BT", back = m.direction === "BT" || m.direction === "RL";
  const rank = (p: Point) => {
    const k = down ? (p[1] - all.y0) / (all.h || 1) : (p[0] - all.x0) / (all.w || 1);
    return Math.max(0, Math.min(1, back ? 1 - k : k));
  };
  const twins: Twin[] = [], used = new Set<number>();
  const inkOf = (mark: { ids: number[] } | undefined, to: Box4 | null, stays: boolean): Twin["ink"] => {
    const s = mark ? of(mark.ids) : [];
    if (!s.length || !to) return [];
    for (const q of s) used.add(q.id);
    const b = bbox(s.flatMap((q) => q.pts));
    return [{ strokes: s, box: { cx: b.cx, cy: b.cy, w: b.w, h: b.h }, to, stays }];
  };
  const wordsAt = (l: Twin["label"]): Box4 | null => l && { cx: l.at[0], cy: l.at[1], w: 0, h: l.size * 0.72 * l.text.length };
  for (const [list, kind] of [[m.groups, "group"], [m.nodes, "node"]] as const)
    for (const n of list) {
      const to = t.at[n.id], bare = m.bare.includes(n.id), mine = bare ? [] : own(n.strokes), from = ringOf(n.poly, POINTS), label = to?.label ? { ...to.label, at: put(to.label.at) } : null, thing = m.things[n.id];
      for (const s of mine) used.add(s.id);
      const middle = to?.way.length ? bbox(to.way.map(put)) : null, there = to?.picture ? moved(to.picture) : middle && { cx: middle.cx, cy: middle.cy, w: middle.w * 0.7, h: middle.h * 0.7 };
      const ghost = bare && (!!thing || !to?.way.length), ring = to?.way.length && !ghost ? to.way.map(put) : there ? ringOf(boxPoints(there), POINTS) : from;
      twins.push({ id: n.id, kind, color: n.color, from, to: turned(from, ring), rank: rank([n.bb.cx, n.bb.cy]), own: mine, ink: [...inkOf(m.written[n.id], wordsAt(label), false), ...inkOf(thing, there, !!to?.picture)], label, heads: 0, bare, ghost, dash: false, thick: false });
    }
  for (const e of m.edges) {
    const to = t.at[e.id], mine = own(e.strokes), from = resample(e.pts, LINE), label = to?.label ? { ...to.label, at: put(to.label.at) } : null;
    for (const s of mine) used.add(s.id);
    twins.push({ id: e.id, kind: "edge", color: e.color, from, to: to ? to.way.map(put) : from, rank: rank(from[0]), own: mine, ink: inkOf(m.written[e.id], wordsAt(label), false), label, heads: e.both ? 2 : 1, ends: [e.from, e.to], bare: false, ghost: false, dash: e.style === "dotted", thick: e.style === "thick" });
  }
  return { twins, rest: strokes.filter((s) => !used.has(s.id)), x: ox, y: oy, w: t.w, h: t.h };
}
const boxPoints = (b: Box4): Point[] => [[b.cx - b.w / 2, b.cy - b.h / 2], [b.cx + b.w / 2, b.cy - b.h / 2], [b.cx + b.w / 2, b.cy + b.h / 2], [b.cx - b.w / 2, b.cy + b.h / 2]];
/** The shape's id in the code that a part of Mermaid's diagram belongs to. */
export function idOf(g: Element): string | undefined {
  const raw = g.getAttribute("data-id") || g.id || "";
  return (/(?:flowchart|state)-([A-Za-z0-9_]+)-\d+$/.exec(raw) ?? /([A-Za-z0-9_]+)$/.exec(raw))?.[1];
}

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)), span = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));
/** How far each point has come: later down the drawing, and later along its own stroke. */
const LAG = 0.42, TAIL = 0.16;
const along = (t: number, rank: number, s: number) => ease(t * (1 + LAG + TAIL) - rank * LAG - s * TAIL);
export const DIAGRAM_FROM = 0.88;

/** Where a shape's outline or a line is, part of the way over. */
export function between(w: Twin, t: number): Point[] {
  const n = w.from.length, open = w.kind === "edge";
  return w.from.map((p, i): Point => {
    // A closed outline's points leave from both ends at once, so it never tears.
    const s = open ? i / (n - 1) : Math.abs((2 * i) / n - 1), k = along(t, w.rank, s), q = w.to[i];
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  });
}

export interface TideOptions {
  /** How much of the color of what is understood shows, from 0 to 1. */
  wash?: () => number;
  /** What is behind the drawing, when it is not the sheet. */
  paper?: () => string;
  /** Nothing takes over at the end, so the picture stays. */
  stay?: boolean;
}
/** Paints the scene `at()` of the way from the ink (0) to the diagram (1), where the diagram itself takes over. */
export function tideAct(scene: Scene, at: () => number, lay: (c: CanvasRenderingContext2D, p: readonly Point[], color: string) => void, options: TideOptions = {}): Act {
  const inks = new Map<string, string>();
  return {
    alone: true,
    paint(c: CanvasRenderingContext2D, L: Look, _view: View) {
      const T = at(), out = options.stay ? 1 : 1 - span(T, DIAGRAM_FROM, 1), wash = options.wash?.() ?? 1, first = 1 - span(T, 0.02, 0.16);
      if (out <= 0) return;
      const inkOf = (k: string) => inks.get(k) ?? (inks.set(k, L.draw[k] || L.draw.ink), inks.get(k)!);
      inks.clear();
      c.lineCap = c.lineJoin = "round";
      if (first > 0) {
        c.globalAlpha = first * out;
        for (const s of scene.rest) lay(c, s.pts, inkOf(s.color));
      }
      const path = (p: readonly Point[], closed: boolean) => {
        c.beginPath();
        c.moveTo((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2);
        const n = p.length;
        if (closed) for (let i = 1; i <= n; i++) { const a = p[i % n], b = p[(i + 1) % n]; c.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
        else {
          c.moveTo(p[0][0], p[0][1]);
          for (let i = 1; i < n - 1; i++) c.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
          c.lineTo(p[n - 1][0], p[n - 1][1]);
        }
        if (closed) c.closePath();
      };
      const width = 3.1 - 1.5 * ease(T);
      for (const w of scene.twins) {
        const p = between(w, T), color = inkOf(w.color), k = along(T, w.rank, 0.5), show = w.kind === "edge" ? 1 - first : (1 - first) * (w.bare ? k : 1);
        if (w.kind !== "edge") {
          if (w.ghost) continue;
          c.globalAlpha = wash * out * (w.kind === "group" ? 0.3 : 1) * (w.color === "ink" ? 1 : 0.16) * (w.bare ? k : 1);
          c.fillStyle = w.color === "ink" ? L.wash : color;
          path(p, true);
          c.fill();
        } else if (first > 0) {
          c.globalAlpha = wash * 0.8 * first * out * (w.color === "ink" ? 1 : 0.2);
          c.strokeStyle = w.color === "ink" ? L.wash : color;
          c.lineWidth = 12;
          path(p, false);
          c.stroke();
        }
        if (first > 0) {
          c.globalAlpha = first * out;
          for (const s of w.own) lay(c, s.pts, color);
        }
        if (show > 0) {
          c.globalAlpha = show * out;
          c.strokeStyle = c.fillStyle = color;
          c.lineWidth = w.thick ? width * 1.7 : width;
          if (w.dash && T > 0.5) c.setLineDash([3, 5]);
          path(p, w.kind !== "edge");
          c.stroke();
          c.setLineDash([]);
          if (w.heads) for (const [tip, tail] of w.heads === 2 ? [[p[p.length - 1], p[p.length - 4]], [p[0], p[3]]] : [[p[p.length - 1], p[p.length - 4]]]) {
            const a = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]), r = 5 + 5 * (1 - first);
            c.beginPath();
            c.moveTo(tip[0], tip[1]);
            c.lineTo(tip[0] - r * Math.cos(a - 0.5), tip[1] - r * Math.sin(a - 0.5));
            c.lineTo(tip[0] - r * Math.cos(a + 0.5), tip[1] - r * Math.sin(a + 0.5));
            c.closePath();
            c.fill();
          }
        }
      }
      // Names go last, over the lines: the writing flies to its place and gives way to the lettering there.
      for (const w of scene.twins) {
        const k = along(T, w.rank, 0.6), gone = span(k, 0.55, 0.95);
        for (const i of w.ink) {
          const z = i.stays ? Math.min(i.to.w / (i.box.w || 1), i.to.h / (i.box.h || 1)) : Math.min(1.25, i.to.h / Math.max(6, i.box.h)), s = 1 + (z - 1) * k;
          c.save();
          c.globalAlpha = out * (i.stays ? 1 : 1 - gone);
          c.translate(i.box.cx + (i.to.cx - i.box.cx) * k, i.box.cy + (i.to.cy - i.box.cy) * k);
          c.scale(s, s);
          c.translate(-i.box.cx, -i.box.cy);
          if (c.globalAlpha > 0.01) for (const q of i.strokes) lay(c, q.pts, inkOf(q.color));
          c.restore();
        }
        if (w.label) {
          const seen = w.ink.some((i) => !i.stays) ? gone : span(k, 0.35, 0.8);
          if (seen > 0) {
            c.globalAlpha = seen * out;
            c.font = `560 ${w.label.size}px ${L.hand}`;
            c.textAlign = "center";
            c.textBaseline = "middle";
            const mid = w.kind === "edge" ? w.label.at : [w.label.at[0] + (1 - k) * (bbox(w.from).cx - bbox(w.to).cx), w.label.at[1] + (1 - k) * (bbox(w.from).cy - bbox(w.to).cy)];
            // A line's name sits in a gap in the line.
            if (w.kind === "edge") {
              const wide = Math.max(...w.label.text.map((line) => c.measureText(line).width)) + 8, tall = w.label.text.length * w.label.size * 1.5;
              c.fillStyle = options.paper?.() ?? L.paper;
              c.fillRect(mid[0] - wide / 2, mid[1] - tall / 2, wide, tall);
            }
            c.fillStyle = L.ink;
            w.label.text.forEach((line, j, all) => c.fillText(line, mid[0], mid[1] + (j - (all.length - 1) / 2) * w.label!.size * 1.5 + 0.5));
          }
        }
      }
    },
  };
}
