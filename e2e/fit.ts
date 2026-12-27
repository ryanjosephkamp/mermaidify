/**
 * Does every control fit: on the screen, in what holds it, and round its own words? `fit` runs in the page and says
 * what does not, one line for each; `grow` makes every word larger first, as a phone's own text setting does.
 *
 * What is a fault:
 *  - a control past an edge of the screen, in part or whole, or cut off by what holds it, or in a row that has to be pulled sideways
 *    to be seen whole. Down the page is no fault, where the page or its panel scrolls there, nor is the next card of
 *    a row that stops at each;
 *  - a control past the side of the bar or the card it stands in;
 *  - words outside their button, its round ends counted, or against its edge, or cut short with nothing to say so;
 *  - two controls over each other that move together, so that no scrolling ever parts them;
 *  - a page wider than the screen.
 *
 * What pans under a finger (the drawing, its diagram) may lie past an edge, and a card or a menu may lie over a page.
 */
import type { Page } from "@playwright/test";

export interface Fault {
  kind: string;
  /** The element and what it says. */
  tag: string;
  text: string;
  /** By how many pixels. */
  by: number;
  /** Left, top, right, and bottom on the screen. */
  box: number[];
  words?: string;
  other?: string;
  holder?: string;
}

interface Place {
  el: HTMLElement;
  r: DOMRect;
  home: Element;
}

