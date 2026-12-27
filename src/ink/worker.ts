/** Runs the ink networks off the page's main thread. It is sent where their files are, then drawings; it answers with their marks. */
import { findMarks, type Nets } from "./mark.ts";
import type { InkStroke } from "./marks.ts";
import { engine, Net } from "./net.ts";
import { lexicon } from "./spell.ts";

export type Ask = { base: string } | { ask: number; strokes: InkStroke[] };
let nets: Promise<Nets> | null = null;

async function load(base: string): Promise<Nets> {
  const get = async (f: string) => {
    const r = await fetch(new URL(f, base));
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return r;
  };
  const [w, sorter, doodle, letters, things, list] = await Promise.all([
    get("net.v1.wasm").then((r) => r.arrayBuffer()).then(engine),
    ...["sorter.v1.bin", "doodle.v1.bin", "letters.v1.bin", "things.v1.bin"].map((f) => get(f).then((r) => r.arrayBuffer())),
    get("words.v1.txt").then((r) => r.text()),
  ] as [ReturnType<typeof engine>, Promise<ArrayBuffer>, Promise<ArrayBuffer>, Promise<ArrayBuffer>, Promise<ArrayBuffer>, Promise<string>]);
  return { sorter: new Net(w, sorter), doodle: new Net(w, doodle), words: new Net(w, letters), things: new Net(w, things), list: lexicon(list) };
}

addEventListener("message", async (e: MessageEvent<Ask>) => {
  const m = e.data;
  if ("base" in m) {
    nets = load(m.base);
    nets.then(() => postMessage({ ready: true }), (x) => postMessage({ failed: String(x?.message ?? x) }));
    return;
  }
  try {
    postMessage({ ask: m.ask, marks: findMarks(await nets!, m.strokes) });
  } catch (x) {
    postMessage({ ask: m.ask, failed: String((x as Error)?.message ?? x) });
  }
});
