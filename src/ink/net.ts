/**
 * Runs the ink networks: the weights from a file, the arithmetic in net.wasm. The networks are small encoders, trained
 * by scripts/ink/ on drawings people made. The same in a browser, a worker, or Node.
 */
interface Wasm {
  memory: WebAssembly.Memory;
  room(bytes: number): number;
  mark(): number;
  release(to: number): void;
  linear(w: number, b: number, x: number, y: number, n: number, inp: number, out: number): void;
  bend(x: number, n: number): void;
  norm(g: number, x: number, y: number, n: number, d: number): void;
  block(p: number, x: number, bias: number, n: number, d: number, heads: number, k: number, ff: number): void;
}
interface Header {
  /** Name, kind ("q" for rows of whole numbers with a scale, "f" for plain numbers), shape, and where it starts. */
  tensors: [string, "q" | "f", number[], number][];
  names?: string[];
  chars?: string;
}

export async function engine(wasm: BufferSource): Promise<Wasm> {
  const { instance } = await WebAssembly.instantiate(wasm, { env: { abort: () => { throw new Error("ink: out of memory"); } } });
  return instance.exports as unknown as Wasm;
}

export class Net {
  private w: Wasm;
  private at = new Map<string, { p: number; shape: number[] }>();
  private lists: number[] = [];
  readonly names: string[];
  readonly chars: string;
  readonly heads = 4;
  constructor(w: Wasm, file: ArrayBuffer) {
    this.w = w;
    const size = new DataView(file).getUint32(0, true), head: Header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))), base = 4 + size;
    this.names = head.names ?? [];
    this.chars = head.chars ?? "";
    for (const [name, kind, shape, from] of head.tensors) {
      const n = shape.reduce((a, b) => a * b, 1), p = w.room(n * 4), out = new Float32Array(w.memory.buffer, p, n);
      if (kind === "f") out.set(new Float32Array(file, base + from, n));
      else {
        const [rows, cols] = shape, scale = new Float32Array(file, base + from, rows), q = new Int8Array(file, base + from + rows * 4, n);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = q[r * cols + c] * scale[r];
      }
      this.at.set(name, { p, shape });
    }
    // Each block's weights, listed once for the arithmetic to follow.
    for (let i = 0; ; i++) {
      const pre = [`enc.blocks.${i}.`, `blocks.${i}.`].find((s) => this.at.has(s + "n0.g"));
      if (!pre) break;
      const p = w.room(15 * 4), t = (s: string) => this.at.get(pre + s)!.p;
      new Uint32Array(w.memory.buffer, p, 15).set([
        t("n0.g"), t("conv.weight"), t("conv.bias"), t("mix.weight"), t("mix.bias"), t("n1.g"), t("qkv.weight"), t("qkv.bias"),
        t("out.weight"), t("out.bias"), t("n2.g"), t("up.weight"), t("up.bias"), t("down.weight"), t("down.bias"),
      ]);
      this.lists.push(p);
    }
  }
  private shape = (name: string) => this.at.get(name)!.shape;
  get blocks() {
    return this.lists.length;
  }
  /** Runs work that needs scratch room, and gives the room back. */
  scoped<T>(f: () => T): T {
    const m = this.w.mark();
    try {
      return f();
    } finally {
      this.w.release(m);
    }
  }
  /** Copies numbers in, and says where they are. */
  put(x: Float32Array): number {
    const p = this.w.room(x.byteLength);
    new Float32Array(this.w.memory.buffer, p, x.length).set(x);
    return p;
  }
  get(p: number, n: number): Float32Array {
    return new Float32Array(this.w.memory.buffer, p, n).slice();
  }
  /** A dense layer over n rows; its results, and how wide each is. */
  dense(name: string, x: number, n: number): [number, number] {
    const [out, inp] = this.shape(name + ".weight"), y = this.w.room(n * out * 4);
    this.w.linear(this.at.get(name + ".weight")!.p, this.at.get(name + ".bias")!.p, x, y, n, inp, out);
    return [y, out];
  }
  bend(x: number, n: number) {
    this.w.bend(x, n);
  }
  /** The blocks and the last norm, over n rows of d. `bias` gives, for a block, where what is added to its attention starts. */
  encode(x: number, n: number, d: number, bias?: (block: number) => number): number {
    const k = this.shape(this.at.has("enc.blocks.0.conv.weight") ? "enc.blocks.0.conv.weight" : "blocks.0.conv.weight")[0];
    this.lists.forEach((p, i) => this.w.block(p, x, bias ? bias(i) : 0, n, d, this.heads, k, 2));
    const y = this.w.room(n * d * 4), g = (this.at.get("enc.norm.g") ?? this.at.get("norm.g"))!.p;
    this.w.norm(g, x, y, n, d);
    return y;
  }
}
