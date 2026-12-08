import { describe, expect, it } from 'vitest';
import { CalcError, evaluate, type EvalContext } from '../src/engine.ts';
import { formatNumber, groupThousands } from '../src/format.ts';

const deg: EvalContext = { angle: 'deg', ans: 0, memory: 0 };
const rad: EvalContext = { ...deg, angle: 'rad' };
const calc = (text: string, ctx = deg) => evaluate(text, ctx);
const shown = (text: string, ctx = deg) => formatNumber(calc(text, ctx));

describe('arithmetic', () => {
  it('follows precedence', () => {
    expect(calc('2+3×4')).toBe(14);
    expect(calc('(2+3)×4')).toBe(20);
    expect(calc('10−4−3')).toBe(3);
    expect(calc('100÷10÷5')).toBe(2);
    expect(calc('2*3/4-1')).toBe(0.5);
  });
  it('handles powers right to left, below unary minus', () => {
    expect(calc('2^3^2')).toBe(512);
    expect(calc('−2^2')).toBe(-4);
    expect(calc('(−2)^2')).toBe(4);
    expect(calc('2^−1')).toBe(0.5);
  });
  it('multiplies implicitly', () => {
    expect(calc('2(3+4)')).toBe(14);
    expect(calc('(1+1)(2+2)')).toBe(8);
    expect(calc('2π')).toBeCloseTo(2 * Math.PI);
    expect(calc('3sin(30)')).toBeCloseTo(1.5);
  });
  it('hides floating-point noise when shown', () => {
    expect(shown('0.1+0.2')).toBe('0.3');
    expect(shown('1÷3')).toBe('0.333333333333');
  });
  it('reads scientific notation', () => {
    expect(calc('1.5E3')).toBe(1500);
    expect(calc('2E−3')).toBe(0.002);
  });
  it('closes missing brackets', () => {
    expect(calc('(2+3')).toBe(5);
    expect(calc('sqrt(16')).toBe(4);
  });
});

describe('postfix and modulo', () => {
  it('factorial and gamma', () => {
    expect(calc('5!')).toBe(120);
    expect(calc('0!')).toBe(1);
    expect(calc('3!!')).toBe(720);
    expect(calc('0.5!')).toBeCloseTo(Math.sqrt(Math.PI) / 2, 10);
  });
  it('percent', () => {
    expect(calc('50%')).toBe(0.5);
    expect(calc('200×15%')).toBe(30);
  });
  it('mod as operator and function', () => {
    expect(calc('7 mod 3')).toBe(1);
    expect(calc('−7 mod 3')).toBe(2);
    expect(calc('mod(10, 4)')).toBe(2);
  });
});

describe('trigonometry', () => {
  it('degrees are exact at right angles', () => {
    expect(calc('sin(30)')).toBeCloseTo(0.5, 15);
    expect(calc('sin(180)')).toBe(0);
    expect(calc('cos(90)')).toBe(0);
    expect(calc('tan(45)')).toBeCloseTo(1, 15);
    expect(calc('asin(1)')).toBe(90);
  });
  it('radians', () => {
    expect(calc('sin(π)', rad)).toBe(0);
    expect(calc('cos(π)', rad)).toBe(-1);
    expect(calc('atan(1)', rad)).toBeCloseTo(Math.PI / 4);
  });
  it('hyperbolic', () => {
    expect(calc('sinh(0)')).toBe(0);
    expect(calc('cosh(0)')).toBe(1);
    expect(calc('atanh(0)')).toBe(0);
  });
  it('rejects tan(90°) and out-of-range inverses', () => {
    expect(() => calc('tan(90)')).toThrow(CalcError);
    expect(() => calc('asin(2)')).toThrow(/between −1 and 1/);
  });
});

describe('functions', () => {
  it('logs and exponentials', () => {
    expect(calc('log(1000)')).toBe(3);
    expect(calc('log(8, 2)')).toBeCloseTo(3, 15);
    expect(calc('ln(e)')).toBe(1);
    expect(calc('log2(1024)')).toBe(10);
    expect(calc('exp(0)')).toBe(1);
    expect(calc('e^(2)')).toBeCloseTo(Math.E ** 2);
  });
  it('roots', () => {
    expect(calc('√16')).toBe(4);
    expect(calc('√(9)+1')).toBe(4);
    expect(calc('∛(−27)')).toBe(-3);
    expect(calc('root(32, 5)')).toBeCloseTo(2, 15);
    expect(calc('root(−8, 3)')).toBeCloseTo(-2, 15);
    expect(calc('(−8)^(1÷3)')).toBeCloseTo(-2, 15);
  });
  it('combinatorics', () => {
    expect(calc('nCr(5, 2)')).toBe(10);
    expect(calc('nPr(5, 2)')).toBe(20);
    expect(calc('ncr(52, 5)')).toBe(2598960);
    expect(calc('gcd(12, 18)')).toBe(6);
    expect(calc('lcm(4, 6)')).toBe(12);
  });
  it('misc', () => {
    expect(calc('abs(−3)')).toBe(3);
    expect(calc('floor(2.7)+ceil(2.1)+round(2.5)')).toBe(8);
    expect(calc('max(1, 9, 4)')).toBe(9);
  });
});

describe('Ans and memory', () => {
  it('uses the given values', () => {
    const ctx: EvalContext = { angle: 'deg', ans: 7, memory: 3 };
    expect(calc('Ans×2', ctx)).toBe(14);
    expect(calc('M+Ans', ctx)).toBe(10);
    expect(calc('2Ans', ctx)).toBe(14);
  });
});

describe('errors', () => {
  it.each([
    ['1÷0', /divide by zero/],
    ['', /Nothing/],
    ['2+', /incomplete/],
    ['×2', /Cannot start/],
    ['foo(2)', /Unknown name/],
    ['2)', /Unmatched/],
    ['1.2.3', /decimal/],
    ['√(−4)', /negative/],
    ['ln(0)', /Logarithm/],
    ['(−3)!', /negative/],
    ['171!', /too large/],
    ['nCr(5)', /takes 2/],
    ['sin', /needs “\(”/],
  ])('%s', (text, message) => {
    expect(() => calc(text)).toThrow(message);
  });
});

describe('formatting', () => {
  it('uses E notation for very large and small numbers', () => {
    expect(formatNumber(1.5e20)).toBe('1.5E20');
    expect(formatNumber(-2.5e-12)).toBe('−2.5E−12');
    expect(formatNumber(123456789)).toBe('123456789');
    expect(formatNumber(-0)).toBe('0');
  });
  it('formatted results can be evaluated again', () => {
    for (const v of [1.5e20, -2.5e-12, 1 / 3, -42]) {
      expect(calc(formatNumber(v))).toBeCloseTo(v, 10);
    }
  });
  it('groups thousands', () => {
    expect(groupThousands('1234567.891')).toBe('1 234 567.891');
    expect(groupThousands('1E20')).toBe('1E20');
  });
});
