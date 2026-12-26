/**
 * A run through the diagram: beads of work come in at its starts, wait their turn at each shape, are worked on, and go
 * on along its lines. What a drawing cannot say, where the work piles up, shows within seconds. A tap on a shape puts
 * another pair of hands there.
 */
import { bbox, dist, type Point } from "../reader/geometry.ts";
import type { Act, Pad } from "./pad.ts";
import type { Stage } from "./stage.ts";
import { between, type Twin } from "./tide.ts";

/** How long a shape's work takes when its name does not say, in minutes; a choice is quicker. One minute runs in a second. */
const MINUTES = 1.1, CHOICE = 0.35, SPEED = 150, R = 5.2, GAP = 12.5;
const UNITS: [RegExp, number][] = [[/^s/, 1 / 60], [/^m/, 1], [/^h/, 60], [/^d/, 480]];
/** The time a name gives, as in "Review, 10 min", in minutes. */
export function timeIn(name: string): number | null {
  const m = /(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hrs?|hours?|d|days?)\b/i.exec(name);
  return m ? +m[1] * UNITS.find(([r]) => r.test(m[2].toLowerCase()))![1] : null;
}

export interface Place {
  id: string;
  kind: "start" | "step" | "end";
  takes: number;
  hands: number;
  out: Way[];
  /** Work waiting, and work under way with the time each has left. */
  waiting: Bead[];
  doing: { bead: Bead; left: number }[];
  busy: number;
  most: number;
}
export interface Way {
  id: string;
  from: Place;
  to: Place;
  length: number;
  beads: Bead[];
}
export interface Bead {
  at: number;
  born: number;
}
export interface Run {
  places: Place[];
  ways: Way[];
  /** How many come in at each start a minute. */
  rate: number;
  clock: number;
  next: number;
  done: number;
  took: number;
  /** The minutes one of the run's own stands for, when a name gave a time. */
  scale: number | null;
}
/** Minutes as a person says them: "40 s", "12 min", "3.5 h". */
export const minutes = (m: number): string => (m < 1 ? `${Math.max(1, Math.round(m * 60))} s` : m < 90 ? `${m < 10 ? m.toFixed(1) : Math.round(m)} min` : `${(m / 60).toFixed(m < 600 ? 1 : 0)} h`);

/** Sets a run up from shapes and lines. Times in the names set the pace: the middle one counts as one step's usual time. */
export function createRun(nodes: readonly { id: string; name: string; choice: boolean }[], edges: readonly { id: string; from: string; to: string; length: number }[]): Run {
  const given = nodes.map((n) => timeIn(n.name)), known = given.filter((t): t is number => t !== null).sort((a, b) => a - b), usual = known[Math.floor(known.length / 2)] || 1;
  const places = nodes.map((n, i): Place => ({ id: n.id, kind: "step", takes: given[i] !== null ? Math.max(0.08, Math.min(12, (given[i]! / usual) * MINUTES)) : n.choice ? CHOICE : MINUTES, hands: 1, out: [], waiting: [], doing: [], busy: 0, most: 0 }));
  const by = new Map(places.map((p) => [p.id, p])), ways: Way[] = [];
  for (const e of edges) {
    const from = by.get(e.from), to = by.get(e.to);
    if (!from || !to) continue;
    const w: Way = { id: e.id, from, to, length: Math.max(20, e.length), beads: [] };
    from.out.push(w);
    ways.push(w);
  }
  const into = new Set(ways.filter((w) => w.from !== w.to).map((w) => w.to));
  for (const p of places) p.kind = !into.has(p) ? "start" : p.out.length ? "step" : "end";
  // A diagram that only goes round has no start of its own, so the first shape is one.
  if (places.length && !places.some((p) => p.kind === "start")) places[0].kind = "start";
  return { places, ways, rate: 0.7, clock: 0, next: 0.05, done: 0, took: 0, scale: known.length ? usual / MINUTES : null };
}

