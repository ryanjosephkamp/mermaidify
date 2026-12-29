import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";
import { gunzipSync } from "node:zlib";

import { fromFile, MAX_STROKES, toFile } from "../src/app/drawing.ts";
import type { DrawnStroke } from "../src/app/pad.ts";
import { snapChosen } from "../src/app/tidy.ts";
import { loadNets } from "../scripts/ink/nets.ts";
import { findMarks, type Nets } from "../src/ink/mark.ts";
import { nameOf, readInk } from "../src/ink/marks.ts";
import type { Point } from "../src/reader/geometry.ts";
import { box, diamond, ellipse, reset } from "./draw.ts";

let nets: Nets;
before(async () => void (nets = await loadNets()));
beforeEach(() => reset());

const read = (strokes: Point[][]) => {
  const ink = strokes.map((pts, id) => ({ id, pts })), marks = findMarks(nets, ink);
  return { marks, r: readInk(ink, marks) };
};
/** The drawing the Draw page opens with, as the site keeps it: a start in tenths of a pixel, then steps. */
function opening(): Point[][] {
  const { strokes } = JSON.parse(readFileSync(new URL("../public/people/first.v1.json", import.meta.url), "utf8")) as { strokes: number[][] };
  return strokes.map((q) => {
    const pts: Point[] = [];
    for (let i = 0, x = 0, y = 0; i < q.length; i += 2) pts.push([(x += q[i]) / 10, (y += q[i + 1]) / 10]);
    return pts;
  });
}

describe("a drawing with doodles and names", () => {
  for (const size of [1, 0.8, 0.7]) test(`the page's own drawing reads the same at ${size * 100}% of its size`, () => {
    const { r } = read(opening().map((s) => s.map(([x, y]): Point => [x * size, y * size])));
    const name = (id: string) => nameOf(r, id).toLowerCase();
    assert.deepEqual(r.nodes.map((n) => name(n.id)).sort(), ["bicycle", "house", "pizza", "ready?", "wait"]);
    // An arrow that stops short of a doodle, and a word beside a line that passes near one, both belong to the line.
    assert.deepEqual(r.edges.map((e) => `${name(e.from)} > ${name(e.to)}${name(e.id) && `: ${name(e.id)}`}`).sort(),
      ["bicycle > house", "pizza > ready?", "ready? > bicycle: yes", "ready? > wait: no", "wait > ready?"]);
  });
});

describe("shapes that could pass for a doodle", () => {
  const plain = { "a circle in a box": () => ellipse(120, 118, 30, 30), "a big circle in a box": () => ellipse(120, 118, 60, 60), "a circle in the middle of a box": () => ellipse(170, 118, 30, 30), "a diamond in a box": () => diamond(150, 110, 90, 60) };
  for (const [what, inner] of Object.entries(plain)) test(`${what} is a shape in a group, not a doodle`, () => {
    const { marks, r } = read([box(20, 20, 300, 200).pts, inner().pts]);
    assert.deepEqual(marks.filter((m) => m.kind === "thing"), []);
    assert.equal(r.groups.length, 1);
    assert.equal(r.nodes.length, 1);
  });
});

describe("a drawing kept in the browser or in a file", () => {
  type Named = { strokes: (Point[] | { pts: Point[] })[] };
  const people = JSON.parse(gunzipSync(readFileSync(new URL("./didi/named.json.gz", import.meta.url))).toString()) as Named[];
  const drawn = (d: Named) => d.strokes.map((q, id): DrawnStroke => ({ id, color: "ink", by: "pen", pts: (Array.isArray(q) ? q : q.pts).map(([x, y]): Point => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]) }));
  const says = (r: ReturnType<typeof readInk>) => ({ nodes: r.nodes.map((n) => [n.id, n.kind, nameOf(r, n.id)]), edges: r.edges.map((e) => [e.from, e.to, e.style, nameOf(r, e.id)]) });

  test("reads the same when it comes back", () => {
    for (const d of people.slice(0, 24)) {
      const strokes = drawn(d), marks = findMarks(nets, strokes), back = fromFile(JSON.parse(JSON.stringify(toFile(strokes, {}, "", false, {}, {}, "flowchart", {}, marks))));
      assert.ok(back.ok);
      const again = back.file.marks!.map(({ of, ...m }) => ({ ...m, ids: of }));
      assert.deepEqual(says(readInk(strokes, again)), says(readInk(strokes, marks)));
    }
  });

  test("the page's own copy comes back whatever its size, and a file someone opens is held to a limit", () => {
    const many = Array.from({ length: MAX_STROKES + 1 }, (_, id): DrawnStroke => ({ id, color: "ink", by: "pen", pts: [[id, 0], [id, 9]] })), file = toFile(many, {}, "", false);
    assert.equal(fromFile(file).ok, false);
    assert.equal(fromFile(file, true).ok, true);
  });

  test("Snap cleans the arrows and leaves the writing and the doodles as they were drawn", () => {
    const strokes = opening().map((pts, id): DrawnStroke => ({ id, color: "ink", by: "pen", pts })), marks = findMarks(nets, strokes), r = readInk(strokes, marks);
    const out = snapChosen(strokes, new Set(strokes.map((s) => s.id)), r, () => 9999), own = new Set(marks.flatMap((m) => (m.kind === "writing" || m.kind === "thing" ? m.ids : [])));
    assert.ok(out.arrows >= 4 && own.size > 40);
    for (const id of own) assert.deepEqual(out.strokes.find((s) => s.id === id)?.pts, strokes[id].pts);
  });
});
