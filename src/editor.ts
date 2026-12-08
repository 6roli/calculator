/**
 * A small formula editor: what you type is kept as a tree, not as flat text, so the
 * display can draw real fractions, raised exponents and root signs, and the cursor
 * can move into and out of them.
 *
 *   Row    — a horizontal list of nodes (the whole formula, a numerator, an exponent…)
 *   Node   — a character, or a structure that owns rows:
 *              frac  (numerator / denominator)
 *              sup   (exponent, raised after whatever comes before it)
 *              root  (√ body, with an optional index for ∛ and ⁿ√)
 *
 * toText() turns the tree back into the flat syntax the engine reads:
 *   ½ → ((1)/(2))     x² → x^(2)     √x → √(x)     ∛x → root(x,3)
 */
import { CalcError } from './engine.ts';

export interface Char { kind: 'char'; ch: string }
export interface Frac { kind: 'frac'; num: Row; den: Row }
export interface Sup { kind: 'sup'; exp: Row }
export interface Root { kind: 'root'; body: Row; index: Row | null }
export type Node = Char | Frac | Sup | Root;
type Structure = Frac | Sup | Root;

export class Row {
  items: Node[] = [];
  /** The structure this row belongs to, and the row that structure sits in. Null for the top row. */
  owner: Structure | null;
  parent: Row | null;
  constructor(owner: Structure | null = null, parent: Row | null = null) {
    this.owner = owner;
    this.parent = parent;
  }
}

interface Caret { row: Row; i: number }

/** The rows a structure owns, in cursor order (left to right). */
function slots(n: Node): Row[] {
  switch (n.kind) {
    case 'frac': return [n.num, n.den];
    case 'sup': return [n.exp];
    case 'root': return n.index ? [n.index, n.body] : [n.body];
    default: return [];
  }
}

/** Points a structure's rows at the row it now lives in. */
function adopt(n: Node, row: Row): void {
  for (const s of slots(n)) s.parent = row;
}

const char = (ch: string): Char => ({ kind: 'char', ch });

function frac(numItems: Node[] = []): Frac {
  const f: Frac = { kind: 'frac', num: null!, den: null! };
  f.num = new Row(f);
  f.den = new Row(f);
  f.num.items = numItems;
  for (const n of numItems) adopt(n, f.num);
  return f;
}
function sup(text = ''): Sup {
  const s: Sup = { kind: 'sup', exp: null! };
  s.exp = new Row(s);
  s.exp.items = [...text].map(char);
  return s;
}
function root(index: string | null): Root {
  const r: Root = { kind: 'root', body: null!, index: null };
  r.body = new Row(r);
  if (index !== null) {
    r.index = new Row(r);
    r.index.items = [...index].map(char);
  }
  return r;
}

/**
 * Characters that end a "plain" exponent or denominator: 2^3+ gives 2³+ (not 2^(3+)) and
 * 3//4+ gives ¾+ (not 3/(4+)). To keep an operator inside, use brackets or start with a letter.
 */
const LEAVES_BOX = new Set(['+', '−', '×', '÷', ',', ')', ' ', '=']);
const PLAIN_BOX = /^([0-9.]+|π|e)$/;
/** Characters that end the operand a fraction takes as its numerator. */
const OPERAND_STOP = new Set(['+', '−', '×', '÷', ',', '(', ' ']);

export class MathEditor {
  readonly top = new Row();
  caret: Caret = { row: this.top, i: 0 };
  private readonly el: HTMLElement;
  private readonly positions = new WeakMap<Element, Caret>();
  /** Called after every change (not after pure cursor moves). */
  onChange: () => void = () => {};

  constructor(el: HTMLElement) {
    this.el = el;
    el.addEventListener('pointerdown', (e) => this.clickTo(e));
    this.render();
  }

  // ── Reading ──────────────────────────────────────────────────────────────

  isEmpty(): boolean { return this.top.items.length === 0; }

  /** Flat text for the engine. Throws CalcError if a box is still empty. */
  toText(): string { return rowText(this.top); }

  /** Flat text without throwing, for copy and the live preview check. */
  toLooseText(): string {
    try { return this.toText(); } catch { return ''; }
  }

  serialize(): unknown { return serializeRow(this.top); }

