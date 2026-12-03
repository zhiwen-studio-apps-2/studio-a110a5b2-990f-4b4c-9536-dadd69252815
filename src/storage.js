import { COLUMNS, DEFAULT_COLUMNS, DEFAULT_SYMBOLS, MAX_SYMBOLS, STORAGE_KEY } from './config.js';

/** @typedef {import('./types.js').Prefs} Prefs */

const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-^=]{0,11}$/;

/**
 * @param {unknown} raw
 * @returns {string|null} upper-case valid ticker or null
 */
export function normaliseSymbol(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim().toUpperCase();
    return SYMBOL_RE.test(s) ? s : null;
}

/**
 * @param {unknown[]} list
 * @returns {string[]} unique, valid, capped
 */
export function cleanSymbols(list) {
    const out = [];
    for (const item of list) {
        const s = normaliseSymbol(item);
        if (s && !out.includes(s)) out.push(s);
        if (out.length >= MAX_SYMBOLS) break;
    }
    return out;
}

/** @returns {string[]} */
function cleanColumns(list) {
    const known = new Set(COLUMNS.map((c) => c.id));
    const picked = Array.isArray(list) ? list.filter((c) => typeof c === 'string' && known.has(c)) : [];
    for (const col of COLUMNS) {
        if (col.locked && !picked.includes(col.id)) picked.unshift(col.id);
    }
    // keep canonical column order
    const order = COLUMNS.map((c) => c.id);
    return [...new Set(picked)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** @returns {Prefs} */
export function defaultPrefs() {
    return { symbols: [...DEFAULT_SYMBOLS], columns: [...DEFAULT_COLUMNS], sort: null };
}

/** @returns {Prefs} */
export function loadPrefs() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return defaultPrefs();
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object') return defaultPrefs();
        const symbols = Array.isArray(data.symbols) ? cleanSymbols(data.symbols) : [...DEFAULT_SYMBOLS];
        const columns = cleanColumns(data.columns ?? DEFAULT_COLUMNS);
        let sort = null;
        const s = data.sort;
        if (s && typeof s === 'object' && COLUMNS.some((c) => c.id === s.key) && (s.dir === 'asc' || s.dir === 'desc')) {
            sort = { key: s.key, dir: s.dir };
        }
        return { symbols, columns, sort };
    } catch {
        return defaultPrefs();
    }
}

/** @param {Prefs} prefs */
export function savePrefs(prefs) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
        // storage unavailable (sandboxed preview) — preferences last for the session only
    }
}

export { cleanColumns };
