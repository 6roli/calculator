# Calculator

A scientific calculator that runs in the browser. Use it with the on-screen keypad or type on the keyboard;
the result appears live as you type.

- **Arithmetic** with proper precedence, brackets, implicit multiplication (`2π`, `3(4+1)`, `2sin(30)`)
- **Trigonometry** in degrees or radians, inverse and hyperbolic functions (exact at right angles: `sin(180) = 0`)
- **Logs and powers:** `ln`, `log` (base 10 or any base with `log(x, b)`), `log2`, `exp`, `x²`, `xʸ`, `√`, `∛`, `root(x, n)`
- **Factorial** (also non-integers, via the gamma function), **percent**, `mod`, `abs`, `floor`, `ceil`, `round`
- **Combinatorics:** `nCr`, `nPr`, `gcd`, `lcm`, `min`, `max`
- **Ans**, **memory** (MC / MR / M+ / M−), and a **history** you can click to reuse — kept in the browser between visits
- Scientific notation in and out (`1.5E3`), at most 12 significant digits shown, so `0.1+0.2` shows `0.3`
- Clear error messages (`Cannot divide by zero`, `Logarithm of a number ≤ 0`…) instead of `NaN`

## Keyboard

| Key | Does |
|---|---|
| `0`–`9` `.` | Numbers |
| `+` `-` `*` `/` `^` | Operators (shown as `+ − × ÷ ^`) |
| `(` `)` `,` | Brackets, separate values |
| `!` `%` | Factorial, percent |
| `Enter` or `=` | Calculate |
| `Backspace` | Delete (a whole `sin(` at once) |
| `Esc` | Clear all |
| `↑` `↓` | Browse previous calculations |
| `Alt`+`R` | Degrees ↔ radians |
| `?` | Show the shortcuts |
| letters | Type function names directly: `sqrt(2)`, `nCr(5,2)`, `pi`, `Ans` |

After `=`, typing an operator continues from the result; typing a number starts a new calculation.
Missing closing brackets are added automatically. An operator on an empty display uses the last result (`×2` → `Ans×2`).

## How it works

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
| `src/engine.ts` | Tokenizer, parser, functions and constants |
| `src/format.ts` | Number → display text (12 significant digits, E notation) |
| `src/keypad.ts` | Every button: label, what it inserts, its 2nd / hyp variants, its keyboard key |
| `src/main.ts` | UI: display, keypad, keyboard, history, memory |
| `src/storage.ts` | Saves angle mode, Ans, memory and history in `localStorage` |
| `tests/engine.test.ts` | Vitest tests for the engine and formatting |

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

## Deploy

Static site on Cloudflare Workers (static assets, free). [wrangler.jsonc](wrangler.jsonc) runs `npm run build`
before each deploy and serves `dist/`; [public/_headers](public/_headers) sets a strict Content-Security-Policy.
Connect the GitHub repo in the Cloudflare dashboard (*Workers & Pages → Create → Import a repository*) with the
Worker name `calculator`.