  /** Adds the ")" each box is missing, so the formula reads "sin(30)" before it is saved. */
  closeOpenParens(): void {
    const visit = (row: Row): void => {
      const missing = openParens(row);
      for (let k = 0; k < missing; k++) row.items.push(char(')'));
      for (const n of row.items) slots(n).forEach(visit);
    };
    const missing = openParens(this.top);
    visit(this.top);
    if (missing) this.caret = { row: this.top, i: this.top.items.length };
    this.render();
  }

  // ── Loading ──────────────────────────────────────────────────────────────

  clear(): void {
    this.top.items = [];
    this.caret = { row: this.top, i: 0 };
    this.changed();
  }

  /** Replaces everything with a saved tree (from history). Falls back to text. */
  load(doc: unknown, fallbackText: string): void {
    this.top.items = [];
    this.caret = { row: this.top, i: 0 };
    try {
      if (doc === undefined) throw new Error('no tree');
      for (const n of deserializeRow(doc, this.top)) this.top.items.push(n);
      this.caret = { row: this.top, i: this.top.items.length };
      this.changed();
    } catch {
      this.top.items = [];
      this.caret = { row: this.top, i: 0 };
      this.typeText(fallbackText);
    }
  }

  /** Types text as if from the keyboard: "^" raises, "//" makes a fraction. Used for paste and old history. */
  typeText(text: string): void {
    for (const ch of text.replace(/\*/g, '×').replace(/-/g, '−')) {
      if (ch === '^') this.insertSup('');
      else if (ch === '/') this.slash();
      else if (ch !== '\n' && ch !== '\r' && ch !== '\t') this.typeChar(ch);
    }
  }

  // ── Typing ───────────────────────────────────────────────────────────────

  typeChar(ch: string): void {
    const { row, i } = this.caret;
    // Leave a plain exponent or denominator when an operator follows it: x²+1, ¾+1.
    const owner = row.owner;
    const leavable = owner?.kind === 'sup' || (owner?.kind === 'frac' && row === owner.den);
    if (leavable && i === row.items.length && LEAVES_BOX.has(ch)) {
      const content = row.items.map((n) => (n.kind === 'char' ? n.ch : '#')).join('');
      if (PLAIN_BOX.test(content)) this.exitSlot();
    }
    this.insertNode(char(ch));
  }

  /** "/" types ÷; a second "/" right after turns that ÷ into a fraction. */
  slash(): void {
    const { row, i } = this.caret;
    const prev = row.items[i - 1];
    if (prev?.kind === 'char' && prev.ch === '÷') {
      row.items.splice(i - 1, 1);
      this.caret.i--;
      this.insertFraction();
    } else {
      this.typeChar('÷');
    }
  }

  /** New fraction. The operand before the cursor (3, 2x, (a+b), sin(30)…) becomes the numerator. */
  insertFraction(): void {
    const { row, i } = this.caret;
    const start = this.operandStart(row, i);
    const f = frac(row.items.splice(start, i - start));
    row.items.splice(start, 0, f);
    adopt(f, row);
    this.caret = f.num.items.length ? { row: f.den, i: 0 } : { row: f.num, i: 0 };
    this.changed();
  }

  /** Exponent. With text (x², x³, ⁻¹) the cursor stays after it; empty, the cursor goes up into it. */
  insertSup(text: string): void {
    const s = sup(text);
    this.insertNode(s, false);
    this.caret = text ? { row: this.caret.row, i: this.caret.i + 1 } : { row: s.exp, i: 0 };
    this.changed();
  }

  /** √ (index null), ∛ (index "3") or ⁿ√ (index "": the cursor goes to the index first). */
  insertRoot(index: string | null): void {
    const r = root(index);
    this.insertNode(r, false);
    this.caret = index === '' ? { row: r.index!, i: 0 } : { row: r.body, i: 0 };
    this.changed();
  }

