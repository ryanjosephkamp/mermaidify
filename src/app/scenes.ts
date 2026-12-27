/** Drawings kept with the site, packed small by scripts/people.ts: their strokes, what each one says, and where Mermaid puts it all. */
import { readInk, type InkReading, type Mark } from "../ink/marks.ts";
import { thingName } from "../ink/emoji.ts";
import type { Point } from "../reader/geometry.ts";
import type { DrawnStroke } from "./pad.ts";
import { join, type Box4, type Scene, type Targets } from "./tide.ts";

export interface Packed {
  strokes: number[][];
  marks: Mark[];
  to: { w: number; h: number; at: Record<string, { way: number[]; picture?: Box4; label: { text: string[]; at: Point; size: number } | null }> };
}
export interface PeopleFile {
  diagrams: (Packed & { key: string })[];
  doodles: { word: string; key: string; strokes: number[][] }[];
}
/** Points from whole steps, each from the one before, in parts of a unit. */
export function unpacked(p: readonly number[], unit = 10): Point[] {
  const out: Point[] = [];
  for (let i = 0, x = 0, y = 0; i < p.length; i += 2) out.push([(x += p[i]) / unit, (y += p[i + 1]) / unit]);
  return out;
}
export const strokesIn = (d: Packed, color = "ink"): DrawnStroke[] => d.strokes.map((q, id) => ({ id, color, pts: unpacked(q), by: "pen" }));
export const nameIn = (m: InkReading, id: string): string => m.written[id]?.text || (m.things[id] ? thingName(m.things[id].text) : "");

export interface Opened {
  strokes: DrawnStroke[];
  reading: InkReading;
  scene: Scene;
}
/** A kept drawing, read again from what is known of its marks, and paired with its diagram. */
export function openScene(d: Packed): Opened {
  const strokes = strokesIn(d), reading = readInk(strokes, d.marks);
  const to: Targets = { w: d.to.w, h: d.to.h, at: Object.fromEntries(Object.entries(d.to.at).map(([id, t]) => [id, { ...t, way: unpacked(t.way) }])) };
  return { strokes, reading, scene: join(reading, strokes, to) };
}

const files = new Map<string, Promise<unknown>>();
/** A file of kept drawings, fetched once. */
export function kept<T>(name: "first" | "drawings", root = new URL("./", document.baseURI)): Promise<T> {
  const at = new URL(`people/${name}.v1.json`, root).href;
  if (!files.has(at))
    files.set(
      at,
      fetch(at)
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json();
        })
        .catch((e) => {
          // One that failed is asked for again the next time.
          files.delete(at);
          throw e;
        }),
    );
  return files.get(at) as Promise<T>;
}
