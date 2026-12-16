/**
 * Turns a result into the text shown on the display. Shows at most 12 significant
 * digits, which also hides floating-point noise: 0.1 + 0.2 shows 0.3, not
 * 0.30000000000000004. Very large or small numbers use scientific notation with a
 * capital E (1.5E20), which the engine reads back, so a result can be reused as typed.
 */
export const SIGNIFICANT_DIGITS = 12;

export function formatNumber(value: number): string {
  if (Object.is(value, -0) || value === 0) return '0';
  const abs = Math.abs(value);
  let text: string;
  if (abs >= 1e12 || abs < 1e-9) {
    const [mantissa, exponent] = value.toExponential(SIGNIFICANT_DIGITS - 1).split('e');
    text = `${trimZeros(mantissa!)}E${Number(exponent)}`;
  } else {
    text = trimZeros(value.toPrecision(SIGNIFICANT_DIGITS));
    // toPrecision may itself switch to exponent form for numbers like 1e-7.
    if (text.includes('e')) {
      const [m, e] = text.split('e');
      text = `${trimZeros(m!)}E${Number(e)}`;
    }
  }
  return text.replace(/-/g, '−');
}

/** "1.50000" → "1.5", "2.000" → "2". */
function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** Adds thin spaces between thousands for the big result line: 1234567.89 → 1 234 567.89 */
export function groupThousands(text: string): string {
  if (text.includes('E')) return text;
  const [int, frac] = text.split('.');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/**
 * Moves the decimal point of a displayed number three places, like the ENG key of a pocket
 * calculator; the value stays the same: 0.0833 → 83.3E−3 ('right'), 1234 → 1.234E3 ('left').
 * The exponent is always a multiple of 3. Returns the text unchanged when it is not a plain
 * number, is 0, or would need too many zeros.
 */
export function shiftPoint(text: string, direction: 'left' | 'right'): string {
  const m = /^(−?)(\d+)(?:\.(\d+))?(?:E([−+]?\d+))?$/.exec(text);
  if (!m) return text;
  const [, sign, int, frac = '', exp = '0'] = m;
  const shown = Number(exp.replace('−', '-'));
  const exponent = direction === 'right' ? Math.ceil(shown / 3) * 3 - 3 : Math.floor(shown / 3) * 3 + 3;

  // Work on the digits, not the value, so no rounding creeps in.
  const all = int! + frac;
  const digits = all.replace(/^0+/, '');
  if (!digits) return text;
  // Digits before the point once it has moved (0 or less: 0.00…).
  const point = int!.length - (all.length - digits.length) + shown - exponent;
  if (point > SIGNIFICANT_DIGITS || point < -5) return text;

  const mantissa = point <= 0
    ? `0.${'0'.repeat(-point)}${digits}`
    : `${digits.slice(0, point).padEnd(point, '0')}.${digits.slice(point)}`;
  const tidy = trimZeros(mantissa).replace(/\.$/, '');
  return `${sign}${tidy}${exponent === 0 ? '' : `E${String(exponent).replace('-', '−')}`}`;
}