  /**
   * Inserts a keypad template: plain characters plus
   *   ^{}  ^{2}  \frac  \sqrt  \root{}  \root{3}
   */
  insertTemplate(t: string): void {
    let k = 0;
    while (k < t.length) {
      const rest = t.slice(k);
      const sup = /^\^\{([^}]*)\}/.exec(rest);
      const rt = /^\\root\{([^}]*)\}/.exec(rest);
      if (sup) { this.insertSup(sup[1]!); k += sup[0].length; }
      else if (rt) { this.insertRoot(rt[1]!); k += rt[0].length; }
      else if (rest.startsWith('\\frac')) { this.insertFraction(); k += 5; }
      else if (rest.startsWith('\\sqrt')) { this.insertRoot(null); k += 5; }
      else { this.typeChar(t[k]!); k++; }
    }
  }

  private insertNode(n: Node, move = true): void {
    const { row, i } = this.caret;
    row.items.splice(i, 0, n);
    adopt(n, row);
    if (move) {
      this.caret = { row, i: i + 1 };
      this.changed();
    }
  }

  /** Index where the operand ending at i starts (numbers, names, bracket groups, structures). */
  private operandStart(row: Row, i: number): number {
    let j = i;
    while (j > 0) {
      const n = row.items[j - 1]!;
      if (n.kind !== 'char') { j--; continue; }
      if (n.ch === ')') {
        let depth = 0;
        let k = j - 1;
        for (; k >= 0; k--) {
          const m = row.items[k]!;
          if (m.kind !== 'char') continue;
          if (m.ch === ')') depth++;
          else if (m.ch === '(' && --depth === 0) break;
        }
        if (k < 0) return j; // unmatched ")": stop here
        j = k;
        continue;
      }
      if (OPERAND_STOP.has(n.ch)) break;
      j--;
    }
    return j;
  }

  // ── Deleting ─────────────────────────────────────────────────────────────

  backspace(): void {
    const { row, i } = this.caret;
    if (i > 0) {
      const prev = row.items[i - 1]!;
      if (prev.kind === 'char') {
        // "sin(", " mod " and "Ans" go in one step.
        let text = '';
        for (let k = i - 1; k >= 0 && row.items[k]!.kind === 'char'; k--) text = (row.items[k] as Char).ch + text;
        const token = /(?:[a-zA-Z][a-zA-Z0-9]*\($| mod $|Ans$)/.exec(text);
        const len = token ? token[0].length : 1;
        row.items.splice(i - len, len);
        this.caret.i -= len;
      } else if (slots(prev).every((s) => s.items.length === 0)) {
        row.items.splice(i - 1, 1);
        this.caret.i--;
      } else {
        // Step inside rather than destroy a whole fraction at once.
        const last = slots(prev).at(-1)!;
        this.caret = { row: last, i: last.items.length };
        return this.render();
      }
      return this.changed();
    }
    // At the start of a box.
    const owner = row.owner;
    if (!owner) return;
    const parent = row.parent!;
    const at = parent.items.indexOf(owner);
    const ss = slots(owner);
    if (ss.every((s) => s.items.length === 0)) {
      parent.items.splice(at, 1);
      this.caret = { row: parent, i: at };
      return this.changed();
    }
    if (owner.kind === 'frac' && row === owner.num) {
      // Undo the fraction: a/b becomes a ÷ b again.
      const out = [...owner.num.items, char('÷'), ...owner.den.items];
      parent.items.splice(at, 1, ...out);
      for (const n of out) adopt(n, parent);
      this.caret = { row: parent, i: at + owner.num.items.length };
      return this.changed();
    }
    this.left();
  }

  deleteForward(): void {
    const { row, i } = this.caret;
    const next = row.items[i];
    if (!next) return;
    if (next.kind === 'char' || slots(next).every((s) => s.items.length === 0)) {
      row.items.splice(i, 1);
      this.changed();
    }
  }

  // ── Moving ───────────────────────────────────────────────────────────────

  left(): void {
    const { row, i } = this.caret;
    if (i > 0) {
      const prev = row.items[i - 1]!;
      const last = slots(prev).at(-1);
      this.caret = last ? { row: last, i: last.items.length } : { row, i: i - 1 };
    } else if (row.owner) {
      const ss = slots(row.owner);
      const k = ss.indexOf(row);
      if (k > 0) this.caret = { row: ss[k - 1]!, i: ss[k - 1]!.items.length };
      else this.caret = { row: row.parent!, i: row.parent!.items.indexOf(row.owner) };
    }
    this.render();
  }

  right(): void {
    const { row, i } = this.caret;
    if (i < row.items.length) {
      const first = slots(row.items[i]!)[0];
      this.caret = first ? { row: first, i: 0 } : { row, i: i + 1 };
    } else if (row.owner) {
      const ss = slots(row.owner);
      const k = ss.indexOf(row);
      if (k < ss.length - 1) this.caret = { row: ss[k + 1]!, i: 0 };
      else this.caret = { row: row.parent!, i: row.parent!.items.indexOf(row.owner) + 1 };
    }
    this.render();
  }

  /** ↑/↓ between numerator and denominator. Returns false when not inside a fraction. */
  vertical(dir: 'up' | 'down'): boolean {
    for (let r: Row | null = this.caret.row; r?.owner; r = r.parent) {
      const o = r.owner;
      if (o.kind !== 'frac') continue;
      const target = dir === 'down' && r === o.num ? o.den : dir === 'up' && r === o.den ? o.num : null;
      if (target) {
        this.caret = { row: target, i: target.items.length };
        this.render();
        return true;
      }
    }
    return false;
  }

  /** Tab: jump out of the current box (exponent, denominator…). Returns false at the top level. */
  exitSlot(): boolean {
    const { row } = this.caret;
    if (!row.owner) return false;
    this.caret = { row: row.parent!, i: row.parent!.items.indexOf(row.owner) + 1 };
    this.render();
    return true;
  }

  home(): void { this.caret = { row: this.top, i: 0 }; this.render(); }
  end(): void { this.caret = { row: this.top, i: this.top.items.length }; this.render(); }

  private clickTo(e: PointerEvent): void {
    const target = e.target as Element;
    const ch = target.closest('.ch');
    let pos = ch && this.positions.get(ch);
    if (pos && ch) {
      const box = ch.getBoundingClientRect();
      if (e.clientX > box.left + box.width / 2) pos = { row: pos.row, i: pos.i + 1 };
    } else {
      const holder = target.closest('.row');
      const r = holder && this.positions.get(holder);
      pos = r ? { row: r.row, i: r.row.items.length } : { row: this.top, i: this.top.items.length };
    }
    this.caret = pos;
    this.render();
  }

  // ── Drawing ──────────────────────────────────────────────────────────────

  private changed(): void {
    this.render();
    this.onChange();
  }

  render(): void {
    const rowEl = this.drawRow(this.top, true);
    if (this.isEmpty()) {
      const ph = document.createElement('span');
      ph.className = 'placeholder';
      ph.textContent = '0';
      rowEl.append(ph);
    }
    this.el.replaceChildren(rowEl);
    this.el.querySelector('.caret')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private drawRow(row: Row, editable: boolean): HTMLElement {
    const el = document.createElement('span');
    el.className = 'row';
    if (editable) this.positions.set(el, { row, i: 0 });
    const caretHere = editable && this.caret.row === row;
    if (row.items.length === 0 && row.owner) {
      const slot = document.createElement('span');
      slot.className = 'slot';
      if (caretHere) slot.append(caretEl());
      el.append(slot);
      return el;
    }
    row.items.forEach((n, i) => {
      if (caretHere && this.caret.i === i) el.append(caretEl());
      const nodeEl = drawNode(n, (r) => this.drawRow(r, editable));
      // An exponent after a fraction or root sits above it, not halfway up.
      if (n.kind === 'sup' && i > 0 && row.items[i - 1]!.kind !== 'char') nodeEl.classList.add('tall');
      if (editable && n.kind === 'char') this.positions.set(nodeEl, { row, i });
      el.append(nodeEl);
    });
    if (caretHere && this.caret.i === row.items.length) el.append(caretEl());
    return el;
  }
}

function caretEl(): HTMLElement {
  const c = document.createElement('span');
  c.className = 'caret';
  return c;
}

function drawNode(n: Node, drawRow: (r: Row) => HTMLElement): Element {
  const el = document.createElement('span');
  switch (n.kind) {
    case 'char':
      el.className = /[a-zA-Z]/.test(n.ch) ? 'ch word' : n.ch === ' ' ? 'ch space' : 'ch';
      el.textContent = n.ch;
      break;
    case 'frac': {
      el.className = 'frac';
      const num = drawRow(n.num);
      const den = drawRow(n.den);
      num.classList.add('num');
      den.classList.add('den');
      el.append(num, den);
      break;
    }
    case 'sup':
      el.className = 'sup';
      el.append(drawRow(n.exp));
      break;
    case 'root': {
      el.className = 'root';
      if (n.index) {
        const idx = drawRow(n.index);
        idx.classList.add('root-index');
        el.append(idx);
      }
      // An SVG tick that stretches with the radicand, joined to the bar drawn over it.
      const sign = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      sign.setAttribute('class', 'root-sign');
      sign.setAttribute('viewBox', '0 0 10 20');
      sign.setAttribute('preserveAspectRatio', 'none');
      sign.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M0.5 12.5 L3 11 L6 19.3 L9.6 0.4 L10 0.4');
      sign.append(path);
      const body = drawRow(n.body);
      body.classList.add('root-body');
      el.append(sign, body);
      break;
    }
  }
  return el;
}

/** Draws a saved formula (history, previous line) without a cursor. */
export function renderStatic(doc: unknown, fallbackText: string): HTMLElement {
  const top = new Row();
  try {
    if (doc === undefined) throw new Error('no tree');
    top.items = deserializeRow(doc, top);
  } catch {
    top.items = [...fallbackText].map(char);
  }
  const draw = (r: Row): HTMLElement => {
    const el = document.createElement('span');
    el.className = 'row';
    if (r.items.length === 0 && r.owner) el.append(Object.assign(document.createElement('span'), { className: 'slot' }));
    r.items.forEach((n, i) => {
      const nodeEl = drawNode(n, draw);
      if (n.kind === 'sup' && i > 0 && r.items[i - 1]!.kind !== 'char') nodeEl.classList.add('tall');
      el.append(nodeEl);
    });
    return el;
  };
  const out = draw(top);
  out.classList.add('math');
  return out;
}

// ── Tree → engine text ─────────────────────────────────────────────────────

/** Brackets opened but not closed in this box (characters only, nested boxes count separately). */
function openParens(row: Row): number {
  let depth = 0;
  for (const n of row.items) {
    if (n.kind !== 'char') continue;
    if (n.ch === '(') depth++;
    else if (n.ch === ')') depth = Math.max(0, depth - 1);
  }
  return depth;
}

/** Each box is closed on its own, so a "(" left open in a numerator stays inside the numerator. */
function rowText(row: Row): string {
  if (row.owner && row.items.length === 0) throw new CalcError('Fill in the empty box');
  return row.items.map(nodeText).join('') + ')'.repeat(openParens(row));
}

function nodeText(n: Node): string {
  switch (n.kind) {
    case 'char': return n.ch;
    case 'frac': return `((${rowText(n.num)})/(${rowText(n.den)}))`;
    case 'sup': return `^(${rowText(n.exp)})`;
    case 'root': return n.index ? `root(${rowText(n.body)},${rowText(n.index)})` : `√(${rowText(n.body)})`;
  }
}

// ── Saving trees (history) ─────────────────────────────────────────────────
// Compact JSON: "7" for a character, {f:[num,den]}, {s:exp}, {r:body, i?:index}.

type SavedNode = string | { f: [SavedNode[], SavedNode[]] } | { s: SavedNode[] } | { r: SavedNode[]; i?: SavedNode[] };

function serializeRow(row: Row): SavedNode[] {
  return row.items.map((n): SavedNode => {
    switch (n.kind) {
      case 'char': return n.ch;
      case 'frac': return { f: [serializeRow(n.num), serializeRow(n.den)] };
      case 'sup': return { s: serializeRow(n.exp) };
      case 'root': return n.index ? { r: serializeRow(n.body), i: serializeRow(n.index) } : { r: serializeRow(n.body) };
    }
  });
}

function deserializeRow(data: unknown, row: Row): Node[] {
  if (!Array.isArray(data)) throw new Error('bad tree');
  return data.map((d): Node => {
    if (typeof d === 'string' && d.length === 1) return char(d);
    if (d && typeof d === 'object') {
      if ('f' in d && Array.isArray(d.f)) {
        const f = frac();
        f.num.items = deserializeRow(d.f[0], f.num);
        f.den.items = deserializeRow(d.f[1], f.den);
        adopt(f, row);
        return f;
      }
      if ('s' in d) {
        const s = sup();
        s.exp.items = deserializeRow(d.s, s.exp);
        adopt(s, row);
        return s;
      }
      if ('r' in d) {
        const r = root('i' in d ? '' : null);
        r.body.items = deserializeRow(d.r, r.body);
        if (r.index) r.index.items = deserializeRow((d as { i: unknown }).i, r.index);
        adopt(r, row);
        return r;
      }
    }
    throw new Error('bad tree');
  });
}
