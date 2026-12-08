// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { evaluate } from '../src/engine.ts';
import { MathEditor } from '../src/editor.ts';

let ed: MathEditor;
beforeEach(() => {
  ed = new MathEditor(document.createElement('div'));
});

const value = () => evaluate(ed.toText(), { angle: 'deg', ans: 0, memory: 0 });
const type = (keys: string) => ed.typeText(keys);

describe('fractions', () => {
  it('an operator after a plain denominator continues outside: 3/4 + 1/4', () => {
    type('3//4+1//4');
    expect(ed.serialize()).toEqual([{ f: [['3'], ['4']] }, '+', { f: [['1'], ['4']] }]);
    expect(value()).toBe(1);
  });
  it('"//" turns the number before the cursor into a numerator', () => {
    type('1//2');
    expect(value()).toBe(0.5);
    expect(ed.serialize()).toEqual([{ f: [['1'], ['2']] }]);
  });
  it('a single "/" stays a division sign', () => {
    type('6/3');
    expect(ed.serialize()).toEqual(['6', '÷', '3']);
    expect(value()).toBe(2);
  });
  it('takes a whole bracket group or function call as numerator', () => {
    type('1+(2+4)//3');
    expect(value()).toBe(3);
    type('');
    ed.clear();
    type('sin(30)//2');
    expect(value()).toBeCloseTo(0.25);
  });
  it('starts empty after an operator, ↓ moves to the denominator, Tab leaves', () => {
    type('2+');
    ed.insertTemplate('\\frac');
    type('3');
    expect(ed.vertical('down')).toBe(true);
    type('4');
    ed.exitSlot();
    type('+1');
    expect(value()).toBe(3.75);
  });
  it('nested fractions keep their meaning', () => {
    type('1//2//3'); // a plain denominator is left on "/": (1/2)/3
    expect(value()).toBeCloseTo(1 / 6);
    ed.clear();
    type('1//(2//3'); // brackets keep it inside: 1/(2/3)
    expect(value()).toBeCloseTo(1.5);
  });
  it('refuses to calculate with an empty box', () => {
    ed.insertTemplate('\\frac');
    type('1');
    expect(() => ed.toText()).toThrow(/empty box/);
  });
  it('backspace at the start of the numerator turns it back into ÷', () => {
    type('8//4');
    ed.vertical('up'); // end of the numerator
    ed.left(); // start of the numerator
    ed.backspace();
    expect(ed.serialize()).toEqual(['8', '÷', '4']);
  });
});

describe('exponents', () => {
  it('"^" raises the cursor and a plain exponent ends on an operator', () => {
    type('2^3+1');
    expect(ed.serialize()).toEqual(['2', { s: ['3'] }, '+', '1']);
    expect(value()).toBe(9);
  });
  it('a non-plain exponent keeps the operator inside', () => {
    type('2^(1+2');
    expect(value()).toBe(8);
  });
  it('negative exponents', () => {
    type('2^-1');
    expect(value()).toBe(0.5);
  });
  it('→ leaves the exponent', () => {
    type('3^2');
    ed.right();
    type('×2');
    expect(value()).toBe(18);
  });
  it('keypad templates: x², eˣ', () => {
    type('5');
    ed.insertTemplate('^{2}');
    type('+');
    ed.insertTemplate('e^{}');
    type('0');
    expect(value()).toBe(26);
  });
});

describe('roots and brackets', () => {
  it('√ and ∛ boxes', () => {
    ed.insertTemplate('\\sqrt');
    type('16');
    ed.right();
    type('+');
    ed.insertTemplate('\\root{3}');
    type('27');
    expect(value()).toBe(7);
  });
  it('closes brackets per box', () => {
    type('(1+2//(3');
    expect(value()).toBe(1 + 2 / 3);
    ed.closeOpenParens();
    expect(ed.toText()).not.toMatch(/\)\)\)\)\)$/);
  });
});

describe('deleting and saving', () => {
  it('backspace removes a whole function name', () => {
    type('2+sin(');
    ed.backspace();
    expect(ed.serialize()).toEqual(['2', '+']);
  });
  it('saved trees load back the same', () => {
    type('1//2+3^2');
    const doc = ed.serialize();
    const other = new MathEditor(document.createElement('div'));
    other.load(doc, '');
    expect(other.toText()).toBe(ed.toText());
  });
  it('broken saved data falls back to the text', () => {
    ed.load({ nonsense: true }, '2+2');
    expect(value()).toBe(4);
  });
});
