/**
 * The calculator's maths engine: it turns the text on the display into a number.
 *
 * It never uses JavaScript's eval. The text goes through three small steps:
 *   1. tokenize  — "2sin(30)+1" becomes [2] [sin] [(] [30] [)] [+] [1]
 *   2. parse     — a recursive-descent parser that follows the usual precedence rules
 *   3. evaluate  — done while parsing, so there is no separate syntax tree
 *
 * Precedence, from loosest to tightest:
 *   + −                       (left to right)
 *   × ÷ mod, implicit ×       (left to right: "2π" and "3(4)" are products)
 *   unary − +                 (so −2^2 = −4, as on paper)
 *   ^                         (right to left: 2^3^2 = 2^9)
 *   postfix ! %               (5! = 120, 50% = 0.5)
 */

export type AngleMode = 'deg' | 'rad';

export interface EvalContext {
  angle: AngleMode;
  /** Value of the last result, used by "Ans". */
  ans: number;
  /** Memory register, used by "M". */
  memory: number;
  /** Value of the unknown "x", set only while solving an equation (see solve.ts). */
  x?: number;
}

/** Thrown for any input the calculator cannot compute. The message is shown to the user. */
export class CalcError extends Error {
  override name = 'CalcError';
}

// ── 1. Tokens ──────────────────────────────────────────────────────────────

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string };

/** Pretty symbols the display uses, mapped to their plain meaning. */
const SYMBOLS: Record<string, string> = {
  '×': '*', '·': '*', '*': '*',
  '÷': '/', '/': '/',
  '−': '-', '-': '-', '+': '+',
  '^': '^', '!': '!', '%': '%',
  '(': '(', ')': ')', ',': ',',
  '√': '√', '∛': '∛',
};

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) { i++; continue; }

    // Numbers: 12, 3.5, .5, 1.2E-3 (the capital E is the "×10^" of scientific notation).
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)(E[+−-]?\d+)?/.exec(text.slice(i));
      if (!m) throw new CalcError('Misplaced decimal point');
      const literal = m[0].replace('−', '-');
      if (text[i + m[0].length] === '.') throw new CalcError('Too many decimal points');
      tokens.push({ type: 'num', value: Number(literal) });
      i += m[0].length;
      continue;
    }

    // Names: functions (sin, log…) and constants (pi, e, Ans, M). π is a name too.
    if (/[a-zA-Zπ]/.test(ch)) {
      const m = /^(π|[a-zA-Z][a-zA-Z0-9]*)/.exec(text.slice(i))!;
      tokens.push({ type: 'ident', name: m[0] });
      i += m[0].length;
      continue;
    }

    const op = SYMBOLS[ch];
    if (!op) throw new CalcError(`Unknown symbol “${ch}”`);
    tokens.push({ type: 'op', op });
    i++;
  }
  return tokens;
}

// ── 2. Functions and constants ─────────────────────────────────────────────

const RAD_PER_DEG = Math.PI / 180;
/** Values this close to zero come from floating-point noise, e.g. sin(π) = 1.2e−16. */
const NOISE = 1e-14;

function toRad(x: number, ctx: EvalContext): number {
  return ctx.angle === 'deg' ? x * RAD_PER_DEG : x;
}
function fromRad(x: number, ctx: EvalContext): number {
  return ctx.angle === 'deg' ? x / RAD_PER_DEG : x;
}
function clean(x: number): number {
  return Math.abs(x) < NOISE ? 0 : x;
}

/** Sine and cosine that are exact at multiples of 90° (sin 180° = 0, cos 90° = 0). */
function sinCos(x: number, ctx: EvalContext): { sin: number; cos: number } {
  if (ctx.angle === 'deg') {
    const d = ((x % 360) + 360) % 360;
    if (d === 0) return { sin: 0, cos: 1 };
    if (d === 90) return { sin: 1, cos: 0 };
    if (d === 180) return { sin: 0, cos: -1 };
    if (d === 270) return { sin: -1, cos: 0 };
  }
  const r = toRad(x, ctx);
  return { sin: clean(Math.sin(r)), cos: clean(Math.cos(r)) };
}

