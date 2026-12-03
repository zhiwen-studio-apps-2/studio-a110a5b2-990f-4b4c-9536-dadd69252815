/** Formatters live only in the UI layer; every one guards against non-finite input. */

const DASH = '\u2014';

/** @param {unknown} v @returns {v is number} */
function ok(v) {
    return typeof v === 'number' && isFinite(v);
}

const priceFmt = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compactFmt = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 2 });

/** @param {unknown} v */
export function price(v) {
    return ok(v) ? priceFmt.format(v) : DASH;
}

/** @param {unknown} v */
export function signed(v) {
    if (!ok(v)) return DASH;
    return (v > 0 ? '+' : '') + priceFmt.format(v);
}

/** @param {unknown} v percent value, 1.5 = 1.5% */
export function pct(v) {
    if (!ok(v)) return DASH;
    return (v > 0 ? '+' : '') + v.toFixed(2) + '%';
}

/** @param {unknown} v */
export function compact(v) {
    return ok(v) ? compactFmt.format(v) : DASH;
}

/** @param {number} ms epoch @returns {string} HH:MM in Europe/London */
export function time(ms) {
    if (!ok(ms)) return DASH;
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }).format(new Date(ms));
}
