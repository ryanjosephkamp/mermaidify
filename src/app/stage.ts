/**
 * The sheet's two sides: the ink, and the diagram Mermaid draws from it, in the same place. The stage keeps the diagram
 * under the drawing's own view, so panning and zooming move it as they move the ink, and turns one into the other.
 */
import { bbox } from "../reader/geometry.ts";
import type { Act, Pad, View } from "./pad.ts";
import { DIAGRAM_FROM, tideAct, type Scene } from "./tide.ts";

export type Side = "ink" | "diagram";
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export function createStage(pad: Pad, host: HTMLElement, slider: HTMLInputElement, on: { side(s: Side): void }) {
  let scene: Scene | null = null, act: Act | null = null, at = 0, side: Side = "ink", raf = 0, inkView: View | null = null;
  const place = () => {
    if (!scene) return;
    const v = pad.view;
    host.style.transform = `translate(${v.x + scene.x * v.scale}px, ${v.y + scene.y * v.scale}px) scale(${v.scale})`;
  };
  /** Sets how far the ink has turned into the diagram, from 0 to 1. */
  const set = (t: number) => {
    at = t;
    const seen = Math.max(0, Math.min(1, (t - DIAGRAM_FROM + 0.04) / 0.1));
    host.classList.toggle("is-shown", seen > 0);
    host.style.opacity = seen < 1 ? String(seen) : "";
    slider.value = String(t);
    slider.style.setProperty("--tide", String(t));
    pad.tick();
  };
  const stage = () => {
    if (act) pad.play(act, false);
    act = scene && side === "diagram" ? tideAct(scene, () => at, pad.lay) : null;
    if (act) pad.play(act);
  };
  const home = (): View => {
    // Both the ink and the diagram fit, so nothing leaves the screen on the way.
    const s = scene!, b: [number, number, number, number] = [s.x, s.y, s.x + s.w, s.y + s.h];
    const ink = [...s.twins.flatMap((w) => w.own), ...s.rest].flatMap((q) => q.pts);
    if (ink.length) {
      const k = bbox(ink), room = pad.viewOf(b, 1.4).scale;
      // Ink much larger than its diagram does not shrink it to nothing.
      if (Math.min((s.w * room) / (k.w || 1), (s.h * room) / (k.h || 1)) > 0.35) {
        const u: [number, number, number, number] = [Math.min(b[0], k.x0), Math.min(b[1], k.y0), Math.max(b[2], k.x1), Math.max(b[3], k.y1)];
        const both = pad.viewOf(u, 1.4);
        if (both.scale > room * 0.62) return both;
      }
    }
    return pad.viewOf(b, 1.4);
  };
  function fly(to: number, view: View, ms: number, done?: () => void) {
    cancelAnimationFrame(raf);
    const from = at, v = pad.view, c = (w: View) => [(pad.frame.w / 2 - w.x) / w.scale, (pad.frame.h / 2 - w.y) / w.scale];
    const [ax, ay] = c(v), [bx, by] = c(view);
    if (calm.matches || ms <= 0) {
      pad.setView(view);
      set(to);
      return done?.();
    }
    let t0 = 0;
    const step = (now: number) => {
      t0 ||= now;
      const t = Math.min(1, (now - t0) / ms), e = smooth(t), scale = v.scale * (view.scale / v.scale) ** e, x = ax + (bx - ax) * e, y = ay + (by - ay) * e;
      set(from + (to - from) * t);
      pad.setView(t < 1 ? { scale, x: pad.frame.w / 2 - x * scale, y: pad.frame.h / 2 - y * scale } : view);
      if (t < 1) raf = requestAnimationFrame(step);
      else done?.();
    };
    raf = requestAnimationFrame(step);
  }
  slider.addEventListener("input", () => {
    cancelAnimationFrame(raf);
    set(+slider.value);
  });
  return {
    get side() {
      return side;
    },
    get scene() {
      return scene;
    },
    /** How far the ink has turned into the diagram. */
    get at() {
      return at;
    },
    place,
    /** The diagram changed: its new pairing with the drawing. */
    setScene(s: Scene | null) {
      scene = s;
      if (!s && side === "diagram") return;
      stage();
      place();
      if (s && side === "diagram") {
        const v = pad.view, x0 = v.x + s.x * v.scale, y0 = v.y + s.y * v.scale;
        if (x0 < 0 || y0 < 0 || x0 + s.w * v.scale > pad.frame.w || y0 + s.h * v.scale > pad.frame.h) pad.setView(home());
        pad.tick();
      }
    },
    show(to: Side, ms = 900 + Math.min(900, 60 * (scene?.twins.length ?? 0))) {
      if (to === "diagram") {
        if (!scene) return;
        if (side === "ink") inkView = { ...pad.view };
        side = to;
        stage();
        on.side(side);
        fly(1, home(), ms);
      } else if (side === "diagram") {
        side = "ink";
        on.side(side);
        fly(0, inkView ?? pad.view, ms * 0.6, () => {
          stage();
          pad.repaint();
        });
      }
    },
    /** Fits the diagram to the screen. */
    fit: () => scene && fly(at, home(), 300),
  };
}
export type Stage = ReturnType<typeof createStage>;
