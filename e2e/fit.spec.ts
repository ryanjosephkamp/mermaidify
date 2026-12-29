import { expect, test, type Page } from "@playwright/test";

import { DOC_PAGES } from "../src/site/docs.ts";
import { misfits } from "./fit.ts";
import { act, box, drawBoxToDiamond, field, fresh, mermaidify, more, readOnDemand, stroke, tool } from "./helpers.ts";

/**
 * Every button is on the screen, and its words are inside it (fit.ts says what counts). Each page and each state of the
 * Draw page is opened once and then read at every size below: phones from the narrowest sold to the widest, two held
 * sideways, a tablet, and two laptops, and on the phones again with the words a third larger.
 */
const PHONES = [[320, 568], [360, 740], [375, 667], [390, 664], [412, 860], [430, 932], [667, 375], [844, 390]] as const;
const WIDE = [[768, 1024], [1024, 700], [1280, 720], [1440, 900]] as const;
const LARGER = 1.3;

interface Screen {
  open: (page: Page) => Promise<unknown>;
  /** What a change of size may shut, and how it is opened again. */
  held?: [selector: string, open: (page: Page) => Promise<unknown>];
}
const drawn = async (page: Page) => {
  await fresh(page);
  await drawBoxToDiamond(page);
};
const diagram = async (page: Page) => {
  await drawn(page);
  await mermaidify(page);
};
const press = (selector: string) => (page: Page) => page.locator(selector).click();
const go = (path: string): Screen => ({ open: (page) => page.goto(path) });
const card = async (page: Page, at: string) => {
  await diagram(page);
  await (await field(page, at)).scrollIntoViewIfNeeded();
};
const twice = (which: "erase" | "select") => async (page: Page) => {
  await tool(page, which);
  await page.locator(`button[data-tool="${which}"]`).click();
};
const theme = async (page: Page) => {
  if (!(await page.locator("#site-theme-list").isVisible())) await page.locator(".site-theme-toggle").click();
};

const SCREENS: Record<string, Screen> = {
  "the blank sheet": { open: fresh },
  "a drawing": { open: drawn },
  "a drawing read on demand": { open: (page) => drawn(page).then(() => readOnDemand(page)) },
  "a drawing with a pen, and the chip for fingers": { open: (page) => fresh(page).then(() => stroke(page, box(60, 40, 160, 60), "pen")), held: ["#pen-chip", async () => undefined] },
  "the eraser's kinds": { open: (page) => drawn(page).then(() => twice("erase")(page)), held: ["#tool-menu", press('button[data-tool="erase"]')] },
  "the kinds of Select": { open: (page) => drawn(page).then(() => twice("select")(page)), held: ["#tool-menu", press('button[data-tool="select"]')] },
  "the Add menu": { open: (page) => drawn(page).then(() => press("#add")(page)), held: ["#add-list", press("#add")] },
  "the More menu": { open: (page) => drawn(page).then(() => more(page)), held: ["#more-list", press("#more")] },
  "strokes chosen": { open: (page) => drawn(page).then(() => press("#add")(page)).then(() => page.locator("#add-list button").first().click()), held: ["#sel-bar", async () => undefined] },
  "a name being written": { open: (page) => drawn(page).then(() => stroke(page, [[140, 70], [140, 70]], "pen")).then(() => expect(page.locator("#name-edit")).toBeVisible()), held: ["#name-edit", async () => undefined] },
  "the diagram": { open: diagram },
  "a run of the diagram": { open: (page) => diagram(page).then(() => press("#run")(page)) },
  "the code": { open: (page) => card(page, "#code") },
  "code with a fault": { open: (page) => card(page, "#code").then(() => page.locator("#code").fill("flowchart TD\n  A[")) },
  "the names": { open: (page) => card(page, "#names") },
  "about mermaidify": { open: (page) => fresh(page).then(() => act(page, "about")) },
  "the theme menu": { open: (page) => page.goto("./docs/").then(() => theme(page)), held: ["#site-theme-list", theme] },
  "the site's menu": { open: (page) => page.goto("./docs/").then(() => page.locator(".site-menu-toggle:visible").click({ timeout: 2_000 }).catch(() => undefined)) },
  "the people's drawings": go("./people/"),
  "an embed with nothing in it": go("./embed/"),
  // It is served at any address, so it asks for its files from the site's own root.
  "a page that is not there": {
    open: async (page) => {
      await page.route("**/mermaidify/**", (route) => route.continue({ url: route.request().url().replace("/mermaidify/", "/") }));
      await page.goto("./404.html");
    },
  },
  "the docs": go("./docs/"),
  ...Object.fromEntries(DOC_PAGES.map((p) => [`the docs: ${p.title}`, go(`./docs/${p.slug}/`)])),
};

for (const [name, { open, held }] of Object.entries(SCREENS)) {
  test(`every button fits: ${name}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const phone = info.project.name.startsWith("phone");
    await open(page);
    const said: string[] = [];
    for (const [width, height] of phone ? PHONES : WIDE) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(60);
      if (held && !(await page.locator(held[0]).isVisible())) await held[1](page);
      for (const k of phone ? [1, LARGER] : [1]) said.push(...(await misfits(page, k)).map((line) => `${width} x ${height}${k === 1 ? "" : ", larger words"}: ${line}`));
    }
    expect(said).toEqual([]);
  });
}
