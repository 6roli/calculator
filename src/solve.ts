/**
 * Solves an equation in one unknown, x: "x*0,5 + 8*0,5 = 5" → x = 2.
 *
 * Both sides are evaluated by the normal engine with a value for x, so every function works
 * in an equation too. The equation becomes f(x) = left − right, and we look for f(x) = 0:
 *   1. Linear (a·x + b): checked at a few points, then solved exactly: x = −b / a.
 *   2. Periodic (trigonometry): one period is searched, and the answer is the general solution:
 *      cos(x) = 0.5 → x = ±60 + 360k, not a long list of repeated values.
 *   3. Anything else: f is sampled from −10⁸ to 10⁸ (densely near 0). Each sign change is
 *      narrowed down by bisection; each dip of |f| that touches 0 (x² = 0) by a ternary search.
 *      Sign changes caused by a pole (1/x) are thrown away because f does not get near 0 there.
 * Found roots are tidied to the shortest decimal that is just as good (1.9999999999 → 2).
 */
import { CalcError, evaluate, tokenize, type EvalContext } from './engine.ts';
import { formatNumber } from './format.ts';

/** The solutions repeat every `value`; `pi` is true when that is a multiple of π (radians). */
export interface Period { value: number; pi: boolean }

export type Solution =
  | { kind: 'roots'; roots: number[]; /** More roots exist than are listed. */ more: boolean;
      /** Set when the roots repeat for ever: `roots` then has only those of one period, around 0. */
      period?: Period }
  | { kind: 'all' }
  | { kind: 'none' };

const MAX_ROOTS = 8;

/** True when the formula is an equation (has an "=") rather than a calculation. */
export function isEquation(text: string): boolean {
  return text.includes('=');
}

/** True when the formula uses the unknown x. */
export function hasUnknown(text: string): boolean {
  try {
    return tokenize(text.replace(/=/g, ' ')).some((t) => t.type === 'ident' && t.name.toLowerCase() === 'x');
  } catch {
    return false;
  }
}

export function solve(text: string, ctx: EvalContext): Solution {
  const sides = text.split('=');
  if (sides.length !== 2) throw new CalcError('An equation has one “=”');
  const [left, right] = sides.map((s) => s.trim()) as [string, string];
  if (!left || !right) throw new CalcError('Write something on both sides of “=”');
  if (!hasUnknown(text)) throw new CalcError('Use x for the unknown: 2x + 1 = 7');

  const exact = (x: number) => evaluate(left, { ...ctx, x }) - evaluate(right, { ...ctx, x });
  const f = (x: number) => {
    try { return exact(x); } catch { return NaN; }
  };

  // If the equation fails everywhere it is a typing mistake: show the engine's message.
  const probes = [0, 1, 2, -1, 0.5, 10, -7.3, 100];
  if (probes.every((p) => Number.isNaN(f(p)))) exact(probes[0]!);

  return linear(f) ?? periodic(f, ctx) ?? search(f);
}

// ── Periodic equations ─────────────────────────────────────────────────────

/** Periods tried, as fractions of a full turn, shortest first: cos(3x) → 1/3, sin(x/2) → 2. */
const TURNS = [1 / 12, 1 / 10, 1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3, 1 / 2, 1, 3 / 2, 2, 3, 4, 5, 6, 8, 10, 12];

function findPeriod(f: (x: number) => number, ctx: EvalContext): Period | undefined {
  const candidates: Period[] = ctx.angle === 'deg'
    ? TURNS.map((t) => ({ value: 360 * t, pi: false }))
    : [
        ...TURNS.map((t) => ({ value: 2 * Math.PI * t, pi: true })),
        ...TURNS.map((t) => ({ value: 2 * t, pi: false })), // sin(πx)
      ];
  return candidates.find(({ value: p }) => {
    let checked = 0;
    for (let i = -12; i <= 12; i++) {
      // Irregular points, both close to 0 and spread over the period.
      for (const x of [i * 0.2718 + 0.0577, (i * p) / 11.3 + 0.0131]) {
        const [a, b] = [f(x), f(x + p)];
        if (Number.isNaN(a) !== Number.isNaN(b)) return false;
        if (Number.isNaN(a)) continue;
        if (Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), a * a)) return false;
        checked++;
      }
    }
    return checked >= 20;
  });
}

