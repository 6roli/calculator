import '@fontsource-variable/inter';
import './style.css';
import { CalcError, evaluate, type AngleMode, type EvalContext } from './engine.ts';
import { MathEditor, renderStatic } from './editor.ts';
import { formatNumber, groupThousands, shiftPoint } from './format.ts';
import { ALL_KEYS, NUMPAD, SCIENCE, type Action, type Face, type Key } from './keypad.ts';
import { hasUnknown, isEquation, mainRoot, solutionText, solve } from './solve.ts';
import { load, save, type HistoryEntry } from './storage.ts';

// ── State ──────────────────────────────────────────────────────────────────

const stored = load();
const state = {
  angle: stored.angle as AngleMode,
  ans: stored.ans,
  memory: stored.memory,
  history: stored.history,
  second: false,
  hyp: false,
  /** True right after "=": typing a number starts a new calculation, an operator continues it. */
  justEvaluated: false,
  /** False when the display shows several solutions ("±2"): continuing then uses Ans instead. */
  resultIsNumber: true,
  /** Position while browsing history with ↑/↓ (−1 = not browsing). */
  historyCursor: -1,
  /** What the user was typing before browsing history, restored with ↓. */
  draft: undefined as unknown,
};

const persist = () =>
  save({ angle: state.angle, ans: state.ans, memory: state.memory, history: state.history });

const ctx = (): EvalContext => ({ angle: state.angle, ans: state.ans, memory: state.memory });

// ── Elements ───────────────────────────────────────────────────────────────

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const display = $('expr');
const previous = $('previous');
const preview = $<HTMLOutputElement>('preview');
const angleBadge = $<HTMLButtonElement>('angle-badge');
const secondBadge = $('second-badge');
const hypBadge = $('hyp-badge');
const memBadge = $('mem-badge');
const historyList = $<HTMLOListElement>('history-list');
const historyEmpty = $('history-empty');
const help = $<HTMLDialogElement>('help');
const pointKeys = $('point-keys');

const editor = new MathEditor(display);
editor.onChange = () => {
  clearError();
  onEdit();
};
// Clicking inside the result to place the cursor means "edit it", not "start over".
display.addEventListener('pointerdown', () => { setEvaluated(false); });

const buttons = new Map<string, HTMLButtonElement>();

// ── Keypad ─────────────────────────────────────────────────────────────────

function renderPad(container: HTMLElement, keys: Key[]): void {
  for (const key of keys) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `key ${key.kind}${key.wide ? ' wide' : ''}`;
    btn.dataset.id = key.id;
    // Keep the keyboard focus on the display: buttons never take it.
    btn.addEventListener('pointerdown', (e) => e.preventDefault());
    btn.addEventListener('click', () => press(key));
    buttons.set(key.id, btn);
    container.append(btn);
  }
}

/** The face a key shows right now, depending on the 2nd and hyp toggles. */
function face(key: Key): Face {
  if (state.hyp && state.second && key.hypAlt) return key.hypAlt;
  if (state.hyp && key.hyp) return key.hyp;
  if (state.second && key.alt) return key.alt;
  return key;
}

function refreshFaces(): void {
  for (const key of ALL_KEYS) {
    const btn = buttons.get(key.id)!;
    const f = face(key);
    btn.innerHTML = f.label;
    btn.title = f.title;
    btn.setAttribute('aria-label', f.title);
    btn.classList.toggle('shifted', f !== key);
  }
  buttons.get('second')!.setAttribute('aria-pressed', String(state.second));
  buttons.get('hyp')!.setAttribute('aria-pressed', String(state.hyp));
  secondBadge.hidden = !state.second;
  hypBadge.hidden = !state.hyp;
  angleBadge.textContent = state.angle.toUpperCase();
  memBadge.hidden = state.memory === 0;
  memBadge.title = `Memory: ${formatNumber(state.memory)}`;
}

function press(key: Key): void {
  const f = face(key);
  if (f.action) run(f.action);
  else if (f.insert !== undefined) {
    insert(f.insert);
    // Like a real calculator, 2nd and hyp apply to one key press.
    if (f !== key) { state.second = false; state.hyp = false; refreshFaces(); }
  }
  display.focus();
}

function run(action: Action): void {
  switch (action) {
    case 'evaluate': return equalsKey();
    case 'clear': return clearAll();
    case 'backspace': return backspace();
    case 'second': state.second = !state.second; return refreshFaces();
    case 'hyp': state.hyp = !state.hyp; return refreshFaces();
    case 'angle': return toggleAngle();
    case 'mc': state.memory = 0; persist(); return refreshFaces();
    case 'mr': return insert('M');
    case 'mplus': return addToMemory(1);
    case 'mminus': return addToMemory(-1);
  }
}

