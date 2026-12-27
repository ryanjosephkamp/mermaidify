import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, test } from "node:test";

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
