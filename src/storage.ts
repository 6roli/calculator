/**
 * Keeps settings, memory and history between visits in the browser's localStorage.
 * Nothing leaves the device. Bad or missing data falls back to the defaults.
 */
export interface HistoryEntry {
  expr: string;
  result: string;
  value: number;
  /** The formula as a tree (fractions, exponents…), see editor.ts. Older entries have only `expr`. */
  doc?: unknown;
  /** An equation: `result` is the solution as text ("2", "±2", "±60 + 360k"), `value` the one kept in Ans. */
  eq?: boolean;
}

export interface Saved {
  angle: 'deg' | 'rad';
  ans: number;
  memory: number;
  history: HistoryEntry[];
}

const KEY = 'calculator:v1';
const DEFAULTS: Saved = { angle: 'deg', ans: 0, memory: 0, history: [] };

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw || typeof raw !== 'object') return structuredClone(DEFAULTS);
    return {
      angle: raw.angle === 'rad' ? 'rad' : 'deg',
      ans: isNum(raw.ans) ? raw.ans : 0,
      memory: isNum(raw.memory) ? raw.memory : 0,
      history: Array.isArray(raw.history)
        ? raw.history.filter(
            (h): h is HistoryEntry =>
              !!h && typeof h.expr === 'string' && typeof h.result === 'string' && isNum(h.value),
          )
        : [],
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function save(data: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* private mode or storage full: the calculator still works, it just forgets */
  }
}
