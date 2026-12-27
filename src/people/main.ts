/** The people's page: drawings from Didi and Quick, Draw! drawing themselves and turning into diagrams. */
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/chrome.css";
import "../styles/people.css";

import { inked } from "../app/brush.ts";
import { lookNow } from "../app/look.ts";
import type { Look } from "../app/pad.ts";
import { paceOf, part } from "../app/replay.ts";
import { kept, nameIn, openScene, unpacked, type Opened, type PeopleFile } from "../app/scenes.ts";
import { thingName } from "../ink/emoji.ts";
import { bbox, type Point } from "../reader/geometry.ts";
import { initChrome } from "../site/theme.ts";
import { keepOffline } from "../offline/register.ts";
import { createPlayer, type Player } from "./player.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T, calm = matchMedia("(prefers-reduced-motion: reduce)");
let look: Look = lookNow();
const repaint: (() => void)[] = [];
initChrome(() => {
  look = lookNow();
  for (const f of repaint) f();
});
keepOffline("../");

/** What is moving now, by its canvas: each goes on until its step says it is over, and only while it can be seen. */
const moving = new Map<HTMLElement, (now: number) => boolean>(), seen = new Set<Element>();
let raf = 0;
const tick = (now: number) => {
  for (const [el, step] of moving) if (seen.has(el) && !step(now)) moving.delete(el);
  raf = [...moving.keys()].some((el) => seen.has(el)) ? requestAnimationFrame(tick) : 0;
};
const move = (el: HTMLElement, step: (now: number) => boolean) => {
  moving.set(el, step);
  raf ||= requestAnimationFrame(tick);
};
const arrives = new Map<Element, () => void>();
const watch = new IntersectionObserver(
  (list) => {
    for (const e of list) {
      if (e.isIntersecting) {
        seen.add(e.target);
        arrives.get(e.target)?.();
        arrives.delete(e.target);
      } else seen.delete(e.target);
    }
    raf ||= requestAnimationFrame(tick);
  },
  { rootMargin: "60px 0px" },
);
/** Runs a clock that stands still while its canvas is out of sight. */
const clock = (on: (ms: number) => boolean) => {
  let ms = 0, was = 0;
  return (now: number) => {
    ms += was ? Math.min(60, now - was) : 0;
    was = now;
    return on(ms);
  };
};
const says = (o: Opened) => o.reading.nodes.map((n) => nameIn(o.reading, n.id)).filter(Boolean).join(", ");

