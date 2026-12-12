import { describe, expect, it } from 'vitest';
import { evaluate, type EvalContext } from '../src/engine.ts';
import { hasUnknown, isEquation, solve } from '../src/solve.ts';

const deg: EvalContext = { angle: 'deg', ans: 0, memory: 0 };
const rad: EvalContext = { ...deg, angle: 'rad' };
const roots = (text: string, ctx = deg) => {
  const s = solve(text, ctx);
  if (s.kind !== 'roots') throw new Error(`expected roots, got ${s.kind}`);
  return s.roots;
};

describe('decimal comma', () => {
  it('reads 0,5 as 0.5 outside function brackets', () => {
    expect(evaluate('0,5×2', deg)).toBe(1);
    expect(evaluate('(1,25+0,75)', deg)).toBe(2);
    expect(evaluate('sqrt(2,25)', deg)).toBe(1.5);
  });
  it('keeps the comma as a separator inside function calls', () => {
    expect(evaluate('max(0,5)', deg)).toBe(5);
    expect(evaluate('log(8,2)', deg)).toBeCloseTo(3);
    expect(evaluate('nCr(5, 2)', deg)).toBe(10);
  });
});

describe('equations', () => {
  it('solves the example from the request', () => {
    expect(roots('x×0,5 + 8×0,5 = 5')).toEqual([2]);
    expect(roots('x*0,5 + 8*0,5 = 5')).toEqual([2]);
  });
  it('solves linear equations exactly, x on either side', () => {
    expect(roots('2x+1=7')).toEqual([3]);
    expect(roots('5 = 3 − x')).toEqual([-2]);
    expect(roots('x÷3 = 1')).toEqual([3]);
    expect(roots('0.1x = 0.3')).toEqual([3]);
    expect(roots('2(x+1) = x + 5')).toEqual([3]);
  });
  it('finds every root of non-linear equations', () => {
    expect(roots('x^(2) = 4')).toEqual([-2, 2]);
    expect(roots('x^(2) − 5x + 6 = 0')).toEqual([2, 3]);
    expect(roots('x^(3) = 27')).toEqual([3]);
    expect(roots('x^(2) = 0')).toEqual([0]);
    expect(roots('(x−1)^(2) = 0')).toEqual([1]);
    expect(roots('2^(x) = 1024')).toEqual([10]);
    expect(roots('sqrt(x) = 3')).toEqual([9]);
    expect(roots('ln(x) = 1')[0]).toBeCloseTo(Math.E, 10);
  });
  it('uses the angle mode', () => {
    expect(roots('sin(x) = 1', rad).some((r) => Math.abs(r - Math.PI / 2) < 1e-8)).toBe(true);
    expect(roots('cos(x) = 0.5').filter((r) => r > 0 && r < 90)).toEqual([60]);
  });
  it('ignores poles', () => {
    expect(roots('1÷x = 2')).toEqual([0.5]);
    expect(solve('1÷x = 0', deg).kind).toBe('none');
  });
  it('reports no solution or every x', () => {
    expect(solve('x + 1 = x + 2', deg).kind).toBe('none');
    expect(solve('x^(2) = −1', deg).kind).toBe('none');
    expect(solve('2x = x + x', deg).kind).toBe('all');
  });
  it('lists the roots closest to 0 when there are many', () => {
    const s = solve('sin(x) = 0', rad);
    expect(s.kind === 'roots' && s.more).toBe(true);
  });
  it('explains mistakes', () => {
    expect(() => solve('x = 1 = 2', deg)).toThrow(/one “=”/);
    expect(() => solve('2x + 1 =', deg)).toThrow(/both sides/);
    expect(() => solve('2 + 1 = 3', deg)).toThrow(/Use x/);
    expect(() => solve('x + foo = 3', deg)).toThrow(/Unknown name/);
    expect(() => evaluate('x + 1', deg)).toThrow(/unknown of an equation/);
  });
  it('detects equations and the unknown', () => {
    expect(isEquation('x = 2')).toBe(true);
    expect(isEquation('2 + 2')).toBe(false);
    expect(hasUnknown('2x + 1')).toBe(true);
    expect(hasUnknown('exp(2)')).toBe(false);
  });
});
