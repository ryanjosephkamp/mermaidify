/** The things a drawing draws, standing in its diagram as they were drawn: as named icons on this page, or as pictures in the code. */
import { bbox, type Point } from "../reader/geometry.ts";
import type { InkReading } from "../ink/marks.ts";
import { toMermaid } from "../reader/mermaid.ts";
import { svgLine } from "./brush.ts";
import { hex, type Icon } from "./diagram.ts";

export type Picture = Icon & { form: string };
/** How tall a picture stands, in the diagram's units. */
const TALL = 76;

export function picturesOf(m: InkReading | null, strokes: readonly { id: number; pts: Point[]; color?: string }[], draw: Record<string, string>): Record<string, Picture> {
  const out: Record<string, Picture> = {};
  if (!m || m.diagram === "state") return out;
  const byId = new Map(strokes.map((s) => [s.id, s]));
  for (const n of m.nodes) {
    const form = m.bare.includes(n.id) ? "" : { rect: "square", stadium: "rounded", circle: "circle" }[n.kind as string], ink = (m.things[n.id]?.ids ?? []).flatMap((id) => byId.get(id) ?? []);
    if (form === undefined || !ink.length) continue;
    const b = bbox(ink.flatMap((s) => s.pts)), k = 88 / Math.max(b.w, b.h, 1), w = b.w * k + 12, h = b.h * k + 12;
    const paths = ink.map((s) => `<path stroke="${hex(draw[s.color ?? "ink"] || draw.ink)}" d="${svgLine(s.pts, ([x, y]) => [(x - b.x0) * k + 6, (y - b.y0) * k + 6], 1)}"/>`);
    out[n.id] = { form, width: Math.round(w), height: Math.round(h), body: `<g fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${paths.join("")}</g>` };
  }
  return out;
}

/** A shape's code with its drawing in it: as a picture any Mermaid that allows pictures can show, or by name, for this page. */
export function pictured(id: string, d: Picture, name: string, inCode: boolean): string {
  const label = name.replace(/\\/g, "#92;");
  if (!inCode) return `${id}@{ icon: "ink:${id}", ${d.form ? `form: "${d.form}", ` : ""}label: "${label}", pos: "b", h: ${TALL} }`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.width} ${d.height}" width="${d.width}" height="${d.height}">${d.body}</svg>`, k = TALL / Math.max(d.width, d.height);
  return `${id}@{ img: "data:image/svg+xml;base64,${btoa(svg)}", label: "${label}", pos: "b", w: ${Math.round(d.width * k)}, h: ${Math.round(d.height * k)}, constraint: "on" }`;
}
/** A drawing's code as this page draws it, its pictures by name. */
export const codeWith = (m: InkReading, pictures: Record<string, Picture>, labels: Record<string, string>): string =>
  toMermaid(m, { labels, shape: (id, name) => pictures[id] && pictured(id, pictures[id], name, false) });
