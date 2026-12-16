# Calculator

**Live: https://calculator.gabriel-olius.workers.dev** — on a phone, open it and choose *Add to Home screen*.

A scientific calculator that runs in the browser. Use it with the on-screen keypad or type on the keyboard;
the result appears live as you type. Formulas are drawn as on paper — **real fractions, raised exponents and
root signs** — so long formulas stay readable.

- **Arithmetic** with proper precedence, brackets, implicit multiplication (`2π`, `3(4+1)`, `2sin(30)`)
- **Trigonometry** in degrees or radians, inverse and hyperbolic functions (exact at right angles: `sin(180) = 0`)
- **Logs and powers:** `ln`, `log` (base 10 or any base with `log(x, b)`), `log2`, `exp`, `x²`, `xʸ`, `√`, `∛`, `root(x, n)`
- **Factorial** (also non-integers, via the gamma function), **percent**, `mod`, `abs`, `floor`, `ceil`, `round`
- **Combinatorics:** `nCr`, `nPr`, `gcd`, `lcm`, `min`, `max`
- **Equations in x:** type `x*0,5 + 8*0,5 = 5` and press Enter → `x = 2`. Linear equations are solved exactly;
  any other (`x^2 − 5x + 6 = 0`, `2^x = 1024`) numerically, listing every real root. Opposite values are
  written together (`x^2 = 4` → `±2`)
- **Trigonometric equations** give the general solution instead of a list: `cos(x) = 0.5` → `±60 + 360k`
  (`±π/3 + 2πk` in radians), with `k` any whole number. Several or repeating values show 6 digits; `Ans` keeps
  the smallest solution ≥ 0 in full precision
- **Decimal comma:** `0,5` means 0.5, except inside `log( )`, `max( )`… where the comma separates values
- **Ans**, **memory** (MC / MR / M+ / M−), and a **history** you can click to reuse — kept in the browser between visits
- **Move the decimal point** of a result three places at a time, like the ENG key of a pocket calculator:
  `0.0833333333333` → `83.3333333333E−3` with `,`, and back with `Shift`+`,` (or the `‹ ,` `, ›` buttons)
- Scientific notation in and out (`1.5E3`), at most 12 significant digits shown, so `0.1+0.2` shows `0.3`
- Clear error messages (`Cannot divide by zero`, `Logarithm of a number ≤ 0`…) instead of `NaN`

## Keyboard

| Key | Does |
|---|---|
| `0`–`9` `.` | Numbers |
| `+` `-` `*` `/` | Operators (shown as `+ − × ÷`) |
| `//` | **Fraction**: the number (or bracket group, or function call) before the cursor becomes the numerator: `1//2` → ½ |
| `^` | **Exponent**: the cursor goes up. Works with the Spanish/French/German dead `^` key on the first press |
| `←` `→` `Tab` | Move through the formula; `Tab` jumps out of the current box |
| `↑` `↓` | Numerator ↔ denominator; outside a fraction, previous calculations |
| `(` `)` `,` | Brackets, separate values |
| `!` `%` | Factorial, percent |
| `Enter` or `=` | Calculate · in an equation, solve for x |
| `,` / `Shift`+`,` | Right after a result: move its decimal point 3 places right / left (the exponent changes, the value does not) |
| `x` then `=` | In a formula that has an `x`, `=` types the equals sign of an equation; `Enter` (or a second `=`) solves it |
| `Backspace` | Delete (a whole `sin(` at once; at the start of a numerator it turns the fraction back into `÷`) |
| `Esc` | Clear all |
| `Alt`+`R` | Degrees ↔ radians |
| `?` | Show the shortcuts |
| letters | Type function names directly: `sqrt(2)`, `nCr(5,2)`, `pi`, `Ans` |

A plain exponent or denominator ends by itself when you type `+ − × ÷`: `x^2+1` → x²+1, `3//4+1` → ¾+1.
To keep an operator inside, open a bracket: `2^(n+1`, `1//(2+3`.

After `=`, typing an operator continues from the result; typing a number starts a new calculation.
Missing closing brackets are added automatically. An operator on an empty display uses the last result (`×2` → `Ans×2`).

## How it works

The display is a small formula editor ([src/editor.ts](src/editor.ts)): the formula is a tree of rows and
structures (fraction, exponent, root), so the cursor can move into and out of each box. To calculate, the tree is
turned into flat text — `½` → `((1)/(2))`, `x²` → `x^(2)` — and handed to the engine.

No `eval`: [src/engine.ts](src/engine.ts) is a small hand-written **tokenizer + recursive-descent parser** that
evaluates while it parses. Precedence, loosest to tightest:

```
+ −              left to right
× ÷ mod, 2π      left to right (implicit multiplication)
unary −          so −2^2 = −4
^                right to left: 2^3^2 = 512
! %              postfix
```

| File | What it does |
|---|---|
| `src/engine.ts` | Tokenizer, parser, functions and constants (plus the decimal comma) |
| `src/solve.ts` | Equations in x: exact for linear ones, general solution for periodic ones, sampling + bisection for the rest; solution → text |
| `src/editor.ts` | Formula editor: tree, cursor, `//` and `^` shortcuts, drawing, tree → text |
| `src/format.ts` | Number → display text (12 significant digits, E notation), moving the decimal point |
| `src/keypad.ts` | Every button: label, what it inserts, its 2nd / hyp variants, its keyboard key |
| `src/main.ts` | UI: display, keypad, keyboard, history, memory |
| `src/storage.ts` | Saves angle mode, Ans, memory and history in `localStorage` |
| `tests/engine.test.ts` | Vitest tests for the engine and formatting |
| `tests/format.test.ts` | Vitest tests for moving the decimal point |
| `tests/solve.test.ts` | Vitest tests for equations and the decimal comma |
| `tests/editor.test.ts` | Vitest tests for the formula editor (runs in happy-dom) |

Built with Vite + TypeScript, no framework. Font: Inter (OFL). Nothing is sent anywhere: no server, no tracking.

## Run it

Needs Node.js 24+.

```bash
npm install
npm run dev        # http://localhost:5176
npm test           # engine tests
npm run build      # typecheck + tests + production build in dist/
npm run preview    # serve dist/ at http://localhost:4176
```

### Keyboard shortcut (Windows)

`scripts/open-app.ps1` starts `vite preview` on port 4176 in the background (only if it is not already running; builds first if `dist/` is missing) and opens the calculator as its own Edge app window. A desktop shortcut `Calculadora.lnk` runs it with the hotkey **Ctrl + Alt + C**. After changing the code, run `npm run build` so the shortcut shows the new version.

## Deploy

Static site on Cloudflare Workers (static assets, free). [wrangler.jsonc](wrangler.jsonc) runs `npm run build`
before each deploy and serves `dist/`; [public/_headers](public/_headers) sets a strict Content-Security-Policy.
The GitHub repo is connected in the Cloudflare dashboard (Worker `calculator`, imported 2026-12-13): every push to
`main` deploys to https://calculator.gabriel-olius.workers.dev, other branches get preview versions.
