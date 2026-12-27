/** The ink networks for Node, from the site's own files. */
import { readFileSync } from "node:fs";
import type { Nets } from "../../src/ink/mark.ts";
import { engine, Net } from "../../src/ink/net.ts";
import { lexicon } from "../../src/ink/spell.ts";

export async function loadNets(dir = new URL("../../public/ink/", import.meta.url).pathname): Promise<Nets> {
  const read = (f: string) => { const b = readFileSync(dir + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
  const w = await engine(read("net.v1.wasm"));
  return { sorter: new Net(w, read("sorter.v1.bin")), doodle: new Net(w, read("doodle.v1.bin")), words: new Net(w, read("letters.v1.bin")), things: new Net(w, read("things.v1.bin")), list: lexicon(readFileSync(dir + "words.v1.txt", "utf8")) };
}
