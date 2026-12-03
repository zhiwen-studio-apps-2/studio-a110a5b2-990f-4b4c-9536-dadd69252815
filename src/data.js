import { PREFERRED_CONNECTOR_ID, QUOTES_PATH } from './config.js';
import { normaliseSymbol } from './storage.js';

/** @typedef {import('./types.js').Quote} Quote */
/** @typedef {import('./types.js').ErrorInfo} ErrorInfo */

/**
 * @param {unknown} v
 * @returns {v is number}
 */
function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
}

/**
 * First finite number found under any alias, else null.
 * @param {Record<string, unknown>} row
 * @param {string[]} keys
 * @returns {number|null}
 */
function pickNum(row, keys) {
    for (const k of keys) if (isNum(row[k])) return /** @type {number} */ (row[k]);
    return null;
}

/**
 * Connects to HERE connectors (public/connectors.js defines window.here).
 * Rejects with ERROR_APPSTUDIO_CONNECTORS_UNAVAILABLE outside HERE Enterprise Browser.
 */
export async function connectToHere() {
    const here = /** @type {any} */ (window).here;
    if (!here || typeof here.connect !== 'function') {
        const err = new Error('connectors unavailable');
        /** @type {any} */ (err).code = 'ERROR_APPSTUDIO_CONNECTORS_UNAVAILABLE';
        throw err;
    }
    return here.connect();
}

/**
 * @param {any} connectors
 * @returns {Promise<{ id: string, name: string }>} chosen REST connector
 */
export async function pickConnector(connectors) {
    const list = await connectors.list();
    const rest = Array.isArray(list) ? list.filter((c) => c && c.kind === 'rest' && typeof c.connectorId === 'string') : [];
    const chosen = rest.find((c) => c.connectorId === PREFERRED_CONNECTOR_ID) || rest[0];
    if (!chosen) {
        const err = new Error('no connector');
        /** @type {any} */ (err).code = 'NO_MARKET_DATA_CONNECTOR';
        throw err;
    }
    return { id: chosen.connectorId, name: typeof chosen.name === 'string' ? chosen.name : 'Market data' };
}

/**
 * Accepts a bare array or an object wrapping one under data/quotes/results.
 * @param {unknown} body
 * @returns {unknown[]|null}
 */
function extractRows(body) {
    if (Array.isArray(body)) return body;
    if (body && typeof body === 'object') {
        const o = /** @type {Record<string, unknown>} */ (body);
        for (const k of ['data', 'quotes', 'results']) if (Array.isArray(o[k])) return /** @type {unknown[]} */ (o[k]);
    }
    return null;
}

/**
 * Drops rows without a valid symbol or finite last price, keeps the last row per
 * symbol, derives change figures when only previous close is supplied.
 * @param {unknown[]} rows
 * @param {string[]} wanted
 * @returns {Quote[]}
 */
export function sanitizeQuotes(rows, wanted) {
    const allowed = new Set(wanted);
    /** @type {Map<string, Quote>} */
    const bySymbol = new Map();
    for (const raw of rows) {
        if (!raw || typeof raw !== 'object') continue;
        const row = /** @type {Record<string, unknown>} */ (raw);
        const symbol = normaliseSymbol(row.symbol ?? row.ticker);
        if (!symbol || !allowed.has(symbol)) continue;
        const last = pickNum(row, ['last', 'price', 'lastPrice', 'last_price', 'close']);
        if (last === null) continue;
        const prevClose = pickNum(row, ['prevClose', 'previousClose', 'previous_close', 'prev_close']);
        let change = pickNum(row, ['change', 'chg', 'priceChange']);
        let changePct = pickNum(row, ['changePct', 'change_percent', 'changePercent', 'changesPercentage', 'pctChange', 'pct_change']);
        if (change === null && prevClose !== null) change = last - prevClose;
        if (changePct === null && change !== null) {
            const base = prevClose !== null ? prevClose : last - change;
            if (base !== 0) changePct = (change / base) * 100;
        }
        const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim().slice(0, 80) : null;
        bySymbol.set(symbol, {
            symbol,
            name,
            last,
            change,
            changePct,
            volume: pickNum(row, ['volume', 'vol']),
            open: pickNum(row, ['open']),
            high: pickNum(row, ['high', 'dayHigh', 'day_high']),
            low: pickNum(row, ['low', 'dayLow', 'day_low']),
            prevClose,
            marketCap: pickNum(row, ['marketCap', 'market_cap', 'mktCap']),
        });
    }
    return [...bySymbol.values()];
}

/**
 * @param {any} connectors
 * @param {string} connectorId
 * @param {string[]} symbols
 * @returns {Promise<Quote[]>}
 */
export async function fetchQuotes(connectors, connectorId, symbols) {
    const res = await connectors.fetch(connectorId, QUOTES_PATH, {
        query: { symbols: symbols.join(',') },
        headers: { accept: 'application/json' },
    });
    if (!res.ok) {
        const err = new Error('HTTP ' + res.status);
        /** @type {any} */ (err).status = res.status;
        throw err;
    }
    const rows = extractRows(await res.json());
    if (!rows) {
        const err = new Error('unexpected response shape');
        /** @type {any} */ (err).code = 'BAD_SHAPE';
        throw err;
    }
    return sanitizeQuotes(rows, symbols);
}

/**
 * Maps a rejection to the UI state defined by the error contract.
 * @param {any} err
 * @param {string} connectorName
 * @returns {ErrorInfo}
 */
export function classifyError(err, connectorName) {
    const code = err && typeof err.code === 'string' ? err.code : '';
    switch (code) {
        case 'ERROR_APPSTUDIO_CONNECTOR_USER_NOT_AUTHORIZED':
            return { kind: 'connect', title: 'Connect your data source', message: 'Connect ' + connectorName + ' in Manage Connectors, then come back.' };
        case 'ERROR_APPSTUDIO_CONNECTORS_UNAVAILABLE':
            return { kind: 'error', title: 'Open this app in HERE Enterprise Browser', message: 'Market data connectors are only available there.' };
        case 'ERROR_APPSTUDIO_CONNECTORS_NOT_ENABLED':
            return { kind: 'error', title: 'Connectors are off', message: 'This app is not set up to use connectors.' };
        case 'ERROR_APPSTUDIO_CONNECTOR_NOT_ASSIGNED':
            return { kind: 'error', title: 'No access', message: "You don't have access to " + connectorName + '.' };
        case 'ERROR_APPSTUDIO_CONNECTORS_DISABLED':
            return { kind: 'error', title: 'Connectors are off', message: 'Connectors are turned off for this organization.' };
        case 'ERROR_APPSTUDIO_CONNECTOR_RESPONSE_TOO_LARGE':
            return { kind: 'error', title: 'Too much data', message: 'Try a shorter watchlist.' };
        case 'NO_MARKET_DATA_CONNECTOR':
            return { kind: 'error', title: 'No market data connector', message: 'Ask an admin to grant a market data connector to this app.' };
        case 'BAD_SHAPE':
            return { kind: 'error', title: 'Unexpected data', message: 'The data source returned an unrecognised response.' };
        default:
            return { kind: 'error', title: "Couldn't load prices", message: 'Something went wrong fetching market data. Please retry.' };
    }
}
