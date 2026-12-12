/**
 * Solves an equation in one unknown, x: "x*0,5 + 8*0,5 = 5" → x = 2.
 *
 * Both sides are evaluated by the normal engine with a value for x, so every function works
 * in an equation too. The equation becomes f(x) = left − right, and we look for f(x) = 0:
 *   1. Linear (a·x + b): checked at a few points, then solved exactly: x = −b / a.
 *   2. Anything else: f is sampled from −10⁸ to 10⁸ (densely near 0). Each sign change is
 *      narrowed down by bisection; each dip of |f| that touches 0 (x² = 0) by a ternary search.
 *      Sign changes caused by a pole (1/x) are thrown away because f does not get near 0 there.
 * Found roots are tidied to the shortest decimal that is just as good (1.9999999999 → 2).
 */
import { CalcError, evaluate, tokenize, type EvalContext } from './engine.ts';

export type Solution =
  | { kind: 'roots'; roots: number[]; /** More roots exist than are listed. */ more: boolean }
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

  return linear(f) ?? search(f);
}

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

function search(f: (x: number) => number): Solution {
  const xs = grid();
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

  const roots: number[] = [];
  for (const r of found.map((r) => tidy(f, r)).sort((a, b) => a - b)) {
    const prev = roots.at(-1);
    if (prev === undefined || Math.abs(r - prev) > 1e-7 * Math.max(1, Math.abs(r))) roots.push(r);
  }
  if (roots.length === 0) return { kind: 'none' };
  // With many roots (sin x = 0 has infinitely many), keep the ones nearest to 0.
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