// ── Editing ────────────────────────────────────────────────────────────────

/** Input that continues the previous result instead of replacing it (operators, exponents, fraction). */
const CONTINUES = /^(\s*mod\s|[+−×÷!%)E,]|\^\{|\\frac)/;
/** Input that, on an empty display, works on the last result: "×2" means "Ans×2". */
const USES_ANS = /^(\s*mod\s|[+×÷!%]|\^\{)/;

/** Inserts a keypad template (see editor.ts) at the cursor. */
function insert(template: string): void {
  startTyping(CONTINUES.test(template));
  if (editor.isEmpty() && USES_ANS.test(template)) editor.typeText('Ans');
  editor.insertTemplate(template);
}

/** Marks the display as holding a result (or not), and shows the ‹ , › buttons when it is one number. */
function setEvaluated(evaluated: boolean, isNumber = true): void {
  state.justEvaluated = evaluated;
  if (evaluated) state.resultIsNumber = isNumber;
  pointKeys.hidden = !(evaluated && isNumber);
}

/** Moves the decimal point of the result three places: 0.0833 ↔ 83.3E−3. Ans does not change. */
function movePoint(direction: 'left' | 'right'): void {
  const text = editor.toText();
  const moved = shiftPoint(text, direction);
  if (moved === text) return;
  editor.clear();
  editor.typeText(moved);
}

/** After "=", the next input either clears the result or continues from it. */
function startTyping(continues: boolean): void {
  clearError();
  if (!state.justEvaluated) return;
  setEvaluated(false);
  if (continues && state.resultIsNumber) return editor.end();
  editor.clear();
  if (continues) editor.typeText('Ans');
}

/** "/" types ÷, and "//" turns it into a fraction. */
function slash(): void {
  if (state.justEvaluated) return insert('÷');
  clearError();
  editor.slash();
}

function backspace(): void {
  clearError();
  setEvaluated(false);
  editor.backspace();
}

function clearAll(): void {
  editor.clear();
  previous.replaceChildren();
  setEvaluated(false);
  state.historyCursor = -1;
  clearError();
  onEdit();
}

/** Live result under the formula, shown only when it is complete and valid. */
function onEdit(): void {
  preview.textContent = '';
  const text = editor.toLooseText().trim();
  if (!text || state.justEvaluated || /^[−]?[\d.]+(E[−+]?\d+)?$/.test(text)) return;
  try {
    if (isEquation(text)) {
      const sol = solve(text, ctx());
      if (sol.kind === 'roots') preview.textContent = `x = ${solutionText(sol)}`;
      return;
    }
    preview.textContent = `= ${groupThousands(formatNumber(evaluate(text, ctx())))}`;
  } catch {
    /* incomplete or invalid while typing: show nothing */
  }
}

function clearError(): void {
  display.classList.remove('error');
  previous.classList.remove('error');
}

/** A message in the line above the formula that is not an error (no red, no shake). */
function showNote(message: string): void {
  previous.textContent = message;
  previous.classList.remove('error');
  display.classList.remove('error');
}

function showError(message: string): void {
  previous.textContent = message;
  previous.classList.add('error');
  display.classList.remove('error');
  void display.offsetWidth; // restart the shake animation
  display.classList.add('error');
}

// ── Calculating ────────────────────────────────────────────────────────────

/** "=" or Enter on an equation (x … = …): finds x. */
function solveEquation(): void {
  const expr = editor.toText();
  const sol = solve(expr, ctx());
  if (sol.kind === 'none') return showError('No real solution for x');
  if (sol.kind === 'all') return showNote('True for every x');

  const result = solutionText(sol);
  const value = mainRoot(sol.roots);
  const doc = editor.serialize();
  state.ans = value;
  state.history.unshift({ expr, result, value, doc, eq: true });
  state.history.length = Math.min(state.history.length, 100);
  state.historyCursor = -1;
  persist();

  previous.replaceChildren(renderStatic(doc, expr), '  ⇒  x =');
  previous.classList.remove('error');
  editor.clear();
  // Character by character: typeText would turn the "/" of "π/2" into ÷.
  for (const ch of result) editor.typeChar(ch);
  preview.textContent = sol.period ? 'k = any whole number (0, ±1, ±2…)' : '';
  setEvaluated(true, result === formatNumber(value));
  renderHistory();
}

/**
 * The "=" key: in a formula with x and no "=" yet it types "=" (to write an equation),
 * otherwise it calculates.
 */
function equalsKey(): void {
  const text = editor.toLooseText();
  if (!state.justEvaluated && hasUnknown(text) && !isEquation(text)) {
    clearError();
    editor.typeChar('=');
    return;
  }
  calculate();
}

function calculate(): void {
  if (editor.isEmpty() || state.justEvaluated) return;
  try {
    if (isEquation(editor.toText())) return solveEquation();
    // Close the brackets the user left open, so history shows "sin(30)", not "sin(30".
    editor.closeOpenParens();
    const expr = editor.toText();
    const value = evaluate(expr, ctx());
    const result = formatNumber(value);
    const doc = editor.serialize();
    state.ans = value;
    state.history.unshift({ expr, result, value, doc });
    state.history.length = Math.min(state.history.length, 100);
    state.historyCursor = -1;
    persist();

    previous.replaceChildren(renderStatic(doc, expr), ' =');
    previous.classList.remove('error');
    editor.clear();
    editor.typeText(result);
    preview.textContent = '';
    setEvaluated(true);
    renderHistory();
  } catch (err) {
    showError(err instanceof CalcError ? err.message : 'Error');
  }
}

/** M+ / M−: adds the current formula's value (or the last result) to memory. */
function addToMemory(sign: 1 | -1): void {
  let value = state.ans;
  if (!editor.isEmpty() && !state.justEvaluated) {
    try { value = evaluate(editor.toText(), ctx()); }
    catch (err) { return showError(err instanceof CalcError ? err.message : 'Error'); }
  }
  state.memory += sign * value;
  persist();
  refreshFaces();
}

function toggleAngle(): void {
  state.angle = state.angle === 'deg' ? 'rad' : 'deg';
  persist();
  refreshFaces();
  onEdit();
}

// ── History ────────────────────────────────────────────────────────────────

function renderHistory(): void {
  historyList.replaceChildren(...state.history.map((h, i) => historyItem(h, i)));
  historyEmpty.hidden = state.history.length > 0;
  $('history-clear').hidden = state.history.length === 0;
}

function historyItem(h: HistoryEntry, index: number): HTMLLIElement {
  const li = document.createElement('li');
  const expr = document.createElement('button');
  expr.type = 'button';
  expr.className = 'h-expr';
  expr.append(renderStatic(h.doc, h.expr));
  expr.title = 'Edit this formula';
  expr.addEventListener('click', () => loadEntry(h, index));

  const result = document.createElement('button');
  result.type = 'button';
  result.className = 'h-result';
  result.textContent = h.eq ? `x = ${h.result}` : `= ${groupThousands(h.result)}`;
  result.title = 'Insert this result';
  result.addEventListener('click', () => { insert(h.eq ? formatNumber(h.value) : h.result); display.focus(); });

  li.append(expr, result);
  return li;
}

function loadEntry(h: { doc?: unknown; expr: string }, index = -1): void {
  clearError();
  setEvaluated(false);
  editor.load(h.doc, h.expr);
  state.historyCursor = index;
  display.focus();
}

/** ↑ / ↓ walk through previous formulas, like a terminal (when not inside a fraction). */
function browseHistory(step: 1 | -1): void {
  if (state.history.length === 0) return;
  if (state.historyCursor === -1) state.draft = state.justEvaluated ? [] : editor.serialize();
  const next = state.historyCursor + step;
  if (next < 0) {
    loadEntry({ doc: state.draft, expr: '' });
    state.historyCursor = -1;
    return;
  }
  if (next >= state.history.length) return;
  loadEntry(state.history[next]!, next);
}

// ── Keyboard ───────────────────────────────────────────────────────────────

const keyToButton = new Map<string, string>();
for (const key of ALL_KEYS) for (const k of key.keys ?? []) keyToButton.set(k, key.id);

function flash(id: string | undefined): void {
  const btn = id && buttons.get(id);
  if (!btn) return;
  btn.classList.add('pressed');
  setTimeout(() => btn.classList.remove('pressed'), 120);
}

/** Characters the display accepts from the keyboard. */
const TYPABLE = /^[0-9a-zA-Z.,+\-*/^!%()π√ ]$/;

/**
 * On Spanish, French, German and US-International layouts "^" is a dead key: the first
 * press only waits for a vowel (â, ê…), so the browser reports "Dead" instead of "^".
 * We treat those dead keys as "^" straight away. The keys listed are where "^" lives.
 */
const CARET_DEAD_KEYS = new Set(['BracketLeft', 'Backquote', 'Digit6', 'Equal', 'Backslash']);
/** Time of the last dead "^", to ignore the composed "^" some systems send with the very next key. */
let lastDeadCaret = 0;

document.addEventListener('keydown', (e) => {
  if (help.open) return;
  if (e.ctrlKey || e.metaKey) return; // keep copy, paste…

  if (e.altKey) {
    if (e.key.toLowerCase() === 'r') { e.preventDefault(); toggleAngle(); flash('angle'); }
    return;
  }

  // Leave buttons (history entries, badges) to their own Enter / Space handling.
  const onControl = e.target instanceof HTMLButtonElement;

  const afterDead = Date.now() - lastDeadCaret < 800;
  lastDeadCaret = 0;
  if (e.key === 'Dead' && CARET_DEAD_KEYS.has(e.code)) {
    e.preventDefault();
    lastDeadCaret = Date.now();
    flash('pow');
    insert('^{}');
    return;
  }
  if (e.key === '^' && afterDead) {
    e.preventDefault(); // the same "^", delivered again once composed
    return;
  }

  // Right after a result, the comma key moves the decimal point (with Shift, to the left).
  // The numpad comma keeps typing a comma.
  if (e.code === 'Comma' && state.justEvaluated && state.resultIsNumber) {
    e.preventDefault();
    movePoint(e.shiftKey ? 'left' : 'right');
    display.focus();
    return;
  }

  switch (e.key) {
    case 'Enter':
      if (onControl) return;
      e.preventDefault(); flash('eq'); calculate(); display.focus(); return;
    case '=':
      e.preventDefault(); flash('eq'); equalsKey(); display.focus(); return;
    case 'Escape':
      e.preventDefault(); flash('clear'); clearAll(); display.focus(); return;
    case 'Backspace':
      e.preventDefault(); flash('back'); backspace(); display.focus(); return;
    case 'Delete':
      e.preventDefault(); setEvaluated(false); editor.deleteForward(); return;
    case 'ArrowLeft':
      e.preventDefault(); setEvaluated(false); editor.left(); return;
    case 'ArrowRight':
      e.preventDefault(); setEvaluated(false); editor.right(); return;
    case 'ArrowUp':
    case 'ArrowDown': {
      e.preventDefault();
      const dir = e.key === 'ArrowUp' ? 'up' : 'down';
      if (!editor.vertical(dir)) browseHistory(dir === 'up' ? 1 : -1);
      return;
    }
    case 'Home':
      e.preventDefault(); editor.home(); return;
    case 'End':
      e.preventDefault(); editor.end(); return;
    case 'Tab':
      // Tab leaves the current box (exponent, numerator…); at the top level it moves focus as usual.
      if (!onControl && editor.exitSlot()) e.preventDefault();
      return;
    case '?':
      e.preventDefault(); help.showModal(); return;
    case '/':
      e.preventDefault(); flash('div'); slash(); display.focus(); return;
    case '^':
      e.preventDefault(); flash('pow'); insert('^{}'); display.focus(); return;
  }

  if (e.key.length === 1 && TYPABLE.test(e.key)) {
    if (e.key === ' ' && onControl) return;
    e.preventDefault();
    flash(keyToButton.get(e.key));
    display.focus();
    insert(e.key.replace('*', '×').replace('-', '−'));
  }
});

// Copy gives plain text that the calculator (or a spreadsheet) can read back.
document.addEventListener('copy', (e) => {
  if (document.activeElement !== display || editor.isEmpty()) return;
  e.preventDefault();
  e.clipboardData?.setData('text/plain', editor.toLooseText());
});
// Paste types the text in: "^" becomes an exponent, "//" a fraction.
document.addEventListener('paste', (e) => {
  if (help.open) return;
  const text = e.clipboardData?.getData('text/plain');
  if (!text) return;
  e.preventDefault();
  startTyping(false);
  editor.typeText(text);
});

// ── Other controls ─────────────────────────────────────────────────────────

angleBadge.addEventListener('click', () => { toggleAngle(); display.focus(); });
for (const [id, direction] of [['point-left', 'left'], ['point-right', 'right']] as const) {
  $(id).addEventListener('pointerdown', (e) => e.preventDefault()); // keep the focus on the display
  $(id).addEventListener('click', () => { movePoint(direction); display.focus(); });
}
$('history-clear').addEventListener('click', () => {
  state.history = [];
  state.historyCursor = -1;
  persist();
  renderHistory();
  display.focus();
});
$('help-open').addEventListener('click', () => help.showModal());
$('help-close').addEventListener('click', () => help.close());
help.addEventListener('close', () => display.focus());

// ── Start ──────────────────────────────────────────────────────────────────

renderPad($('science'), SCIENCE);
renderPad($('numpad'), NUMPAD);
refreshFaces();
renderHistory();
display.focus();
