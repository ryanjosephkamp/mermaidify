/** The page of drawings people made: each turns into its diagram there, and opens on the sheet. */
import { expect, test } from "@playwright/test";

import { code } from "./helpers.ts";

test("the drawings, the doodles, and where they come from are there at any width", async ({ page }) => {
  await page.goto("./people/");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator(".site-nav a[aria-current=page]")).toHaveText("Drawn by people");
  expect(await page.locator(".chart").count()).toBeGreaterThan(8);
  await expect(page.locator(".doodle-wall li")).toHaveCount(66);
  await expect(page.locator(".credit-note")).toContainText("Creative Commons Attribution 4.0");
  await expect(page.locator(".site-footer")).toContainText("Made by");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("a flowchart's slider turns its ink into the diagram, and Open puts it on the sheet, read", async ({ page }) => {
  await page.goto("./people/");
  const chart = page.locator(".chart").first(), canvas = chart.locator("canvas"), slider = chart.locator("input[type=range]");
  await chart.scrollIntoViewIfNeeded();
  const picture = () => canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  await slider.fill("0");
  await page.waitForTimeout(300);
  const ink = await picture();
  await slider.fill("1");
  await expect.poll(picture).not.toBe(ink);
  await chart.locator("a").click();
  await expect(page).toHaveURL(/\/(?:#drawing=[\w-]+)?$/);
  await expect(page.locator("#read")).toContainText("Read");
  await expect(code(page)).toHaveValue(/^flowchart/);
  await expect(code(page)).toHaveValue(/-->/);
});

test("a doodle on the wall opens on the sheet, named", async ({ page }) => {
  await page.goto("./people/");
  const one = page.locator(".doodle-wall a").first();
  await one.scrollIntoViewIfNeeded();
  await one.click();
  await expect(page.locator("#read")).toContainText("1 doodle");
  await expect(code(page)).toHaveValue(/A\["/);
});
