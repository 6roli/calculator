import '@fontsource-variable/inter';
import './style.css';
import { CalcError, closeParens, evaluate, type AngleMode, type EvalContext } from './engine.ts';
import { formatNumber, groupThousands } from './format.ts';
import { ALL_KEYS, NUMPAD, SCIENCE, type Action, type Face, type Key } from './keypad.ts';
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
  /** Position while browsing history with ↑/↓ (−1 = not browsing). */
  historyCursor: -1,
  /** What the user was typing before browsing history, restored with ↓. */
  draft: '',
};

const persist = () =>
  save({ angle: state.angle, ans: state.ans, memory: state.memory, history: state.history });

const ctx = (): EvalContext => ({ angle: state.angle, ans: state.ans, memory: state.memory });

// ── Elements ───────────────────────────────────────────────────────────────

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = $<HTMLInputElement>('expr');
const previous = $('previous');
const preview = $<HTMLOutputElement>('preview');
const angleBadge = $<HTMLButtonElement>('angle-badge');
const secondBadge = $('second-badge');
const hypBadge = $('hyp-badge');
const memBadge = $('mem-badge');
const historyList = $<HTMLOListElement>('history-list');
const historyEmpty = $('history-empty');
const help = $<HTMLDialogElement>('help');

const buttons = new Map<string, HTMLButtonElement>();

// ── Keypad ─────────────────────────────────────────────────────────────────

function renderPad(container: HTMLElement, keys: Key[]): void {
  for (const key of keys) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `key ${key.kind}${key.wide ? ' wide' : ''}`;
    btn.dataset.id = key.id;
    // Keep the cursor in the display: buttons never take the focus away from it.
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
  input.focus();
}

