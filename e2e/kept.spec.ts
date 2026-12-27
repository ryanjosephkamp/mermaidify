/** What a person drew is theirs: it comes back as it was read, and another drawing on the sheet never costs them their own. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { openScene, type Packed } from "../src/app/scenes.ts";
import { act, arrowDown, box, code, field, fresh, ink, mermaidify, readOnDemand, stroke, undo, type Pt } from "./helpers.ts";

test.beforeEach(async ({ page }) => fresh(page));

const first = JSON.parse(readFileSync(resolve(import.meta.dirname, "../public/people/first.v1.json"), "utf8")) as Packed;
/** The word "Ready?" as it was written in the first drawing, with its corner at a point. */
function ready(x: number, y: number): Pt[][] {
  const { strokes, reading } = openScene(first), m = Object.values(reading.written).find((k) => /ready/i.test(k.text))!, own = strokes.filter((s) => m.ids.includes(s.id)).map((s) => s.pts), x0 = Math.min(...own.flat().map((p) => p[0])), y0 = Math.min(...own.flat().map((p) => p[1]));
  return own.map((q) => q.map(([a, b]): Pt => [a - x0 + x, b - y0 + y]));
}
const write = async (page: Page, strokes: Pt[][]) => {
  for (const q of strokes) await stroke(page, q, "pen", { dot: true });
};
/** Long enough for the drawing to be kept in this browser. */
const settle = (page: Page) => page.waitForTimeout(900);

/** Two boxes of the person's own, joined, the second named by typing. */
async function mine(page: Page) {
  await stroke(page, box(60, 60, 160, 60), "pen");
  await stroke(page, box(60, 220, 160, 60), "pen");
  await stroke(page, arrowDown(140, 124, 214), "pen");
  await expect(code(page)).toHaveValue(/A --> B/);
  await (await field(page, "#name-B")).fill("Mine");
  await expect(code(page)).toHaveValue(/Mine/);
  await settle(page);
}
async function openFromPeople(page: Page, nth: number) {
  await page.goto("./people/");
  const one = page.locator(".chart a").nth(nth);
  await one.scrollIntoViewIfNeeded();
  await one.click();
  await expect(code(page)).toHaveValue(/-->/);
  await expect(code(page)).not.toHaveValue(/Mine/);
}

test("a drawing opened from the people's page, and another after it, leaves the person's own where it was", async ({ page }) => {
  await mine(page);
  await openFromPeople(page, 0);
  await expect(page.locator("#read")).toContainText("Your own drawing is safe");
  await settle(page);
  await openFromPeople(page, 1);
  await settle(page);
  await undo(page);
  await expect(code(page)).toHaveValue(/Mine/);
  await settle(page);
  await page.reload();
  await expect(code(page)).toHaveValue(/Mine/);
});

test("once the opened drawing is changed it is kept, and More brings the person's own back, and the other after it", async ({ page }) => {
  await mine(page);
  await openFromPeople(page, 0);
  await ink(page);
  await stroke(page, box(8, 8, 40, 40), "pen");
  await settle(page);
  await page.reload();
  await expect(code(page)).toHaveValue(/-->/);
  await expect(code(page)).not.toHaveValue(/Mine/);
  const theirs = await code(page).inputValue();
  await act(page, "before");
  await expect(code(page)).toHaveValue(/Mine/);
  await settle(page);
  await page.reload();
  await expect(code(page)).toHaveValue(/Mine/);
  await act(page, "before");
  await expect(code(page)).toHaveValue(theirs);
});

test("code typed with no drawing is put away too, not lost", async ({ page }) => {
  await (await field(page, "#code")).fill("flowchart LR\n  Mine --> Yours");
  await settle(page);
  await openFromPeople(page, 0);
  await act(page, "before");
  await expect(code(page)).toHaveValue(/Mine --> Yours/);
});

test("with Read as I draw off, a word is read when Mermaidify is pressed, even after a tap or a reload", async ({ page }) => {
  await readOnDemand(page);
  await stroke(page, box(60, 140, 180, 90), "pen");
  await write(page, ready(100, 165));
  // A tap reads the shapes at once, without the writing, to name one.
  await stroke(page, [[72, 150], [72, 150]], "pen");
  await expect(page.locator("#name-edit")).toBeVisible();
  await page.keyboard.press("Escape");
  await mermaidify(page);
  await expect(code(page)).toHaveValue(/A\["Ready\??"\]/i, { timeout: 20_000 });
  await ink(page);
  await undo(page);
  await write(page, ready(100, 165).slice(-1));
  await settle(page);
  await page.reload();
  await mermaidify(page);
  await expect(code(page)).toHaveValue(/A\["Ready\??"\]/i, { timeout: 20_000 });
});

test("a name box open while the writing is read keeps its place, and closing it untouched names nothing", async ({ page }) => {
  await stroke(page, box(60, 140, 180, 90), "pen");
  await write(page, ready(100, 165));
  await stroke(page, [[72, 150], [72, 150]], "pen");
  await expect(page.locator("#name-edit")).toBeVisible();
  await page.waitForTimeout(1500);
  await page.locator("#name-edit input").press("Enter");
  await expect(page.locator("#name-edit")).toBeHidden();
  await expect(code(page)).toHaveValue(/A\["Ready\??"\]/i, { timeout: 20_000 });
});

test("code put right again takes back what was said of it", async ({ page }) => {
  await mine(page);
  await mermaidify(page);
  const at = await field(page, "#code"), good = await at.inputValue();
  await at.fill(good + "\n  A --> [");
  await expect(page.locator("#mm-error")).toBeVisible({ timeout: 15_000 });
  await at.fill(good);
  await expect(page.locator("#mm-error")).toBeHidden({ timeout: 15_000 });
});