function periodic(f: (x: number) => number, ctx: EvalContext): Solution | undefined {
  const period = findPeriod(f, ctx);
  if (!period) return undefined;
  const p = period.value;
  const steps = 4000;
  // A little more than one period, so a root at the very edge is not missed.
  const xs = Array.from({ length: steps + 41 }, (_, i) => ((i - 20) / steps - 0.5) * p);
  const inside = scan(f, xs)
    .map((r) => (r <= -p / 2 + 1e-7 * p ? r + p : r > p / 2 + 1e-7 * p ? r - p : r))
    .map((r) => (period.pi ? snapToPi(f, r) : r));
  const roots = unique(inside);
  if (roots.length === 0) return { kind: 'none' };

  // Evenly spaced roots are one family: sin x = 0 → 180k, not "0 + 360k; 180 + 360k".
  const gap = p / roots.length;
  if (roots.length > 1 && roots.every((r, i) => i === 0 || Math.abs(r - roots[i - 1]! - gap) < 1e-6 * p)) {
    const first = roots.find((r) => r > -1e-9 * p)!;
    return { kind: 'roots', roots: [first], more: false, period: { value: gap, pi: period.pi } };
  }
  return roots.length > MAX_ROOTS ? undefined : { kind: 'roots', roots, more: false, period };
}

/** r as a fraction of π with a small denominator, or undefined. */
function piFraction(r: number): [number, number] | undefined {
  for (let d = 1; d <= 60; d++) {
    const n = Math.round((r / Math.PI) * d);
    if (Math.abs((n * Math.PI) / d - r) < 1e-8) return [n, d];
  }
  return undefined;
}

function snapToPi(f: (x: number) => number, r: number): number {
  const q = piFraction(r);
  if (!q) return r;
  const exact = (q[0] * Math.PI) / q[1];
  return Math.abs(f(exact)) <= Math.max(1e-12, Math.abs(f(r))) ? exact : r;
}

// ── Solutions as text ──────────────────────────────────────────────────────

/** "2π/3", "π", "−π/2" or undefined when r is not a simple fraction of π. */
function piText(r: number): string | undefined {
  const q = piFraction(r);
  if (!q || q[0] === 0) return undefined;
  const n = Math.abs(q[0]);
  return `${r < 0 ? '−' : ''}${n === 1 ? '' : n}π${q[1] === 1 ? '' : `/${q[1]}`}`;
}

/**
 * The solution as shown after "x =": "2", "±2", "2; 3", "±1.35495 + 2πk".
 * Several or repeating values are shortened to 6 digits; the full value stays in Ans.
 */
export function solutionText(sol: Extract<Solution, { kind: 'roots' }>): string {
  const { roots, period, more } = sol;
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a));
  const items: { value: number; both: boolean }[] = [];
  for (const r of [...roots].sort((a, b) => Math.abs(a) - Math.abs(b) || b - a)) {
    const twin = items.find((i) => r !== 0 && near(i.value, -r));
    if (twin) { twin.both = true; twin.value = Math.abs(r); }
    else items.push({ value: r, both: false });
  }
  if (!items.some((i) => i.both)) items.sort((a, b) => a.value - b.value);

  const short = period !== undefined || items.length > 1;
  const num = (v: number) =>
    (period?.pi ? piText(v) : undefined) ?? formatNumber(short ? Number(v.toPrecision(6)) : v);
  const texts = items.map((i) => (i.both ? '±' : '') + num(i.value));
  if (!period) return texts.join('; ') + (more ? '; …' : '');

  const size = (period.pi ? piText(period.value) : undefined) ?? formatNumber(period.value);
  const every = size.includes('/') ? `(${size})k` : `${size === '1' ? '' : size}k`;
  if (texts.length === 1 && texts[0] === '0') return every;
  return texts.length <= 2
    ? texts.map((t) => `${t} + ${every}`).join('; ')
    : `${texts.join('; ')} (+ ${every})`;
}

/** The value kept in Ans: the smallest solution ≥ 0, or the one closest to 0. */
export function mainRoot(roots: number[]): number {
  return roots.find((r) => r >= 0) ?? roots.at(-1)!;
}

// ── General search ─────────────────────────────────────────────────────────

/** Exact answer when f(x) = a·x + b, else undefined. */
function linear(f: (x: number) => number): Solution | undefined {
  const b = f(0);
  const a = f(1) - b;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  for (const t of [2, -3, 0.5, 10, -7.3, 1000]) {
    const expected = a * t + b;
    const got = f(t);
    if (!(Math.abs(got - expected) <= 1e-9 * Math.max(1, Math.abs(got), Math.abs(b), Math.abs(a * t)))) {
      return undefined;
    }
  }
  if (Math.abs(a) <= 1e-12 * Math.max(1, Math.abs(b))) {
    return Math.abs(b) <= 1e-12 ? { kind: 'all' } : { kind: 'none' };
  }
  return { kind: 'roots', roots: [tidy(f, -b / a)], more: false };
}