function requireInteger(x: number, what: string): number {
  if (!Number.isInteger(x) || x < 0) throw new CalcError(`${what} needs a whole number ≥ 0`);
  return x;
}

/** Gamma function (Lanczos approximation), so 0.5! and 2.5! work too. */
function gamma(z: number): number {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  z -= 1;
  let x = c[0]!;
  for (let i = 1; i < g + 2; i++) x += c[i]! / (z + i);
  const t = z + g + 0.5;
  return Math.sqrt(2 * Math.PI) * t ** (z + 0.5) * Math.exp(-t) * x;
}

export function factorial(n: number): number {
  if (Number.isInteger(n)) {
    if (n < 0) throw new CalcError('Factorial of a negative integer is undefined');
    if (n > 170) throw new CalcError('Result is too large');
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  }
  return gamma(n + 1);
}

function combinations(n: number, r: number): number {
  requireInteger(n, 'nCr');
  requireInteger(r, 'nCr');
  if (r > n) return 0;
  r = Math.min(r, n - r);
  let result = 1;
  for (let i = 1; i <= r; i++) result = (result * (n - r + i)) / i;
  return Math.round(result);
}

function permutations(n: number, r: number): number {
  requireInteger(n, 'nPr');
  requireInteger(r, 'nPr');
  if (r > n) return 0;
  let result = 1;
  for (let i = 0; i < r; i++) result *= n - i;
  return result;
}

