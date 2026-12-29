/** The page's colors and type as a canvas uses them, and the ink it draws with. */
import type { Point } from "../reader/geometry.ts";
import { inked, NIB } from "./brush.ts";
import type { Look } from "./pad.ts";

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const lookNow = (): Look => ({
  ink: css("--ink"),
  ink2: css("--ink-2"),
  ink3: css("--ink-3"),
  paper: css("--bg"),
  card: css("--surface"),
  wash: css("--wash"),
  dots: css("--dots"),
  accent: css("--accent"),
  warning: css("--warning"),
  error: css("--error"),
  hand: css("--hand"),
  mono: css("--mono"),
  draw: Object.fromEntries(["ink", "green", "blue", "red", "amber"].map((k) => [k, css("--draw-" + k)])),
});

/** Ink for one canvas: each stroke is laid out once, for as long as it stays the same. `scale` is how far in it is drawn. */
export function createInk(scale: () => number) {
  const laid = new WeakMap<readonly Point[], Path2D>();
  const nib = (p: readonly Point[]): Path2D => {
    let path = laid.get(p);
    if (!path) laid.set(p, (path = inked(p)));
    return path;
  };
  /** Zoomed out, ink keeps a width that can be seen: this much is added around it. */
  const swell = () => Math.max(0, Math.max(NIB / Math.sqrt(scale()), 1.5 / scale()) - NIB);
  const lay = (c: CanvasRenderingContext2D, p: readonly Point[], color: string, more = swell()) => {
    const path = nib(p);
    c.fillStyle = color;
    c.fill(path);
    if (more > 0.05) {
      c.strokeStyle = color;
      c.lineWidth = more;
      c.stroke(path);
    }
  };
  return { nib, swell, lay };
}