export function stepRun(run: Run, dt: number, random: () => number = Math.random): void {
  run.clock += dt;
  run.next -= dt;
  const starts = run.places.filter((p) => p.kind === "start");
  while (run.next <= 0) {
    run.next += -Math.log(1 - random()) / run.rate;
    for (const p of starts) if (p.waiting.length < 60) leave(p, { at: 0, born: run.clock });
  }
  function leave(p: Place, b: Bead) {
    const w = p.out[Math.floor(random() * p.out.length)];
    if (!w) {
      run.done++;
      run.took += run.clock - b.born;
      return;
    }
    b.at = 0;
    w.beads.push(b);
  }
  for (const w of run.ways) {
    w.beads.sort((a, b) => b.at - a.at);
    let ahead = Infinity;
    for (const b of w.beads) {
      b.at = Math.min(b.at + SPEED * dt, Math.max(b.at, ahead - GAP));
      ahead = b.at;
    }
    while (w.beads.length && w.beads[0].at >= w.length) w.to.waiting.push(w.beads.shift()!);
  }
  for (const p of run.places) {
    for (const d of p.doing) d.left -= dt;
    const ready = p.doing.filter((d) => d.left <= 0);
    p.doing = p.doing.filter((d) => d.left > 0);
    for (const d of ready) leave(p, d.bead);
    const quick = p.kind !== "step";
    while (p.waiting.length && (quick || p.doing.length < p.hands)) p.doing.push({ bead: p.waiting.shift()!, left: quick ? 0.12 : p.takes * (0.6 + 0.8 * random()) });
    if (!quick) p.busy += (Math.min(1, p.doing.length / p.hands) - p.busy) * Math.min(1, dt / 8);
    p.most = Math.max(p.most, p.waiting.length);
  }
}
/** Where the work piles up most, if anywhere. */
export const pinch = (run: Run): Place | null => run.places.filter((p) => p.kind === "step").sort((a, b) => b.waiting.length - a.waiting.length || b.busy - a.busy)[0] ?? null;

