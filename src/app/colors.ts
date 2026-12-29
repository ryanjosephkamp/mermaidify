/** The code's colors: the same text as the code box holds, marked up, laid under it. Lines written since the last time glow for a moment. */
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const PART = /("(?:[^"\\]|\\.)*")|(%%.*$)|(<?(?:--+|-\.+-|==+)>?|\[\*\]|&(?=\s))|\b(flowchart|graph|subgraph|end|classDef|class|style|linkStyle|stateDiagram-v2|stateDiagram|state|as|direction|shape|label|img|pos)\b|([[\](){}|/\\@:;,]+)/g;

export function colored(line: string): string {
  let out = "", at = 0;
  for (const m of line.matchAll(PART)) {
    out += esc(line.slice(at, m.index)) + `<i class="${m[1] ? "s" : m[2] ? "c" : m[3] ? "a" : m[4] ? "k" : "p"}">${esc(m[0])}</i>`;
    at = m.index + m[0].length;
  }
  return out + esc(line.slice(at));
}

export function createColors(code: HTMLTextAreaElement, under: HTMLElement) {
  let last = "";
  const follow = () => under.scrollTo(code.scrollLeft, code.scrollTop);
  code.addEventListener("scroll", follow, { passive: true });
  return (glow: boolean) => {
    const text = code.value;
    if (text === last) return;
    const had = new Set(last.split("\n"));
    under.innerHTML = text.split("\n").map((l) => (glow && last && l.trim() && !had.has(l) ? `<span class="is-new">${colored(l)}</span>` : colored(l))).join("\n") + "\n";
    last = text;
    follow();
  };
}
