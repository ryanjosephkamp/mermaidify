/** What moves: the empty sheet's drawing, the ink turning into its diagram and back, and a run through the diagram. */
import { expect, test, type Page } from "@playwright/test";

import { act, box, code, fresh, mermaidify, stroke } from "./helpers.ts";

test.use({ contextOptions: { reducedMotion: "no-preference" } });
test.beforeEach(async ({ page }) => fresh(page));

/** The drawing's picture, made small, to tell whether it changed. */
const picture = (page: Page) =>
  page.evaluate(() => {
    const c = document.getElementById("pad") as HTMLCanvasElement, s = document.createElement("canvas");
    s.width = s.height = 64;
    s.getContext("2d")!.drawImage(c, 0, 0, 64, 64);
    return s.toDataURL();
  });

test("the empty sheet's drawing plays itself, stops at a press, and plays again when asked", async ({ page }) => {
  const first = await picture(page);
  await expect.poll(() => picture(page)).not.toBe(first);
  await expect(page.locator("#hint-again")).toBeVisible({ timeout: 25_000 });
  const still = await picture(page);
  await page.waitForTimeout(400);
  expect(await picture(page)).toBe(still);
  await page.locator("#hint-again").click();
  await expect.poll(() => picture(page)).not.toBe(still);
  // A stroke puts it away, and only the stroke is drawn.
  await stroke(page, box(60, 340, 160, 60), "pen");
  await expect(page.locator("#hint")).toBeHidden();
  await expect(code(page)).toHaveValue(/^flowchart \w+\n {2}A\["Node 1"\]$/);
});

test("Mermaidify turns the ink into the diagram, the slider holds it anywhere between, and Keep drawing turns it back", async ({ page }) => {
  await page.locator("#hint-example").click();
  await expect(code(page)).toHaveValue(/Bicycle/);
  await page.locator("#go").click();
  const tide = page.locator("#tide"), at = () => tide.evaluate((el) => Number((el as HTMLInputElement).value));
  await expect.poll(at).toBeGreaterThan(0);
  await expect.poll(at, { timeout: 10_000 }).toBe(1);
  await expect(page.locator("#diagram")).toHaveCSS("opacity", "1");
  const whole = await picture(page);
  await tide.fill("0.5");
  await expect(page.locator("#diagram")).not.toHaveClass(/is-shown/);
  await expect.poll(() => picture(page)).not.toBe(whole);
  await tide.press("End");
  await expect(page.locator("#diagram")).toHaveClass(/is-shown/);
  await page.locator("#back").click();
  await expect(page.locator("body")).toHaveAttribute("data-view", "ink");
  await expect.poll(at, { timeout: 10_000 }).toBe(0);
});

test("Run it sends work through the diagram, says where it waits, and a tap adds hands there", async ({ page }) => {
  await page.locator("#hint-example").click();
  await expect(code(page)).toHaveValue(/Bicycle/);
  await mermaidify(page);
  await page.waitForTimeout(1500);
  await page.locator("#run").click();
  await expect(page.locator("#run")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#run-board")).toBeVisible();
  const early = await page.locator("#run-board").innerText();
  await expect.poll(() => page.locator("#run-board").innerText(), { timeout: 15_000 }).not.toBe(early);
  await page.locator("#run").click();
  await expect(page.locator("#run-board")).toBeHidden();
  await page.locator("#run").click();
  await expect(page.locator("#run-board")).toBeVisible();
  // Going back to the ink ends the run.
  await page.locator("#back").click();
  await expect(page.locator("#run-board")).toBeHidden();
});

test("with less motion asked for, the empty sheet's drawing stands still and the diagram is there at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.waitForTimeout(700);
  const still = await picture(page);
  await page.waitForTimeout(700);
  expect(await picture(page)).toBe(still);
  await act(page, "example");
  await expect(code(page)).toHaveValue(/Bicycle/);
  await page.locator("#go").click();
  await expect(page.locator("#tide")).toHaveValue("1", { timeout: 3000 });
});