export function createRunner(pad: Pad, stage: Stage, board: HTMLElement, button: HTMLButtonElement, name: (id: string) => string, room: () => void) {
  let run: Run | null = null, act: Act | null = null, raf = 0, last = 0, told = 0;
  const paths = new Map<string, { p: readonly Point[]; at: number[] }>(), twin = (id: string): Twin | undefined => stage.scene?.twins.find((w) => w.id === id);
  const measured = (w: Twin) => {
    const p = between(w, stage.at), at = [0];
    for (let i = 1; i < p.length; i++) at.push(at[i - 1] + dist(p[i], p[i - 1]));
    return { p, at };
  };
  const along = (w: { p: readonly Point[]; at: number[] }, d: number): Point => {
    let i = 1;
    while (i < w.at.length - 1 && w.at[i] < d) i++;
    const a = w.at[i - 1], b = w.at[i], k = b > a ? Math.max(0, Math.min(1, (d - a) / (b - a))) : 0;
    return [w.p[i - 1][0] + (w.p[i][0] - w.p[i - 1][0]) * k, w.p[i - 1][1] + (w.p[i][1] - w.p[i - 1][1]) * k];
  };
  function tell() {
    const p = run && pinch(run);
    if (!run) return;
    const out = board.querySelector("output")!, waiting = p?.waiting.length ?? 0;
    const busiest = p && run.clock > 4 && (waiting > 1 || p.busy > 0.5) ? `Busiest: <strong></strong>, ${Math.round(p.busy * 100)}% busy${waiting ? `, ${waiting} waiting` : ""}. Tap it to add a pair of hands.` : "It waits its turn at each shape.";
    out.innerHTML = busiest;
    const who = out.querySelector("strong");
    if (who) who.textContent = name(p!.id);
    board.querySelector(".run-done")!.textContent = `${run.done} done${run.done && run.scale ? `, ${minutes((run.took / run.done) * run.scale)} each` : ""}`;
  }
  const stop = () => {
    cancelAnimationFrame(raf);
    if (act) pad.play(act, false);
    run = act = null;
    board.hidden = true;
    document.body.classList.remove("is-running");
    button.setAttribute("aria-pressed", "false");
  };
  function start() {
    const twins = stage.scene?.twins ?? [];
    paths.clear();
    for (const w of twins) if (w.kind === "edge") paths.set(w.id, measured(w));
    run = createRun(
      twins.filter((w) => w.kind === "node").map((w) => ({ id: w.id, name: name(w.id), choice: twins.filter((e) => e.kind === "edge" && e.ends?.[0] === w.id).length > 1 })),
      twins.flatMap((w) => (w.kind === "edge" && w.ends ? [{ id: w.id, from: w.ends[0], to: w.ends[1], length: paths.get(w.id)!.at.at(-1)! }] : [])),
    );
    if (!run.ways.length) return void (run = null);
    board.hidden = false;
    document.body.classList.add("is-running");
    room();
    button.setAttribute("aria-pressed", "true");
    act = {
      paint(c, L) {
        const r = run!;
        c.lineWidth = 1.4;
        const bead = (x: number, y: number) => {
          c.beginPath();
          c.arc(x, y, R, 0, 7);
          c.fillStyle = L.accent;
          c.fill();
          c.strokeStyle = L.paper;
          c.stroke();
        };
        const top = pinch(r);
        for (const p of r.places) {
          const w = twin(p.id);
          if (!w) continue;
          const b = bbox(between(w, stage.at));
          // The work under way fills a bar along the shape's foot; what waits stands in rows beside its corner.
          if (p.kind === "step" && p.doing.length) {
            const share = 1 - Math.min(...p.doing.map((d) => d.left)) / (p.takes * 1.4);
            c.globalAlpha = 0.9;
            c.fillStyle = L.accent;
            c.beginPath();
            c.roundRect(b.x0 + b.w * 0.2, b.y1 + 5, Math.max(4, b.w * 0.6 * Math.max(0, share)), 3.5, 2);
            c.fill();
            c.globalAlpha = 1;
          }
          const n = Math.min(p.waiting.length, 24), row = Math.max(3, Math.floor(b.w / 12));
          for (let i = 0; i < n; i++) bead(b.x0 + 6 + (i % row) * 12, b.y0 - 9 - Math.floor(i / row) * 12);
          if (p === top && p.waiting.length > 2) {
            c.strokeStyle = L.accent;
            c.lineWidth = 3;
            c.beginPath();
            c.roundRect(b.x0 - 5, b.y0 - 5, b.w + 10, b.h + 10, 12);
            c.stroke();
            c.lineWidth = 1.4;
          }
          if (p.hands > 1 || p.waiting.length > 24) {
            c.font = `650 13px ${L.hand}`;
            c.fillStyle = L.accent;
            c.textAlign = "left";
            c.fillText(p.hands > 1 ? `×${p.hands}` : "", b.x1 + 7, b.y1 - 2);
          }
        }
        for (const w of r.ways) {
          const path = paths.get(w.id);
          if (path) for (const b of w.beads) bead(...along(path, (b.at / w.length) * path.at.at(-1)!));
        }
      },
    };
    pad.play(act);
    last = 0;
    told = 0;
    const frame = (now: number) => {
      if (!run) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      stepRun(run, dt);
      if (now - told > 400) {
        told = now;
        tell();
      }
      pad.tick();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    tell();
  }
  board.innerHTML = '<label><span>New work</span><input type="range" min="0.15" max="2.2" step="0.05" value="0.7" aria-label="How often work comes in" /></label><output aria-live="off"></output><span class="run-done"></span>';
  board.querySelector("input")!.addEventListener("input", (e) => {
    if (run) run.rate = +(e.target as HTMLInputElement).value;
  });
  button.addEventListener("click", () => (run ? stop() : start()));
  return {
    stop,
    get on() {
      return !!run;
    },
    /** Another pair of hands at a shape. */
    help(id: string): boolean {
      const p = run?.places.find((x) => x.id === id && x.kind === "step");
      if (p) p.hands = p.hands >= 5 ? 1 : p.hands + 1;
      tell();
      return !!run;
    },
  };
}