export const fit = (opts: { pans?: string; layers?: string } = {}): Fault[] => {
  const PANS = opts.pans ?? "svg, .diagram";
  const LAYERS = opts.layers ?? 'dialog, header, .card, .menu, .sel-bar, .name-edit, .pad-chip, .pad-hint';
  const CONTROLS =
    'button, a[href], summary, select, input:not([type="hidden"]), textarea, label:has(input), [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="menuitemradio"], [role="option"]';
  const root = document.documentElement;
  const [W, H] = [root.clientWidth, root.clientHeight];
  const found: Fault[] = [];
  const style = new Map<Element, CSSStyleDeclaration>();
  const css = (el: Element): CSSStyleDeclaration => {
    const known = style.get(el) ?? getComputedStyle(el);
    style.set(el, known);
    return known;
  };
  const clear = (c: string): boolean => c === "transparent" || /(,|\/) ?0\)$/.test(c);
  const name = (el: Element): { tag: string; text: string } => {
    const t = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || (el as HTMLInputElement).value || (el as HTMLInputElement).placeholder || (el as HTMLElement).title || "").replace(/\s+/g, " ").trim().slice(0, 40);
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
    return { tag: el.tagName.toLowerCase() + (cls ? "." + cls : ""), text: t };
  };
  const say = (kind: string, el: Element, by: number, extra: Partial<Fault> = {}): void => {
    const r = el.getBoundingClientRect();
    found.push({ kind, ...name(el), by: Math.round(by * 10) / 10, box: [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * 10) / 10), ...extra });
  };
  const scrolls = (el: Element, axis: "x" | "y"): boolean => {
    const o = axis === "x" ? css(el).overflowX : css(el).overflowY;
    return (o === "auto" || o === "scroll") && (axis === "x" ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1);
  };
  const clips = (el: Element, axis: "x" | "y"): boolean => (axis === "x" ? css(el).overflowX : css(el).overflowY) !== "visible";
  /** What a box is held in: every ancestor that can cut it, out to the screen. */
  const holders = (el: Element): { out: Element[]; fixed: boolean } => {
    const out: Element[] = [];
    let fixed = css(el).position === "fixed";
    let lifted = css(el).position === "absolute";
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = css(p);
      if (p === document.body || p === root) break;
      if (fixed && s.transform === "none" && s.filter === "none" && s.backdropFilter !== undefined && (s.backdropFilter === "none" || !s.backdropFilter)) continue;
      if (lifted && s.position === "static" && s.transform === "none") continue;
      lifted = s.position === "absolute";
      if (s.position === "fixed") fixed = true;
      if (clips(p, "x") || clips(p, "y")) out.push(p);
    }
    return { out, fixed };
  };
  /** What a control moves with: two that move together and lie over each other are never apart. */
  const home = (el: Element): Element => {
    for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) if (css(p).position === "fixed" || css(p).position === "sticky" || (p !== el && scrolls(p, "y"))) return p;
    return root;
  };
  const turned = (el: Element): boolean => {
    for (let p: Element | null = el; p && p !== root; p = p.parentElement) if (css(p).transform.startsWith("matrix3d") || css(p).transformStyle === "preserve-3d") return true;
    return false;
  };
  const seen = (el: HTMLElement): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return false;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: false })) return false;
    if (css(el).clipPath !== "none" && /inset\(50%|100%/.test(css(el).clipPath)) return false;
    for (let p: HTMLElement | null = el; p; p = p.parentElement) if (p.inert || p.getAttribute("aria-hidden") === "true" || Number(css(p).opacity) < 0.05) return false;
    if (css(el).pointerEvents === "none" && Number(css(el).opacity) < 0.05) return false;
    return true;
  };
  const controls = [...document.querySelectorAll<HTMLElement>(CONTROLS)].filter(seen);
  const places: Place[] = [];
  for (const el of controls) {
    const s = css(el);
    const native = el.matches('input[type="checkbox"], input[type="radio"], input[type="file"], input[type="range"], input[type="color"]');
    const r = el.getBoundingClientRect();
    const pans = !!el.closest(PANS) || turned(el);
    const inline = s.display === "inline";
    const hidden = Number(s.opacity) < 0.05;
    if (hidden) continue;
    // 1. Its place: inside the screen from side to side, and inside everything that would cut it.
    if (!pans) {
      const { out, fixed } = holders(el);
      const rects = inline ? [...el.getClientRects()] : [r];
      let [l, t, rr, b] = [Math.min(...rects.map((q) => q.left)), r.top, Math.max(...rects.map((q) => q.right)), r.bottom];
      let down = false;
      let away = false;
      // Wholly outside what cuts it, a control is put away, if the keyboard cannot reach it there either.
      const gone = (by: number, holder?: string): void => {
        away = true;
        if (el.tabIndex >= 0 && !el.closest("[inert]") && !(el as HTMLButtonElement).disabled) say("out of reach", el, by, holder ? { holder } : {});
      };
      for (const p of out) {
        const q = p.getBoundingClientRect();
        if (scrolls(p, "y")) down = true;
        else if (clips(p, "y") && !down && (b > q.bottom + 1 || t < q.top - 1)) {
          if (t >= q.bottom - 1 || b <= q.top + 1) gone(Math.max(b - q.bottom, q.top - t), name(p).tag);
          else say("cut off below or above", el, Math.max(b - q.bottom, q.top - t), { holder: name(p).tag });
        }
        if (clips(p, "x") && (rr > q.right + 1 || l < q.left - 1)) {
          const outside = l >= q.right - 1 || rr <= q.left + 1;
          // In a row that stops card by card, the cards beside the one in view are the next to be seen.
          if (outside && css(p).scrollSnapType.startsWith("x mandatory")) away = true;
          else if (outside && !scrolls(p, "x")) gone(Math.max(rr - q.right, q.left - l), name(p).tag);
          else say(scrolls(p, "x") ? "cut off in a row that scrolls sideways" : "cut off at the side", el, Math.max(rr - q.right, q.left - l), { holder: name(p).tag });
        }
      }
      if (away) continue;
      if (el.matches('a[href^="#"]') && (rr <= 0 || b + (fixed ? 0 : scrollY) <= 0)) continue; // a link past the menus, kept off the page until it has the focus
      const across = out.some((p) => scrolls(p, "x"));
      if (!across && (rr > W + 0.5 || l < -0.5)) say("off the screen at the side", el, Math.max(rr - W, -l));
      const page = !fixed && root.scrollHeight > H + 1 && css(root).overflowY !== "hidden" && css(document.body).overflowY !== "hidden";
      if (!down && !page && (b > H + 0.5 || t < -0.5)) say("off the screen below or above", el, Math.max(b - H, -t));
      if (!down && page && b + scrollY > root.scrollHeight + 1) say("off the end of the page", el, b + scrollY - root.scrollHeight);
      if (!inline) places.push({ el, r, home: home(el) });
      // Inside the bar or the card it stands in, though nothing cuts it there.
      for (let p: HTMLElement | null = el; p && p !== document.body && /^(static|relative)$/.test(css(p).position); p = p.parentElement) {
        const q = p.getBoundingClientRect();
        if (p === el || q.width < 40 || !(parseFloat(css(p).borderLeftWidth) > 0 || !clear(css(p).backgroundColor))) continue;
        if (rr > q.right + 1 || l < q.left - 1) say("past the side of its bar", el, Math.max(rr - q.right, q.left - l), { holder: name(p).tag });
        break;
      }
    }
    // 2. Its words: inside its own shape, corners and all, and whole.
    if (native || inline || !el.offsetWidth) continue;
    const scale = pans ? r.width / el.offsetWidth || 1 : 1;
    if (el.matches("input, textarea, select")) {
      const field = el as HTMLInputElement & HTMLSelectElement;
      const words = el.matches("select") ? (field.selectedOptions[0]?.text ?? "") : field.value ? "" : field.placeholder || "";
      if (words && !el.matches("textarea")) {
        const c = document.createElement("canvas").getContext("2d")!;
        c.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - (el.matches("select") && s.appearance !== "none" ? 18 : 0);
        const need = c.measureText(words).width + (parseFloat(s.letterSpacing) || 0) * words.length;
        if (need > room + (el.matches("select") ? 4 : 1)) say("words cut short", el, need - room, { words: words.slice(0, 40) });
      }
      continue;
    }
    if (turned(el)) continue;
    const round = Math.min(parseFloat(s.borderTopLeftRadius) * (s.borderTopLeftRadius.endsWith("%") ? el.offsetWidth / 100 : 1) || 0, el.offsetWidth / 2, el.offsetHeight / 2) * scale;
    const framed = !clear(s.backgroundColor) || s.backgroundImage !== "none" || (parseFloat(s.borderLeftWidth) > 0 && !clear(s.borderLeftColor)) || /(^|, )(?!rgba\([^)]*, 0\))[a-z]+\([^)]*\) 0px 0px 0px [1-9][^,]*/.test(s.boxShadow);
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let worst = 0;
    let near = Infinity;
    let words = "";
    let short: { over: number; words: string; dots: boolean } | undefined;
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      if (!n.data.trim()) continue;
      const host = n.parentElement!;
      if (!host.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const hs = css(host);
      if (host.closest("svg")) continue;
      if (hs.position === "absolute" && host.offsetWidth <= 1) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const size = parseFloat(hs.fontSize) * scale;
      for (const q of range.getClientRects()) {
        if (q.width < 1) continue;
        const mid = (q.top + q.bottom) / 2;
        const [top, bottom] = [mid - 0.36 * size, mid + 0.36 * size];
        let away = false;
        // What is seen of the words: a name that ends in dots is seen as far as its dots.
        let [left, right] = [q.left, q.right];
        for (let p: Element | null = host; p && p !== el.parentElement; p = p.parentElement) {
          if (!clips(p, "x")) continue;
          const pr = p.getBoundingClientRect();
          // Words wholly outside what cuts them are put away, not cut.
          if (q.left >= pr.right - 1 || q.right <= pr.left + 1 || top >= pr.bottom - 1 || bottom <= pr.top + 1) {
            away = true;
            break;
          }
          const over = Math.max(q.right - pr.right, pr.left - q.left, bottom - pr.bottom - 1, pr.top - top - 1);
          left = Math.max(left, pr.left);
          right = Math.min(right, pr.right);
          if (over > 1 && (!short || over > short.over)) short = { over, words: n.data.trim().slice(0, 60), dots: css(p).webkitLineClamp !== "none" || css(p).textOverflow === "ellipsis" };
        }
        if (away) continue;
        const edge = Math.min(top - r.top, r.bottom - bottom);
        const inset = framed && edge < round ? round - Math.sqrt(Math.max(0, round * round - (round - Math.max(0, edge)) ** 2)) : 0;
        const gap = Math.min(left - r.left - inset, r.right - inset - right, edge);
        if (gap < near) {
          near = gap;
          words = n.data.trim().slice(0, 40);
        }
        worst = Math.max(worst, -gap);
      }
    }
    if (short && !short.dots) {
      say("words cut short", el, short.over / scale, { words: short.words });
      continue;
    }
    if (worst > 0.6 * scale) say("words leave their button", el, worst / scale, { words });
    else if (framed && near < 3 * scale) say("words touch their button's edge", el, near / scale, { words });
  }
  const label = (a: HTMLElement, b: HTMLElement): boolean => a.matches("input") && [...((a as HTMLInputElement).labels ?? [])].includes(b as HTMLLabelElement);
  /** A small button set into a card that is itself a button: whole, on top, and clear of the card's words. */
  const set = (card: Place, small: Place): boolean => {
    const [c, r] = [card.r, small.r];
    if (r.width * r.height * 6 > c.width * c.height || r.left < c.left || r.right > c.right || r.top < c.top || r.bottom > c.bottom) return false;
    const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    if (top && !small.el.contains(top)) return false;
    const walk = document.createTreeWalker(card.el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(n);
      // A name that ends in dots is seen as far as its dots.
      let [from, to] = [-Infinity, Infinity];
      for (let p = n.parentElement; p && p !== card.el; p = p.parentElement) if (clips(p, "x")) [from, to] = [Math.max(from, p.getBoundingClientRect().left), Math.min(to, p.getBoundingClientRect().right)];
      for (const q of range.getClientRects()) if (Math.min(q.right, to, r.right) - Math.max(q.left, from, r.left) > 1 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 6) return false;
    }
    return true;
  };
  // 3. Two controls in one place.
  for (let i = 0; i < places.length; i++)
    for (let j = i + 1; j < places.length; j++) {
      const [a, b] = [places[i]!, places[j]!];
      // A panel or a bar over the page lies over what is under it, on purpose.
      const [la, lb] = [a.el.closest(LAYERS), b.el.closest(LAYERS)];
      if (la !== lb) continue;
      if (a.home !== b.home || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 2 && h > 2 && !label(a.el, b.el) && !label(b.el, a.el) && !set(a, b) && !set(b, a)) say("over another control", a.el, Math.min(w, h), { other: name(b.el).text || name(b.el).tag });
    }
  // 4. The page itself.
  if (root.scrollWidth > W + 1 && css(root).overflowX !== "hidden" && css(root).overflowX !== "clip" && css(document.body).overflowX !== "clip" && css(document.body).overflowX !== "hidden") found.push({ kind: "the page is wider than the screen", tag: "html", text: "", by: root.scrollWidth - W, box: [0, 0, root.scrollWidth, 0] });
  return found;
};