function run(action: Action): void {
  switch (action) {
    case 'evaluate': return calculate();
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

// ── Editing the expression ─────────────────────────────────────────────────

/** Text that continues the previous result instead of replacing it. */
const CONTINUES = /^(\s*mod\s|[+−×÷^!%)E,])/;

function insert(text: string): void {
  clearError();
  if (state.justEvaluated) {
    state.justEvaluated = false;
    if (!CONTINUES.test(text)) input.value = '';
    input.setSelectionRange(input.value.length, input.value.length);
  }
  // An operator on an empty display works on the last result: "× 2" means "Ans × 2".
  if (input.value === '' && /^(\s*mod\s|[+×÷^!%])/.test(text)) text = `Ans${text}`;

  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  input.setRangeText(text, start, end, 'end');
  revealCursor();
  onEdit();
}

/** Deletes the selection, or the character / whole function name before the cursor. */
function backspace(): void {
  clearError();
  state.justEvaluated = false;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  if (start !== end) {
    input.setRangeText('', start, end, 'end');
  } else if (start > 0) {
    const before = input.value.slice(0, start);
    // "sin(" or " mod " or "Ans" go in one step.
    const token = /(?:[a-zA-Z][a-zA-Z0-9]*\($| mod $|Ans$)/.exec(before);
    const from = token ? start - token[0].length : start - 1;
    input.setRangeText('', from, start, 'end');
  }
  revealCursor();
  onEdit();
}

function clearAll(): void {
  input.value = '';
  previous.textContent = '';
  state.justEvaluated = false;
  state.historyCursor = -1;
  clearError();
  onEdit();
}

function revealCursor(): void {
  if (input.selectionEnd === input.value.length) input.scrollLeft = input.scrollWidth;
}

/** Plain ASCII typed or pasted is shown with proper symbols. Same length, so the cursor stays put. */
function normalize(): void {
  const fixed = input.value.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−');
  if (fixed !== input.value) {
    const pos = input.selectionStart;
    input.value = fixed;
    input.setSelectionRange(pos, pos);
  }
}

/** Live result under the expression, shown only when the expression is valid. */
function onEdit(): void {
  const text = input.value.trim();
  preview.textContent = '';
  if (!text || state.justEvaluated || /^[−]?[\d.]+(E[−+]?\d+)?$/.test(text)) return;
  try {
    preview.textContent = `= ${groupThousands(formatNumber(evaluate(text, ctx())))}`;
  } catch {
    /* incomplete or invalid while typing: show nothing */
  }
}

function clearError(): void {
  input.classList.remove('error');
  previous.classList.remove('error');
}

function showError(message: string): void {
  previous.textContent = message;
  previous.classList.add('error');
  input.classList.remove('error');
  void input.offsetWidth; // restart the shake animation
  input.classList.add('error');
}

// ── Calculating ────────────────────────────────────────────────────────────

function calculate(): void {
  // Store "sin(30)", not "sin(30": the brackets the user left open are closed for them.
  const expr = closeParens(input.value.trim());
  if (!expr || state.justEvaluated) return;
  try {
    const value = evaluate(expr, ctx());
    const result = formatNumber(value);
    state.ans = value;
    state.history.unshift({ expr, result, value });
    state.history.length = Math.min(state.history.length, 100);
    state.historyCursor = -1;
    persist();

    previous.textContent = `${expr} =`;
    previous.classList.remove('error');
    input.value = result;
    input.setSelectionRange(result.length, result.length);
    preview.textContent = '';
    state.justEvaluated = true;
    renderHistory();
  } catch (err) {
    showError(err instanceof CalcError ? err.message : 'Error');
  }
}

/** M+ / M−: adds the current expression's value (or the last result) to memory. */
function addToMemory(sign: 1 | -1): void {
  let value = state.ans;
  const expr = input.value.trim();
  if (expr) {
    try { value = evaluate(expr, ctx()); }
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
  expr.textContent = h.expr;
  expr.title = 'Edit this expression';
  expr.addEventListener('click', () => loadExpression(h.expr, index));

  const result = document.createElement('button');
  result.type = 'button';
  result.className = 'h-result';
  result.textContent = `= ${groupThousands(h.result)}`;
  result.title = 'Insert this result';
  result.addEventListener('click', () => { insert(h.result); input.focus(); });

  li.append(expr, result);
  return li;
}

function loadExpression(expr: string, index = -1): void {
  clearError();
  input.value = expr;
  input.setSelectionRange(expr.length, expr.length);
  state.justEvaluated = false;
  state.historyCursor = index;
  revealCursor();
  onEdit();
  input.focus();
}

/** ↑ / ↓ walk through previous expressions, like a terminal. */
function browseHistory(step: 1 | -1): void {
  if (state.history.length === 0) return;
  if (state.historyCursor === -1) state.draft = state.justEvaluated ? '' : input.value;
  const next = state.historyCursor + step;
  if (next < 0) {
    state.historyCursor = -1;
    loadExpression(state.draft);
    return;
  }
  if (next >= state.history.length) return;
  loadExpression(state.history[next]!.expr, next);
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

document.addEventListener('keydown', (e) => {
  if (help.open) return;
  if (e.ctrlKey || e.metaKey) return; // keep copy, paste, select all…

  if (e.altKey) {
    if (e.key.toLowerCase() === 'r') { e.preventDefault(); toggleAngle(); flash('angle'); }
    return;
  }

  // Leave buttons and links to their own Enter / Space handling.
  const onControl = e.target instanceof HTMLButtonElement;

  switch (e.key) {
    case 'Enter':
      if (onControl) return;
      e.preventDefault(); flash('eq'); calculate(); input.focus(); return;
    case '=':
      e.preventDefault(); flash('eq'); calculate(); input.focus(); return;
    case 'Escape':
      e.preventDefault(); flash('clear'); clearAll(); input.focus(); return;
    case 'Backspace':
      e.preventDefault(); flash('back'); backspace(); input.focus(); return;
    case 'ArrowUp':
      e.preventDefault(); browseHistory(1); return;
    case 'ArrowDown':
      e.preventDefault(); browseHistory(-1); return;
    case '?':
      e.preventDefault(); help.showModal(); return;
  }

  if (e.key.length === 1 && TYPABLE.test(e.key)) {
    if (e.key === ' ' && onControl) return;
    e.preventDefault();
    flash(keyToButton.get(e.key));
    input.focus();
    insert(e.key.replace('*', '×').replace('/', '÷').replace('-', '−'));
  }
});

// Paste and other native edits (drag & drop, IME) still go through the input event.
input.addEventListener('input', () => {
  state.justEvaluated = false;
  normalize();
  clearError();
  onEdit();
});
// Clicking inside the result to place the cursor means "edit it", not "start over".
input.addEventListener('pointerup', () => { state.justEvaluated = false; });

// ── Other controls ─────────────────────────────────────────────────────────

angleBadge.addEventListener('click', () => { toggleAngle(); input.focus(); });
$('history-clear').addEventListener('click', () => {
  state.history = [];
  state.historyCursor = -1;
  persist();
  renderHistory();
  input.focus();
});
$('help-open').addEventListener('click', () => help.showModal());
$('help-close').addEventListener('click', () => help.close());
help.addEventListener('close', () => input.focus());

// ── Start ──────────────────────────────────────────────────────────────────

renderPad($('science'), SCIENCE);
renderPad($('numpad'), NUMPAD);
refreshFaces();
renderHistory();
input.focus();
