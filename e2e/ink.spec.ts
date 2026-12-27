/** Handwriting and doodles on the sheet: read as they are drawn, put right in a tap, and shown in the diagram and the code. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { openScene, unpacked, type Packed, type PeopleFile } from "../src/app/scenes.ts";
import { act, box, code, field, fresh, ink, mermaidify, stroke, type Pt } from "./helpers.ts";

test.beforeEach(async ({ page }) => fresh(page));

const packed = <T>(name: string): T => JSON.parse(readFileSync(resolve(import.meta.dirname, `../public/people/${name}.v1.json`), "utf8"));
/** A drawing people made, moved so it starts at a corner and drawn at the size it was. */
function drawing(d: Packed): Pt[][] {
  const strokes = openScene(d).strokes.map((s) => s.pts), xs = strokes.flat().map((p) => p[0]), ys = strokes.flat().map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return strokes.map((q) => q.map(([a, b]): Pt => [a - x + 24, b - y + 80]));
}
async function drawAll(page: Page, strokes: Pt[][]) {
  for (const q of strokes) await stroke(page, q, "pen", { dot: true });
}
/** A doodle from Quick, Draw!, drawn about 90 units across with its corner at a point. */
function doodle(word: string, x: number, y: number): Pt[][] {
  const d = packed<PeopleFile>("drawings").doodles.find((q) => q.word === word)!, strokes = d.strokes.map((q) => unpacked(q, 1)), k = 90 / Math.max(...strokes.flat().flat());
  return strokes.map((q) => q.map(([a, b]): Pt => [x + a * k, y + b * k]));
}

test("a drawing is read as it is drawn, with no button pressed", async ({ page }) => {
  await stroke(page, box(60, 140, 160, 60), "pen");
  await expect(page.locator("#read")).toContainText("1 shape");
  await expect(code(page)).toHaveValue(/A\["Node 1"\]/);
  await stroke(page, box(60, 300, 160, 60), "pen");
  await expect(page.locator("#read")).toContainText("2 shapes");
  // More turns that off, for a drawing read only when Mermaidify is pressed, and the choice is kept.
  await act(page, "live");
  await page.reload();
  await stroke(page, box(60, 420, 160, 60), "pen");
  await page.waitForTimeout(900);
  await expect(code(page)).not.toHaveValue(/Node 3/);
  await mermaidify(page);
  await expect(code(page)).toHaveValue(/Node 3/);
});

test("words written in shapes and beside lines become their names, and a doodle becomes a shape of its own", async ({ page }) => {
  await drawAll(page, drawing(packed<Packed>("first")));
  const names = (await code(page).inputValue()) || "";
  await expect(code(page), names).toHaveValue(/A\["🍕 Pizza"\]/, { timeout: 20_000 });
  await expect(page.locator("#read")).toContainText("5 shapes");
  await expect(page.locator("#read")).toContainText("3 doodles");
  // A hand's capitals and marks are not always told apart, so the words are what is held to.
  await expect(code(page)).toHaveValue(/B\{"Ready\??"\}/i);
  await expect(code(page)).toHaveValue(/\|"Yes"\|/i);
  await mermaidify(page);
  await expect(page.locator("#diagram svg g.icon-shape")).toHaveCount(3);
  await expect(page.locator("#diagram")).toContainText(/Ready/i);
});

test("a doodle named wrong is put right from the names it might be, or by typing", async ({ page }) => {
  await drawAll(page, doodle("bicycle", 60, 160));
  await expect(page.locator("#read")).toContainText("1 doodle", { timeout: 20_000 });
  await expect(code(page)).toHaveValue(/Bicycle/);
  await stroke(page, [[105, 190], [105, 190]], "pen");
  const picks = page.locator("#name-edit [data-pick]");
  await expect(picks.first()).toBeVisible();
  const other = (await picks.first().getAttribute("data-pick"))!;
  await picks.first().click();
  await expect(code(page)).toHaveValue(new RegExp(other));
  await (await field(page, "#name-A")).fill("My bike");
  await expect(code(page)).toHaveValue(/My bike"/);
});

test("Put my doodles in the code writes each as a picture, and the plain code comes back", async ({ page }) => {
  await drawAll(page, doodle("bicycle", 60, 160));
  await expect(code(page)).toHaveValue(/Bicycle/, { timeout: 20_000 });
  const plain = await code(page).inputValue();
  expect(plain).not.toContain("data:image");
  await field(page, "#code");
  await page.locator("#pictures-row").click();
  await expect(code(page)).toHaveValue(/A@\{ img: "data:image\/svg\+xml;base64,[\w+/=]+"/);
  await mermaidify(page);
  // The page draws the doodle's own strokes; the picture in the code is for other places.
  await expect(page.locator('#diagram svg g[stroke-linecap="round"] path')).toHaveCount(doodle("bicycle", 0, 0).length);
  await field(page, "#code");
  await page.locator("#pictures-row").click();
  await expect(code(page)).toHaveValue(plain);
});

test("with Read my writing and doodles off, a doodle is only strokes, and the networks are not asked for", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("mermaidify.hands", "off"));
  // Away from the page as it was, which may still be fetching them.
  await page.goto("about:blank");
  const asked: string[] = [];
  // The offline copy keeps every file; only what the page itself asks for counts.
  page.on("request", (r) => !r.serviceWorker() && r.url().includes("/ink/") && asked.push(r.url()));
  await page.goto("./");
  await drawAll(page, doodle("bicycle", 60, 160));
  await page.waitForTimeout(1200);
  await expect(code(page)).not.toHaveValue(/Bicycle/);
  expect(asked).toEqual([]);
});

test("a named drawing keeps its writing and its doodles through a reload", async ({ page }) => {
  await page.locator("#hint-example").click();
  await expect(code(page)).toHaveValue(/Bicycle/);
  const before = await code(page).inputValue();
  await page.waitForTimeout(800);
  await page.reload();
  await expect(code(page)).toHaveValue(before);
  await ink(page);
  await expect(page.locator("#read")).toContainText("3 doodles");
});

test("a dot right after a stroke is ink, and a tap a moment later names the shape", async ({ page }) => {
  await stroke(page, box(60, 140, 160, 60), "pen");
  await stroke(page, [[120, 160], [121, 172], [120, 184]], "pen");
  await stroke(page, [[120, 150], [120, 150]], "pen", { dot: true });
  await expect(page.locator("#name-edit")).toBeHidden();
  await stroke(page, [[190, 160], [190, 160]], "pen");
  await expect(page.locator("#name-edit")).toBeVisible();
});