/** Every word on the page at `k` times its size, whatever unit its rule gives it in; `grow(1)` puts them back. */
export const grow = (k: number): void => {
  const held = globalThis as unknown as { fitGrown?: Map<HTMLElement, string> };
  const done = (held.fitGrown ??= new Map());
  for (const [el, size] of done) if (el.isConnected && el.style.fontSize === size) el.style.removeProperty("font-size");
  done.clear();
  if (k === 1) return;
  const todo: [HTMLElement, number][] = [];
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (el.closest("svg, canvas") || el.style.fontSize) continue;
    if (el.matches("input, textarea, select, button") || [...el.childNodes].some((n) => n.nodeType === 3 && (n as Text).data.trim())) todo.push([el, parseFloat(getComputedStyle(el).fontSize)]);
  }
  // Read first and written after: what takes its size from its parent would else be made larger twice.
  for (const [el, size] of todo) {
    el.style.setProperty("font-size", `${size * k}px`, "important");
    done.set(el, el.style.fontSize);
  }
};

/** Resolved when the fonts are here and no control has moved for a quarter of a second, or after two seconds. */
const still = async (): Promise<void> => {
  await document.fonts.ready;
  const where = (): string =>
    [...document.querySelectorAll("button, a, select, input, summary")]
      .filter((el) => !el.closest("svg, .diagram"))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}`;
      })
      .join(" ");
  const till = performance.now() + 2000;
  let [last, since] = ["", performance.now()];
  while (performance.now() < till && performance.now() - since < 250) {
    await new Promise((r) => setTimeout(r, 30));
    const now = where();
    if (now !== last) [last, since] = [now, performance.now()];
  }
};

/** What does not fit on the page as it stands, with its words at `k` times their size: a line for each, once. */
export async function misfits(page: Page, k = 1, opts: Parameters<typeof fit>[0] = {}): Promise<string[]> {
  await page.evaluate(still);
  if (k !== 1) {
    await page.evaluate(grow, k);
    await page.evaluate(still);
  }
  let found = await page.evaluate(fit, opts);
  // A panel still on its way in, on a busy computer, is not a fault: only what is there at a second look is.
  if (found.length) {
    await page.waitForTimeout(400);
    await page.evaluate(still);
    found = await page.evaluate(fit, opts);
  }
  if (k !== 1) await page.evaluate(grow, 1);
  return [...new Set(found.map((f) => `${f.kind}: ${f.tag} "${f.words ?? f.text}" by ${f.by}${f.other ? `, over "${f.other}"` : ""}${f.holder ? `, in ${f.holder}` : ""} [${f.box.map(Math.round).join(" ")}]`))];
}
