/** @typedef {import('./types.js').ColumnDef} ColumnDef */

/**
 * Market-data connector. The preferred id is used when the viewer is entitled
 * to it, otherwise the first REST connector returned by connectors.list().
 * ASSUMPTION: the quotes endpoint below must match the connector's documented
 * route; adjust QUOTES_PATH / field aliases in data.js if it differs.
 */
export const PREFERRED_CONNECTOR_ID = '00000000-0000-4000-8000-000000004125';
export const QUOTES_PATH = '/v1/quotes';

export const STORAGE_KEY = 'here.watchlist.v1';
export const MAX_SYMBOLS = 50;
export const STALE_AFTER_MS = 5 * 60 * 1000;

export const DEFAULT_SYMBOLS = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'TSLA'];

/** @type {ColumnDef[]} */
export const COLUMNS = [
    { id: 'symbol', label: 'Symbol', pri: 1, locked: true, align: 'left' },
    { id: 'last', label: 'Last', pri: 1, locked: true, align: 'right' },
    { id: 'changePct', label: 'Chg %', pri: 1, locked: false, align: 'right' },
    { id: 'change', label: 'Chg', pri: 2, locked: false, align: 'right' },
    { id: 'volume', label: 'Volume', pri: 3, locked: false, align: 'right' },
    { id: 'range', label: 'Day range', pri: 3, locked: false, align: 'right' },
    { id: 'open', label: 'Open', pri: 3, locked: false, align: 'right' },
    { id: 'prevClose', label: 'Prev close', pri: 3, locked: false, align: 'right' },
    { id: 'marketCap', label: 'Mkt cap', pri: 3, locked: false, align: 'right' },
];

export const DEFAULT_COLUMNS = ['symbol', 'last', 'changePct', 'change', 'volume', 'range'];