function gcd(a: number, b: number): number {
  requireInteger(Math.abs(a), 'gcd');
  requireInteger(Math.abs(b), 'gcd');
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

function nthRoot(x: number, n: number): number {
  if (n === 0) throw new CalcError('The 0th root is undefined');
  // Odd roots of negative numbers are real: ∛(−8) = −2.
  if (x < 0 && Number.isInteger(n) && Math.abs(n) % 2 === 1) return -((-x) ** (1 / n));
  if (x < 0) throw new CalcError('Even root of a negative number');
  return x ** (1 / n);
}

function domain(ok: boolean, message: string): void {
  if (!ok) throw new CalcError(message);
}

interface FnDef {
  /** Allowed argument counts. */
  arity: number[];
  fn: (args: number[], ctx: EvalContext) => number;
}

const one = (fn: (x: number, ctx: EvalContext) => number): FnDef => ({
  arity: [1],
  fn: ([x], ctx) => fn(x!, ctx),
});
const two = (fn: (a: number, b: number) => number): FnDef => ({
  arity: [2],
  fn: ([a, b]) => fn(a!, b!),
});

/** Every function the calculator understands. Names are matched case-insensitively. */
export const FUNCTIONS: Record<string, FnDef> = {
  sin: one((x, c) => sinCos(x, c).sin),
  cos: one((x, c) => sinCos(x, c).cos),
  tan: one((x, c) => {
    const { sin, cos } = sinCos(x, c);
    domain(cos !== 0, 'tan is undefined at this angle');
    return clean(sin / cos);
  }),
  asin: one((x, c) => { domain(x >= -1 && x <= 1, 'asin needs a value between −1 and 1'); return fromRad(Math.asin(x), c); }),
  acos: one((x, c) => { domain(x >= -1 && x <= 1, 'acos needs a value between −1 and 1'); return fromRad(Math.acos(x), c); }),
  atan: one((x, c) => fromRad(Math.atan(x), c)),
  sinh: one(Math.sinh),
  cosh: one(Math.cosh),
  tanh: one(Math.tanh),
  asinh: one(Math.asinh),
  acosh: one((x) => { domain(x >= 1, 'acosh needs a value ≥ 1'); return Math.acosh(x); }),
  atanh: one((x) => { domain(x > -1 && x < 1, 'atanh needs a value between −1 and 1'); return Math.atanh(x); }),
  ln: one((x) => { domain(x > 0, 'Logarithm of a number ≤ 0'); return Math.log(x); }),
  log: {
    // log(x) is base 10; log(x, b) is base b.
    arity: [1, 2],
    fn: ([x, b]) => {
      domain(x! > 0, 'Logarithm of a number ≤ 0');
      if (b === undefined) return Math.log10(x!);
      domain(b > 0 && b !== 1, 'Logarithm base must be > 0 and ≠ 1');
      return Math.log(x!) / Math.log(b);
    },
  },
  log2: one((x) => { domain(x > 0, 'Logarithm of a number ≤ 0'); return Math.log2(x); }),
  exp: one(Math.exp),
  sqrt: one((x) => nthRoot(x, 2)),
  cbrt: one(Math.cbrt),
  root: two((x, n) => nthRoot(x, n)),
  abs: one(Math.abs),
  floor: one(Math.floor),
  ceil: one(Math.ceil),
  round: one(Math.round),
  sign: one(Math.sign),
  ncr: two(combinations),
  npr: two(permutations),
  gcd: two(gcd),
  lcm: two((a, b) => (a === 0 || b === 0 ? 0 : Math.abs(a * b) / gcd(a, b))),
  mod: two((a, b) => { domain(b !== 0, 'Cannot divide by zero'); return a - b * Math.floor(a / b); }),
  min: { arity: [2, 3, 4, 5, 6, 7, 8], fn: (a) => Math.min(...a) },
  max: { arity: [2, 3, 4, 5, 6, 7, 8], fn: (a) => Math.max(...a) },
};

function constant(name: string, ctx: EvalContext): number | undefined {
  switch (name) {
    case 'pi': case 'π': return Math.PI;
    case 'e': return Math.E;
    case 'ans': return ctx.ans;
    case 'm': return ctx.memory;
    case 'x':
      if (ctx.x === undefined) throw new CalcError('x is the unknown of an equation: x + 2 = 5');
      return ctx.x;
    default: return undefined;
  }
}

// ── 3. Parser + evaluator ──────────────────────────────────────────────────

class Parser {
  private pos = 0;
  private readonly tokens: Token[];
  private readonly ctx: EvalContext;
  constructor(tokens: Token[], ctx: EvalContext) {
    this.tokens = tokens;
    this.ctx = ctx;
  }

  run(): number {
    if (this.tokens.length === 0) throw new CalcError('Nothing to calculate');
    const value = this.expression();
    const extra = this.peek();
    if (extra) throw new CalcError(extra.type === 'op' && extra.op === ')' ? 'Unmatched “)”' : 'Syntax error');
    return value;
  }

  private peek(): Token | undefined { return this.tokens[this.pos]; }
  private isOp(op: string, t = this.peek()): boolean { return t?.type === 'op' && t.op === op; }
  private isWord(word: string, t = this.peek()): boolean { return t?.type === 'ident' && t.name.toLowerCase() === word; }
  private expectClose(): void {
    if (!this.isOp(')')) throw new CalcError('Missing “)”');
    this.pos++;
  }

  // expression := term (("+" | "-") term)*
  private expression(): number {
    let value = this.term();
    for (;;) {
      if (this.isOp('+')) { this.pos++; value += this.term(); }
      else if (this.isOp('-')) { this.pos++; value -= this.term(); }
      else return value;
    }
  }

  // term := unary (("*" | "/" | "mod") unary | <implicit ×> power)*
  private term(): number {
    let value = this.unary();
    for (;;) {
      if (this.isOp('*')) { this.pos++; value *= this.unary(); }
      else if (this.isOp('/')) {
        this.pos++;
        const d = this.unary();
        if (d === 0) throw new CalcError('Cannot divide by zero');
        value /= d;
      } else if (this.isWord('mod') && !this.isOp('(', this.tokens[this.pos + 1])) {
        this.pos++;
        value = FUNCTIONS.mod!.fn([value, this.unary()], this.ctx);
      } else if (this.startsOperand()) {
        value *= this.power();
      } else return value;
    }
  }

  /** True when the next token can begin a number, so "2π" or ")(" means multiply. */
  private startsOperand(): boolean {
    const t = this.peek();
    if (!t) return false;
    if (t.type === 'num' || t.type === 'ident') return true;
    return t.op === '(' || t.op === '√' || t.op === '∛';
  }

  // unary := ("-" | "+") unary | power
  private unary(): number {
    if (this.isOp('-')) { this.pos++; return -this.unary(); }
    if (this.isOp('+')) { this.pos++; return this.unary(); }
    return this.power();
  }

  // power := postfix ("^" unary)?        — right-associative through unary → power
  private power(): number {
    const base = this.postfix();
    if (!this.isOp('^')) return base;
    this.pos++;
    const exponent = this.unary();
    if (base === 0 && exponent < 0) throw new CalcError('Cannot divide by zero');
    if (base < 0 && !Number.isInteger(exponent)) {
      // (−8)^(1/3): use the real odd root when the exponent is 1/odd.
      const inv = 1 / exponent;
      if (Math.abs(inv - Math.round(inv)) < 1e-12) return nthRoot(base, Math.round(inv));
      throw new CalcError('Not a real number');
    }
    return base ** exponent;
  }

  // postfix := primary ("!" | "%")*
  private postfix(): number {
    let value = this.primary();
    for (;;) {
      if (this.isOp('!')) { this.pos++; value = factorial(value); }
      else if (this.isOp('%')) { this.pos++; value /= 100; }
      else return value;
    }
  }

  private primary(): number {
    const t = this.peek();
    if (!t) throw new CalcError('Expression is incomplete');
    this.pos++;

    if (t.type === 'num') return t.value;

    if (t.type === 'op') {
      if (t.op === '(') {
        const value = this.expression();
        this.expectClose();
        return value;
      }
      if (t.op === '√') return nthRoot(this.radicand(), 2);
      if (t.op === '∛') return Math.cbrt(this.radicand());
      throw new CalcError(this.pos === 1 ? `Cannot start with “${t.op === '*' ? '×' : t.op === '/' ? '÷' : t.op}”` : 'Syntax error');
    }

    const name = t.name.toLowerCase();
    const fn = FUNCTIONS[name];
    if (fn && this.isOp('(')) {
      this.pos++;
      const args = [this.expression()];
      while (this.isOp(',')) { this.pos++; args.push(this.expression()); }
      this.expectClose();
      if (!fn.arity.includes(args.length)) {
        const n = fn.arity[0]!;
        throw new CalcError(`${t.name} takes ${n} value${n === 1 ? '' : 's'}`);
      }
      return fn.fn(args, this.ctx);
    }
    const c = constant(name, this.ctx);
    if (c !== undefined) return c;
    if (fn) throw new CalcError(`${t.name} needs “(”`);
    throw new CalcError(`Unknown name “${t.name}”`);
  }

  /** √9, √(9), √2π: the root symbol binds like a function to the next factor. */
  private radicand(): number {
    return this.postfix();
  }
}

/** Adds the ")" the user left open, so "sin(30" works like "sin(30)". */
export function closeParens(text: string): string {
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
  }
  return text + ')'.repeat(depth);
}