const file = await kept<PeopleFile>("drawings", new URL("../", document.baseURI)).catch(() => null);
await document.fonts.load('560 16px "Recursive Hand"').catch(() => {});
if (!file) $("main").classList.add("is-empty");
else {
  // The large one plays each drawing in turn.
  const lead = createPlayer($<HTMLCanvasElement>("lead"), () => look, 1.5), pause = $<HTMLButtonElement>("lead-pause");
  let n = 0, paused = false;
  const play = () => {
    const d = file.diagrams[n % file.diagrams.length], o = openScene(d);
    lead.open(o, 4600);
    lead.canvas.setAttribute("aria-label", `A hand-drawn flowchart turning into its diagram: ${says(o)}`);
    $<HTMLAnchorElement>("lead-open").href = `../#drawing=${d.key}`;
    if (calm.matches) return lead.between(0);
    move(lead.canvas, clock((ms) => {
      lead.at(ms);
      if (ms < lead.length) return !paused || ms < lead.stands;
      if (!paused) {
        n++;
        play();
      }
      return !paused;
    }));
  };
  const next = () => {
    n++;
    play();
  };
  $("lead-next").addEventListener("click", next);
  pause.hidden = calm.matches;
  pause.addEventListener("click", () => {
    paused = !paused;
    pause.textContent = paused ? "Play" : "Pause";
    pause.setAttribute("aria-pressed", String(paused));
    if (!paused) next();
  });
  watch.observe(lead.canvas);
  repaint.push(lead.again);
  play();

  // Each flowchart: a slider between its ink and its diagram, and a button that plays it.
  const charts = $("charts");
  file.diagrams.forEach((d, i) => {
    const li = document.createElement("li");
    li.className = "chart";
    li.innerHTML = `<canvas role="img"></canvas><div class="chart-foot"><button class="chart-play" type="button"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.4v11.2l9-5.6z"/></svg></button><input type="range" min="0" max="1" step="0.001" value="0" /><a href="../#drawing=${d.key}">Open</a></div>`;
    charts.append(li);
    const canvas = li.querySelector("canvas")!, slider = li.querySelector("input")!, button = li.querySelector("button")!;
    let player: Player | null = null;
    const make = () => {
      if (player) return player;
      const o = openScene(d), words = says(o);
      player = createPlayer(canvas, () => look, 1.25, () => look.card);
      player.open(o, 3600);
      canvas.setAttribute("aria-label", `A hand-drawn flowchart: ${words}`);
      slider.setAttribute("aria-label", `From ink to diagram: ${words}`);
      button.setAttribute("aria-label", `Play: ${words}`);
      li.querySelector("a")!.setAttribute("aria-label", `Open on the sheet: ${words}`);
      repaint.push(player.again);
      return player;
    };
    const set = (t: number) => {
      slider.value = String(t);
      slider.style.setProperty("--at", String(t));
      make().between(t);
    };
    const run = () => {
      const p = make();
      if (calm.matches) return set(+slider.value > 0.5 ? 0 : 1);
      slider.value = "0";
      slider.style.setProperty("--at", "0");
      const drawn = p.stands - 1700;
      move(canvas, clock((ms) => {
        p.at(ms);
        const t = Math.max(0, Math.min(1, (ms - drawn) / 1700));
        slider.value = String(t);
        slider.style.setProperty("--at", String(t));
        return ms < p.stands + 40;
      }));
    };
    arrives.set(canvas, () => set(i % 3 === 1 ? 1 : 0));
    watch.observe(canvas);
    slider.addEventListener("input", () => {
      moving.delete(canvas);
      set(+slider.value);
    });
    button.addEventListener("click", run);
    canvas.addEventListener("click", run);
  });

  // Each doodle draws itself as it comes into view, and again under the pointer.
  const wall = $("doodles");
  for (const d of file.doodles) {
    const li = document.createElement("li"), a = document.createElement("a"), canvas = document.createElement("canvas"), strokes = d.strokes.map((q) => ({ pts: unpacked(q, 2) })), all = strokes.flatMap((s) => s.pts), b = bbox(all), pace = paceOf(strokes, 1500), end = pace[pace.length - 1].to;
    canvas.setAttribute("aria-hidden", "true");
    a.href = `../#doodle=${d.key}`;
    a.append(canvas, Object.assign(document.createElement("span"), { textContent: thingName(d.word) }));
    li.append(a);
    wall.append(li);
    const c = canvas.getContext("2d")!, whole = strokes.map((s) => inked(s.pts, 3.1));
    const paint = (ms: number) => {
      const r = canvas.getBoundingClientRect(), k = Math.min(window.devicePixelRatio || 1, 3), w = Math.round(r.width * k), h = Math.round(r.height * k);
      if (!w) return;
      if (canvas.width !== w || canvas.height !== h) (canvas.width = w), (canvas.height = h);
      const z = Math.min(w / (b.w + 8), h / (b.h + 8), (1.15 * w) / 108);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, w, h);
      c.setTransform(z, 0, 0, z, w / 2 - b.cx * z, h / 2 - b.cy * z);
      c.fillStyle = look.ink;
      strokes.forEach((s, i) => {
        if (ms >= pace[i].to) c.fill(whole[i]);
        else if (ms > pace[i].from) c.fill(inked(part(s.pts as Point[], (ms - pace[i].from) / (pace[i].to - pace[i].from)), 3.1));
      });
    };
    const draw = () => {
      if (calm.matches) return paint(end);
      if (moving.has(canvas)) return;
      move(canvas, clock((ms) => {
        paint(ms);
        return ms < end;
      }));
    };
    arrives.set(canvas, draw);
    watch.observe(canvas);
    a.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && draw());
    a.addEventListener("focus", draw);
    repaint.push(() => paint(end));
  }
  // Each canvas has the screen's own pixels from the start, though most are drawn only when they come into view.
  for (const c of document.querySelectorAll<HTMLCanvasElement>("#charts canvas, #doodles canvas")) if (c.width === 300) {
    const r = c.getBoundingClientRect(), k = Math.min(window.devicePixelRatio || 1, 3);
    if (r.width) (c.width = Math.round(r.width * k)), (c.height = Math.round(r.height * k));
  }
  addEventListener("resize", () => {
    for (const f of repaint) f();
  });
}
