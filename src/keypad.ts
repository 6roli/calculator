/**
 * The on-screen buttons. Each one either inserts at the cursor or runs an action.
 * `insert` is an editor template: plain characters plus ^{} (exponent), ^{2},
 * \frac (fraction), \sqrt, \root{} (nth root) and \root{3} (cube root) — see editor.ts.
 * `alt` is what the button does while "2nd" is on; `hyp` while "hyp" is on.
 * `keys` lists the physical keys that light the button up when pressed.
 */

export type Action =
  | 'evaluate' | 'clear' | 'backspace' | 'second' | 'hyp' | 'angle'
  | 'mc' | 'mr' | 'mplus' | 'mminus';

export interface Face {
  /** Text on the button (may contain <sup>/<sub>). */
  label: string;
  /** Text inserted at the cursor… */
  insert?: string;
  /** …or an action to run. */
  action?: Action;
  /** Accessible name and tooltip. */
  title: string;
}

export interface Key extends Face {
  id: string;
  kind: 'fn' | 'num' | 'op' | 'ctl' | 'eq' | 'mem';
  alt?: Face;
  hyp?: Face;
  hypAlt?: Face;
  keys?: string[];
  wide?: boolean;
}

const f = (label: string, insert: string, title: string): Face => ({ label, insert, title });

/** Scientific block: 5 columns. */
export const SCIENCE: Key[] = [
  { id: 'second', kind: 'ctl', label: '2nd', action: 'second', title: 'Second functions (inverse trig, cube, nth root, powers of 2, x and = for equations)' },
  { id: 'hyp', kind: 'ctl', label: 'hyp', action: 'hyp', title: 'Hyperbolic functions' },
  { id: 'pi', kind: 'fn', ...f('π', 'π', 'Pi (type pi)'), alt: f('<i>x</i>', 'x', 'The unknown x, for equations: x·0,5 + 4 = 5') },
  { id: 'e', kind: 'fn', ...f('e', 'e', 'Euler’s number (type e)'), alt: f('=', '=', 'Equals sign of an equation (then press = or Enter to solve)') },
  { id: 'exp10', kind: 'fn', ...f('EXP', 'E', 'Times ten to the power (type E): 1.5E3 = 1500'), keys: ['E'] },

  { id: 'sin', kind: 'fn', ...f('sin', 'sin(', 'Sine'), alt: f('sin<sup>−1</sup>', 'asin(', 'Arcsine'),
    hyp: f('sinh', 'sinh(', 'Hyperbolic sine'), hypAlt: f('sinh<sup>−1</sup>', 'asinh(', 'Inverse hyperbolic sine') },
  { id: 'cos', kind: 'fn', ...f('cos', 'cos(', 'Cosine'), alt: f('cos<sup>−1</sup>', 'acos(', 'Arccosine'),
    hyp: f('cosh', 'cosh(', 'Hyperbolic cosine'), hypAlt: f('cosh<sup>−1</sup>', 'acosh(', 'Inverse hyperbolic cosine') },
  { id: 'tan', kind: 'fn', ...f('tan', 'tan(', 'Tangent'), alt: f('tan<sup>−1</sup>', 'atan(', 'Arctangent'),
    hyp: f('tanh', 'tanh(', 'Hyperbolic tangent'), hypAlt: f('tanh<sup>−1</sup>', 'atanh(', 'Inverse hyperbolic tangent') },
  { id: 'ln', kind: 'fn', ...f('ln', 'ln(', 'Natural logarithm'), alt: f('e<sup>x</sup>', 'e^{}', 'e to the power') },
  { id: 'log', kind: 'fn', ...f('log', 'log(', 'Logarithm base 10 — log(x, b) for base b'), alt: f('10<sup>x</sup>', '10^{}', 'Ten to the power') },

  { id: 'sq', kind: 'fn', ...f('x<sup>2</sup>', '^{2}', 'Square'), alt: f('x<sup>3</sup>', '^{3}', 'Cube') },
  { id: 'pow', kind: 'fn', ...f('x<sup>y</sup>', '^{}', 'Power (type ^ — leave the exponent with → or Tab)'), keys: ['^'] },
  { id: 'sqrt', kind: 'fn', ...f('√x', '\\sqrt', 'Square root'), alt: f('<sup>3</sup>√x', '\\root{3}', 'Cube root') },
  { id: 'root', kind: 'fn', ...f('<sup>y</sup>√x', '\\root{}', 'Nth root: index first, then → for the radicand'), alt: f('log<sub>y</sub>x', 'log(', 'Logarithm in any base: log(x, base)') },
  { id: 'inv', kind: 'fn', ...f('x<sup>−1</sup>', '^{−1}', 'Reciprocal'), alt: f('2<sup>x</sup>', '2^{}', 'Two to the power') },

  { id: 'fact', kind: 'fn', ...f('x!', '!', 'Factorial (type !)'), keys: ['!'] },
  { id: 'pct', kind: 'fn', ...f('%', '%', 'Percent: 50% = 0.5 (type %)'), keys: ['%'], alt: f('mod', ' mod ', 'Remainder: 7 mod 3 = 1') },
  { id: 'abs', kind: 'fn', ...f('|x|', 'abs(', 'Absolute value') },
  { id: 'ncr', kind: 'fn', ...f('<i>n</i>C<i>r</i>', 'nCr(', 'Combinations: nCr(n, r)'), alt: f('gcd', 'gcd(', 'Greatest common divisor: gcd(a, b)') },
  { id: 'npr', kind: 'fn', ...f('<i>n</i>P<i>r</i>', 'nPr(', 'Permutations: nPr(n, r)'), alt: f('lcm', 'lcm(', 'Least common multiple: lcm(a, b)') },

  { id: 'mc', kind: 'mem', label: 'MC', action: 'mc', title: 'Memory clear' },
  { id: 'mr', kind: 'mem', label: 'MR', insert: 'M', title: 'Memory recall (inserts M)' },
  { id: 'mplus', kind: 'mem', label: 'M+', action: 'mplus', title: 'Add the result to memory' },
  { id: 'mminus', kind: 'mem', label: 'M−', action: 'mminus', title: 'Subtract the result from memory' },
  { id: 'angle', kind: 'ctl', label: 'DRG', action: 'angle', title: 'Switch degrees / radians (Alt+R)' },
];

