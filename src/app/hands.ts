/** Asks the ink worker which strokes are writing and drawings of things. The networks load the first time they are asked for. */
import type { InkStroke, Mark } from "../ink/marks.ts";
import type { DrawnStroke } from "./pad.ts";

export interface Hands {
  /** Starts loading, so the first drawing does not wait. */
  warm(): void;
  /** The marks in a drawing, or null when the networks cannot run here. */
  marks(strokes: readonly DrawnStroke[]): Promise<Mark[] | null>;
  readonly state: "idle" | "loading" | "ready" | "failed";
}

export function createHands(base: string): Hands {
  let worker: Worker | null = null, state: Hands["state"] = "idle", asks = 0, tries = 0, failed = 0, last: { strokes: readonly DrawnStroke[]; marks: Promise<Mark[] | null> } | null = null;
  const waiting = new Map<number, (m: Mark[] | null) => void>();
  const fail = () => {
    state = "failed";
    failed = performance.now();
    last = null;
    for (const done of waiting.values()) done(null);
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  const warm = () => {
    // A lost connection is tried again with a later stroke, a few times in all.
    if (state === "failed" && tries < 4 && performance.now() - failed > 4000) state = "idle";
    if (state !== "idle") return;
    state = "loading";
    tries++;
    try {
      worker = new Worker(new URL("../ink/worker.ts", import.meta.url), { type: "module" });
    } catch {
      return fail();
    }
    worker.onerror = fail;
    worker.onmessage = (e: MessageEvent<{ ready?: true; failed?: string; ask?: number; marks?: Mark[] }>) => {
      const m = e.data;
      if (m.ready) [state, tries] = ["ready", 0];
      else if (m.ask !== undefined) {
        waiting.get(m.ask)?.(m.marks ?? []);
        waiting.delete(m.ask);
      } else if (m.failed) fail();
    };
    worker.postMessage({ base });
  };
  return {
    warm,
    marks(strokes) {
      if (last?.strokes === strokes) return last.marks;
      warm();
      if (!worker || !strokes.length) return Promise.resolve(strokes.length ? null : []);
      const ask = ++asks, plain: InkStroke[] = strokes.map((s) => ({ id: s.id, pts: s.pts, zoom: s.zoom }));
      const marks = new Promise<Mark[] | null>((done) => waiting.set(ask, done));
      worker.postMessage({ ask, strokes: plain });
      last = { strokes, marks };
      return marks;
    },
    get state() {
      return state;
    },
  };
}
