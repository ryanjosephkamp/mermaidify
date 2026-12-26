/** A canvas that plays a kept drawing: its ink drawing itself, being understood, and turning into the diagram, or any moment of that. */
import { bbox } from "../reader/geometry.ts";
import { createInk } from "../app/look.ts";
import type { Look, View } from "../app/pad.ts";
import { createReplay, type Replay } from "../app/replay.ts";
import type { Opened } from "../app/scenes.ts";
import { tideAct, type Scene } from "../app/tide.ts";

export function createPlayer(canvas: HTMLCanvasElement, look: () => Look, most = 1.15, paper = () => look().paper) {
  const c = canvas.getContext("2d")!, dpr = () => Math.min(window.devicePixelRatio || 1, 3);
  let view: View = { scale: 1, x: 0, y: 0 }, opened: Opened | null = null, replay: Replay | null = null, W = 0, H = 0, last: () => void = () => {};
  const ink = createInk(() => view.scale);
  let turn = 0, tide: ReturnType<typeof tideAct> | null = null;
  const size = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width === W && r.height === H && canvas.width === Math.round(W * dpr())) return;
    W = r.width;
    H = r.height;
    canvas.width = Math.max(1, Math.round(W * dpr()));
    canvas.height = Math.max(1, Math.round(H * dpr()));
  };
  const frame = (s: Scene, o: Opened) => {
    const k = bbox(o.strokes.flatMap((q) => q.pts)), x0 = Math.min(s.x, k.x0) - 10, y0 = Math.min(s.y, k.y0) - 10, w = Math.max(s.x + s.w, k.x1) + 10 - x0, h = Math.max(s.y + s.h, k.y1) + 10 - y0, scale = Math.min(most, W / w, H / h);
    view = { scale, x: (W - w * scale) / 2 - x0 * scale, y: (H - h * scale) / 2 - y0 * scale };
  };
  const paint = (f: (l: Look) => void) => {
    size();
    if (!opened || !W) return;
    frame(opened.scene, opened);
    const k = dpr();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.setTransform(k * view.scale, 0, 0, k * view.scale, k * view.x, k * view.y);
    c.save();
    f(look());
    c.restore();
  };
  return {
    canvas,
    get length() {
      return replay?.length ?? 0;
    },
    get stands() {
      return replay?.stands ?? 0;
    },
    open(o: Opened, pace = 5200) {
      opened = o;
      replay = createReplay(o.strokes, o.scene, ink.lay, pace, paper);
      tide = tideAct(o.scene, () => turn, ink.lay, { stay: true, paper });
    },
    /** The drawing `ms` into playing. */
    at(ms: number) {
      last = () => paint((l) => replay!.paint(c, l, view, ms));
      last();
    },
    /** The drawing `t` of the way from the ink to the diagram. */
    between(t: number) {
      last = () => ((turn = t), paint((l) => tide!.paint(c, l, view)));
      last();
    },
    again: () => last(),
  };
}
export type Player = ReturnType<typeof createPlayer>;