/** Number pad: 4 columns. */
export const NUMPAD: Key[] = [
  { id: 'lparen', kind: 'op', ...f('(', '(', 'Open bracket'), keys: ['('] },
  { id: 'rparen', kind: 'op', ...f(')', ')', 'Close bracket'), keys: [')'] },
  { id: 'comma', kind: 'op', ...f(',', ',', 'Separates values: log(8, 2), nCr(5, 2)'), keys: [','] },
  { id: 'frac', kind: 'op', ...f('<span class="mini-frac"><span>□</span><span>□</span></span>', '\\frac', 'Fraction (type // ) — the number before the cursor becomes the numerator; ↑ ↓ switch boxes') },

  { id: 'clear', kind: 'ctl', label: 'AC', action: 'clear', title: 'Clear all (Esc)', keys: ['Escape'] },
  { id: 'back', kind: 'ctl', label: '⌫', action: 'backspace', title: 'Delete (Backspace)', keys: ['Backspace'] },
  { id: 'ans', kind: 'op', ...f('Ans', 'Ans', 'Last result') },
  { id: 'div', kind: 'op', ...f('÷', '÷', 'Divide (/ — type // for a fraction)'), keys: ['/'] },

  { id: 'd7', kind: 'num', ...f('7', '7', '7'), keys: ['7'] },
  { id: 'd8', kind: 'num', ...f('8', '8', '8'), keys: ['8'] },
  { id: 'd9', kind: 'num', ...f('9', '9', '9'), keys: ['9'] },
  { id: 'mul', kind: 'op', ...f('×', '×', 'Multiply (*)'), keys: ['*'] },

  { id: 'd4', kind: 'num', ...f('4', '4', '4'), keys: ['4'] },
  { id: 'd5', kind: 'num', ...f('5', '5', '5'), keys: ['5'] },
  { id: 'd6', kind: 'num', ...f('6', '6', '6'), keys: ['6'] },
  { id: 'sub', kind: 'op', ...f('−', '−', 'Subtract (-)'), keys: ['-'] },

  { id: 'd1', kind: 'num', ...f('1', '1', '1'), keys: ['1'] },
  { id: 'd2', kind: 'num', ...f('2', '2', '2'), keys: ['2'] },
  { id: 'd3', kind: 'num', ...f('3', '3', '3'), keys: ['3'] },
  { id: 'add', kind: 'op', ...f('+', '+', 'Add (+)'), keys: ['+'] },

  { id: 'd0', kind: 'num', ...f('0', '0', '0'), keys: ['0'], wide: true },
  { id: 'dot', kind: 'num', ...f('.', '.', 'Decimal point'), keys: ['.'] },
  { id: 'eq', kind: 'eq', label: '=', action: 'evaluate', title: 'Calculate, or solve an equation in x (Enter or =)', keys: ['Enter', '='] },
];

export const ALL_KEYS = [...SCIENCE, ...NUMPAD];
