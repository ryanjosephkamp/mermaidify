/**
 * A drawing that draws itself: its strokes run in the order they were made, what is understood takes on color, and the
 * ink turns into the diagram. The empty sheet plays one until it is touched, and the people's page plays them all.
 */
import { pathLength, type Point } from "../reader/geometry.ts";
import type { DrawnStroke, Look, View } from "./pad.ts";
import { tideAct, type Scene } from "./tide.ts";

type Lay = (c: CanvasRenderingContext2D, p: readonly Point[], color: string) => void;
const READ = 700, TURN = 1700, HOLD = 2600;
const smooth = (t: number) => t * t * (3 - 2 * t);

export interface Replay {
  /** When the last stroke is down, when the diagram stands, and when it is over, in milliseconds. */
  drawn: number;
  stands: number;
  length: number;
  paint(c: CanvasRenderingContext2D, look: Look, view: View, ms: number): void;
}

/** How long a set of strokes takes to draw, each stroke at a hand's pace, and all of it in at most `most` milliseconds. */
export function paceOf(strokes: readonly { pts: readonly Point[] }[], most: number): { from: number; to: number }[] {
  let t = 0;
  const raw = strokes.map((s) => {
    const from = t + 70, to = from + 60 + pathLength(s.pts) * 1.5;
    t = to;
    return { from, to };
  });
  const k = Math.min(1, most / (t || 1));
  return raw.map((r) => ({ from: r.from * k, to: r.to * k }));
}
/** The first part of a stroke, by share of its length. */
export function part(pts: readonly Point[], share: number): Point[] {
  if (share >= 1) return pts as Point[];
  let left = pathLength(pts) * share;
  const out: Point[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l >= left) {
      const k = l ? left / l : 0;
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      return out;
    }
    left -= l;
    out.push(b);
  }
  return out;
}

export function createReplay(strokes: readonly DrawnStroke[], scene: Scene, lay: Lay, most = 5200, paper?: () => string): Replay {
  const pace = paceOf(strokes, most), drawn = pace.length ? pace[pace.length - 1].to : 0, stands = drawn + READ + TURN;
  let t = 0;
  const tide = tideAct(scene, () => Math.max(0, Math.min(1, (t - drawn - READ) / TURN)), lay, { stay: true, paper, wash: () => smooth(Math.max(0, Math.min(1, (t - drawn) / 420))) });
  return {
    drawn,
    stands,
    length: stands + HOLD,
    paint(c, look, view, ms) {
      t = ms;
      if (t >= drawn) return tide.paint(c, look, view);
      c.lineCap = c.lineJoin = "round";
      strokes.forEach((s, i) => {
        const { from, to } = pace[i];
        if (t > from) lay(c, part(s.pts, (t - from) / (to - from)), look.draw[s.color] || look.draw.ink);
      });
    },
  };
}
