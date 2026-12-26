/**
 * The empty sheet: a drawing draws itself there, is understood, and turns into its diagram, once. A press anywhere puts
 * it away. With reduced motion it is only shown, understood and still.
 */
import { bbox } from "../reader/geometry.ts";
import type { Act, Pad, View } from "./pad.ts";
import { createReplay, type Replay } from "./replay.ts";
import { kept, openScene, type Opened, type Packed } from "./scenes.ts";

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const FADE = 260;

/** `room` is where on the sheet it may play, in screen pixels. */
export function createWelcome(pad: Pad, room: () => { x: number; y: number; w: number; h: number }, on: { stands(d: Opened): void; over(): void }) {
  let opened: Opened | null = null, replay: Replay | null = null, act: Act | null = null, raf = 0, since = 0, leaving = 0, wanted = false, stood = false;
  const viewNow = (): View => {
    const s = opened!.scene, k = bbox(opened!.strokes.flatMap((q) => q.pts)), r = room();
    const x0 = Math.min(s.x, k.x0), y0 = Math.min(s.y, k.y0), w = Math.max(s.x + s.w, k.x1) - x0, h = Math.max(s.y + s.h, k.y1) - y0, scale = Math.min(1.12, r.w / w, r.h / h);
    return { scale, x: r.x + (r.w - w * scale) / 2 - x0 * scale, y: r.y + (r.h - h * scale) / 2 - y0 * scale };
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    if (act) pad.play(act, false);
    act = null;
    leaving = 0;
  };
  const step = (now: number) => {
    since ||= now;
    if (leaving && now - leaving > FADE) return stop();
    pad.tick();
    if (!leaving && !stood && now - since > replay!.stands) (stood = true), on.stands(opened!);
    if (!leaving && now - since > replay!.length) return on.over();
    raf = requestAnimationFrame(step);
  };
  return {
    get playing() {
      return !!act && !leaving;
    },
    async play() {
      wanted = true;
      try {
        opened ??= openScene(await kept<Packed>("first"));
      } catch {
        return;
      }
      if (!wanted) return;
      stop();
      replay = createReplay(opened.strokes, opened.scene, pad.lay, 5600);
      since = 0;
      stood = calm.matches;
      act = {
        paint(c, look, view) {
          const v = viewNow(), now = performance.now();
          // The sheet's own view is left as it is, for whoever draws next.
          c.scale(1 / view.scale, 1 / view.scale);
          c.translate(v.x - view.x, v.y - view.y);
          c.scale(v.scale, v.scale);
          if (leaving) c.filter = `opacity(${Math.max(0, 1 - (now - leaving) / FADE)})`;
          replay!.paint(c, look, v, calm.matches ? replay!.drawn + 600 : since ? now - since : 0);
        },
      };
      pad.play(act);
      if (calm.matches) return on.stands(opened), on.over();
      raf = requestAnimationFrame(step);
    },
    /** Puts it away, at once or as it fades. */
    stop(now = false) {
      wanted = false;
      if (!act) return;
      cancelAnimationFrame(raf);
      if (now || calm.matches) return stop();
      leaving ||= performance.now();
      raf = requestAnimationFrame(step);
    },
  };
}