/**
 * Reads a comma between digits as a decimal comma ("0,5" = 0.5), as written in Spanish,
 * except inside the brackets of a function that takes several values, where it still separates
 * them: max(0,5) = 5.
 */
export function decimalCommas(text: string): string {
  let out = '';
  /** One entry per open bracket: true when it belongs to a function that takes several values, like log( or max(. */
  const brackets: boolean[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '(') {
      const name = /([a-zA-Z][a-zA-Z0-9]*)\s*$/.exec(out)?.[1]?.toLowerCase();
      // Only functions that take several values use the comma as a separator: sqrt(2,25) = 1.5.
      brackets.push(name !== undefined && (FUNCTIONS[name]?.arity.some((n) => n > 1) ?? false));
    } else if (ch === ')') {
      brackets.pop();
    } else if (ch === ',' && !brackets.at(-1) && /(^|[^\d.])\d+$/.test(out) && /\d/.test(text[i + 1] ?? '')) {
      out += '.';
      continue;
    }
    out += ch;
  }
  return out;
}

/** Calculates the expression. Throws CalcError with a readable message if it cannot. */
export function evaluate(text: string, ctx: EvalContext): number {
  const value = new Parser(tokenize(closeParens(decimalCommas(text))), ctx).run();
  if (Number.isNaN(value)) throw new CalcError('Not a real number');
  if (!Number.isFinite(value)) throw new CalcError('Result is too large');
  return value;
}
