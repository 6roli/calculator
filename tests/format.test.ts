import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/engine.ts';
import { formatNumber, shiftPoint } from '../src/format.ts';

describe('moving the decimal point', () => {
  const right = (t: string) => shiftPoint(t, 'right');
  const left = (t: string) => shiftPoint(t, 'left');

  it('moves it three places and adjusts the exponent', () => {
    expect(right('0.0833333333333')).toBe('83.3333333333E−3');
    expect(right('83.3333333333E−3')).toBe('83333.3333333E−6');
    expect(left('1234')).toBe('1.234E3');
    expect(left(left('300000000'))).toBe('300E6');
    expect(right('5')).toBe('5000E−3');
    expect(left('−20')).toBe('−0.02E3');
  });
  it('goes back to the same text', () => {
    for (const t of ['0.0833333333333', '1234.5', '−7', '300000000', '0.5']) {
      expect(left(right(t))).toBe(t);
      expect(right(left(t))).toBe(t);
    }
  });
  it('lands on multiples of 3 from any exponent', () => {
    expect(right('1.5E20')).toBe('150E18');
    expect(left('1.5E20')).toBe('0.15E21');
    expect(right('5E−10')).toBe('500E−12');
    expect(left('5E−10')).toBe('0.5E−9');
  });
  it('stops instead of adding endless zeros, and ignores what is not a number', () => {
    for (const dir of ['left', 'right'] as const) {
      let t = '0.25';
      for (let i = 0; i < 20; i++) t = shiftPoint(t, dir);
      expect(t.length).toBeLessThan(20);
      expect(shiftPoint(t, dir)).toBe(t);
    }
    expect(right('0')).toBe('0');
    expect(right('±2')).toBe('±2');
  });
  it('never changes the value', () => {
    for (const v of [1 / 12, 123456.789, 1.6e-19, 3e8, -0.00042]) {
      for (const dir of ['left', 'right'] as const) {
        const t = shiftPoint(formatNumber(v), dir);
        const value = evaluate(t, { angle: 'deg', ans: 0, memory: 0 });
        expect(Math.abs(value / v - 1), t).toBeLessThan(1e-11);
      }
    }
  });
});
