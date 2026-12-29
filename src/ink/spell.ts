/**
 * From the likelihood of each letter to the text of a line. A beam search keeps the best starts of the line so far, and
 * weighs each by how well the ink fits and how likely its words are: words in the list cost little, others more, and a
 * capital in the middle of a word or a digit among letters more still, as those are where handwriting misleads most.
 */
import type { Letters } from "./words.ts";

/** A word list as a tree of letters: `to` for each letter from each branch, and how common a word that ends there is. */
export interface Lexicon {
  to: Int32Array;
  ends: Uint8Array;
}
const SLOTS = 27;
const slot = (c: number) => (c >= 97 && c <= 122 ? c - 97 : c === 39 ? 26 : -1);

/** Reads the list as scripts/ink/lexicon.py writes it. */
export function lexicon(text: string): Lexicon {
  let to = new Int32Array(SLOTS * 4096), ends = new Uint8Array(4096), size = 1;
  const path = new Int32Array(64);
  const words = /([a-z])([a-z']*)([1-9])/g;
  for (let m = words.exec(text); m; m = words.exec(text)) {
    let depth = m[1].charCodeAt(0) - 97, at = path[depth];
    for (let i = 0; i < m[2].length; i++) {
      const k = at * SLOTS + slot(m[2].charCodeAt(i));
      if (!to[k]) {
        if (size === ends.length) {
          const [a, b] = [new Int32Array(to.length * 2), new Uint8Array(size * 2)];
          a.set(to);
          b.set(ends);
          [to, ends] = [a, b];
        }
        to[k] = size++;
      }
      path[++depth] = at = to[k];
    }
    ends[at] = +m[3];
  }
  return { to: to.slice(0, size * SLOTS), ends: ends.slice(0, size) };
}

export interface Weights {
  /** How much the word list counts beside the ink. */
  list: number;
  /** What a word costs by how common it is: not in the list, then from the most common to the least. */
  word: [number, number, number, number, number];
  /** What each letter of a word that is not in the list costs. */
  stray: number;
  /** What a capital after a small letter, or a small one after two capitals, costs. */
  mixed: number;
  /** What a digit beside a letter costs. */
  digit: number;
  /** What each character earns, against the search's lean toward short text. */
  length: number;
}
export const WEIGHTS: Weights = { list: 1, word: [2.5, 0.2, 0.7, 1.2, 1.8], stray: 0.9, mixed: 3, digit: 2, length: 0.9 };

interface Beam {
  text: string;
  /** The odds of this text with the last piece blank, and with it a letter. */
  blank: number;
  letter: number;
  /** What its words cost so far, and what the word under way costs if it ended now is worked out in `closing`. */
  cost: number;
  /** Where the word under way is in the tree, or -1 off it, and how many letters it has. */
  at: number;
  run: number;
  /** The capitals in the word under way: 1 a small letter seen, 2 a capital first, 4 a capital later. */
  caps: number;
}
const NONE = -Infinity;
const plus = (a: number, b: number) => (a === NONE ? b : b === NONE ? a : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));

export interface Spelled {
  text: string;
  /** The log odds of the ink given the text, less what the text costs. */
  score: number;
}

/** The best texts of a line, the best first. */
export function spell(l: Letters, chars: string, lex: Lexicon | null, most = 4, w: Weights = WEIGHTS, width = 24): Spelled[] {
  const code = Array.from(chars, (c) => c.charCodeAt(0));
  const closing = (b: Beam) => (!b.run || !lex ? 0 : b.at >= 0 && lex.ends[b.at] ? w.word[lex.ends[b.at]] : w.word[0] + (b.at < 0 ? 0 : w.stray * b.run * 0.6));
  const total = (b: Beam) => plus(b.blank, b.letter) - w.list * b.cost + w.length * b.text.length;
  let beams: Beam[] = [{ text: "", blank: 0, letter: NONE, cost: 0, at: 0, run: 0, caps: 0 }];
  for (let t = 0; t < l.n; t++) {
    const row = l.log.subarray(t * l.of, t * l.of + l.of), next = new Map<string, Beam>();
    const at = (b: Beam, text = b.text): Beam => {
      let n = next.get(text);
      if (!n) next.set(text, (n = { ...b, text, blank: NONE, letter: NONE }));
      return n;
    };
    const likely: number[] = [];
    for (let c = 1; c < l.of; c++) if (row[c] > -7) likely.push(c);
    for (const b of beams) {
      const both = plus(b.blank, b.letter), last = b.text.length ? b.text.charCodeAt(b.text.length - 1) : -1;
      // Nothing new: a blank, or the last letter still being drawn.
      const same = at(b);
      same.blank = plus(same.blank, both + row[0]);
      if (last >= 0) same.letter = plus(same.letter, b.letter + row[code.indexOf(last) + 1]);
      for (const c of likely) {
        const ch = code[c - 1], from = ch === last ? b.blank : both;
        if (from === NONE || (ch === 32 && (last === 32 || last < 0))) continue;
        const text = b.text + chars[c - 1];
        let n = next.get(text);
        if (!n) {
          const upper = ch >= 65 && ch <= 90, low = upper ? ch + 32 : ch, s = slot(low), digit = ch >= 48 && ch <= 57;
          n = { text, blank: NONE, letter: NONE, cost: b.cost, at: b.at, run: b.run, caps: b.caps };
          if (s >= 0 && (s < 26 || b.run)) {
            // On down the tree, or off it.
            const to = b.at >= 0 && lex ? lex.to[b.at * SLOTS + s] : -1;
            if (lex && b.at >= 0 && !to) n.cost += w.stray * (b.run + 1);
            else if (lex && b.at < 0) n.cost += w.stray;
            n.at = to || -1;
            n.run++;
            if (upper) {
              if (n.caps & 1) n.cost += w.mixed;
              n.caps |= b.run ? 4 : 2;
            } else if (s < 26) {
              if (n.caps & 4 && !(n.caps & 1)) n.cost += w.mixed;
              n.caps |= 1;
            }
            if (last >= 48 && last <= 57) n.cost += w.digit;
          } else {
            n.cost += closing(b);
            if (digit && b.run) n.cost += w.digit;
            n.at = n.run = n.caps = 0;
          }
          next.set(text, n);
        }
        n.letter = plus(n.letter, from + row[c]);
      }
    }
    beams = [...next.values()].map((b) => [total(b), b] as const).sort((a, b) => b[0] - a[0]).slice(0, width).map((x) => x[1]);
  }
  return beams
    .map((b) => ({ text: b.text.trim(), score: total(b) - w.list * closing(b) }))
    .sort((a, b) => b.score - a.score)
    .filter((b, i, all) => b.text && all.findIndex((x) => x.text === b.text) === i)
    .slice(0, most);
}