/** Sample points: every 0.05 between −100 and 100, then growing steps out to ±10⁸. */
function grid(): number[] {
  const xs: number[] = [];
  for (let i = -2000; i <= 2000; i++) xs.push(i / 20);
  for (let k = 1; k <= 300; k++) {
    const x = 100 * 10 ** (6 * k / 300);
    xs.push(x, -x);
  }
  return xs.sort((a, b) => a - b);
}

/** Every root of f between the sample points xs. */
function scan(f: (x: number) => number, xs: number[]): number[] {
  const ys = xs.map(f);
  const found: number[] = [];

  for (let i = 0; i + 1 < xs.length; i++) {
    const [a, b, fa, fb] = [xs[i]!, xs[i + 1]!, ys[i]!, ys[i + 1]!];
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (fa === 0) { found.push(a); continue; }
    if (fa * fb < 0) {
      const r = bisect(f, a, b, fa);
      // Near a pole f flips sign but grows huge instead of reaching 0.
      if (Math.abs(f(r)) <= 1e-6 * Math.max(1, Math.abs(fa), Math.abs(fb))) found.push(r);
    } else if (i > 0) {
      // |f| dips towards 0 without crossing: a double root like x² = 0.
      const fp = ys[i - 1]!;
      if (Number.isFinite(fp) && Math.abs(fa) < Math.abs(fp) && Math.abs(fa) < Math.abs(fb) && fp * fa > 0 && fa * fb > 0) {
        const r = dip(f, xs[i - 1]!, b);
        if (Math.abs(f(r)) <= 1e-12 * Math.max(1, Math.abs(fp), Math.abs(fb))) found.push(r);
      }
    }
  }
  const last = ys.at(-1)!;
  if (last === 0) found.push(xs.at(-1)!);
  return found.map((r) => tidy(f, r));
}

/** Sorted, without repeats. */
function unique(found: number[]): number[] {
  const roots: number[] = [];
  for (const r of [...found].sort((a, b) => a - b)) {
    const prev = roots.at(-1);
    if (prev === undefined || Math.abs(r - prev) > 1e-7 * Math.max(1, Math.abs(r))) roots.push(r);
  }
  return roots;
}

function search(f: (x: number) => number): Solution {
  const roots = unique(scan(f, grid()));
  if (roots.length === 0) return { kind: 'none' };
  // With many roots, keep the ones nearest to 0.
  const shown = [...roots].sort((a, b) => Math.abs(a) - Math.abs(b)).slice(0, MAX_ROOTS).sort((a, b) => a - b);
  return { kind: 'roots', roots: shown, more: roots.length > MAX_ROOTS };
}

function bisect(f: (x: number) => number, a: number, b: number, fa: number): number {
  for (let i = 0; i < 200; i++) {
    const m = (a + b) / 2;
    if (m === a || m === b) break;
    const fm = f(m);
    if (fm === 0) return m;
    if (Number.isNaN(fm)) break;
    if (fa * fm < 0) b = m;
    else { a = m; fa = fm; }
  }
  return (a + b) / 2;
}

/**
 * The lowest point of |f| between a and b. Near a double root f itself is flat (f ≈ d²), so
 * comparing values stops at about 1e−8; following the slope's sign gets much closer.
 */
function dip(f: (x: number) => number, a: number, b: number): number {
  for (let i = 0; i < 200; i++) {
    const m = (a + b) / 2;
    if (m === a || m === b) break;
    const h = Math.max(1e-5 * Math.max(1, Math.abs(m)), (b - a) / 4);
    if (Math.abs(f(m + h)) < Math.abs(f(m - h))) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/** The shortest decimal near r that fits the equation at least as well: 1.9999999999 → 2. */
function tidy(f: (x: number) => number, r: number): number {
  const err = Math.abs(f(r));
  for (let digits = 0; digits <= 12; digits++) {
    const c = Number(r.toFixed(digits));
    const ce = Math.abs(f(c));
    // Good enough: no worse than r, or (at a flat double root, where f is ~0 all around)
    // a hair away from r with f still at rounding-noise level.
    const near = Math.abs(c - r) <= 1e-9 * Math.max(1, Math.abs(r));
    if (ce <= err || (near && ce <= 1e-15 * Math.max(1, Math.abs(c)))) return c === 0 ? 0 : c;
  }
  return r;
}
