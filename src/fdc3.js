/**
 * Thin, hardened wrapper over window.fdc3. Every call is guarded and wrapped;
 * the widget stays fully usable when FDC3 is unavailable (preview, no HERE API access).
 */
import { normaliseSymbol } from './storage.js';

export function hasFdc3() {
    return typeof window.fdc3 !== 'undefined';
}

/**
 * @param {any} ctx
 * @returns {string|null}
 */
export function tickerFromContext(ctx) {
    return normaliseSymbol(ctx && ctx.id ? ctx.id.ticker : null);
}

/**
 * @param {any} ctx
 * @returns {string[]}
 */
export function tickersFromList(ctx) {
    const items = ctx && Array.isArray(ctx.instruments) ? ctx.instruments : [];
    const out = [];
    for (const it of items) {
        const t = tickerFromContext(it);
        if (t && !out.includes(t)) out.push(t);
    }
    return out;
}

/**
 * Registers listeners synchronously at init (before any async work).
 * Handlers must never broadcast.
 * @param {{ onInstrument: (ctx: any) => void, onInstrumentList: (ctx: any) => void }} h
 */
export function initFdc3(h) {
    if (typeof window.fdc3 === 'undefined') return;
    /** @param {() => any} reg */
    const register = (reg) => {
        try {
            Promise.resolve(reg()).catch(() => {});
        } catch {
            // registration failed — widget remains usable without interop
        }
    };
    register(() =>
        window.fdc3.addContextListener('fdc3.instrument', (ctx) => {
            try {
                h.onInstrument(ctx);
            } catch {
                // inner catch
            }
        }),
    );
    register(() =>
        window.fdc3.addContextListener('fdc3.instrumentList', (ctx) => {
            try {
                h.onInstrumentList(ctx);
            } catch {
                // inner catch
            }
        }),
    );
    register(() =>
        window.fdc3.addIntentListener('ViewChart', (ctx) => {
            try {
                h.onInstrument(ctx);
            } catch {
                // inner catch
            }
        }),
    );
}

/**
 * @param {string} ticker
 * @param {string|null} name
 * @returns {Record<string, unknown>}
 */
function instrument(ticker, name) {
    const ctx = { type: 'fdc3.instrument', id: { ticker } };
    if (name) /** @type {any} */ (ctx).name = name;
    return ctx;
}

/** User-action only. */
export function broadcastInstrument(ticker, name) {
    if (!window.fdc3) return;
    try {
        Promise.resolve(window.fdc3.broadcast(instrument(ticker, name))).catch(() => {});
    } catch {
        // ignore
    }
}

/** User-action only. @param {string[]} tickers */
export function broadcastList(tickers) {
    if (!window.fdc3) return false;
    try {
        Promise.resolve(
            window.fdc3.broadcast({
                type: 'fdc3.instrumentList',
                name: 'Watchlist',
                instruments: tickers.map((t) => instrument(t, null)),
            }),
        ).catch(() => {});
        return true;
    } catch {
        return false;
    }
}

/** @returns {Promise<boolean>} true when the intent was raised */
export async function raiseViewChart(ticker, name) {
    if (typeof window.fdc3 === 'undefined') return false;
    try {
        await window.fdc3.raiseIntent('ViewChart', instrument(ticker, name));
        return true;
    } catch {
        return false;
    }
}
