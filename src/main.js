import './styles.css';
import { COLUMNS, DEFAULT_COLUMNS, DEFAULT_SYMBOLS, MAX_SYMBOLS, STALE_AFTER_MS } from './config.js';
import { cleanColumns, cleanSymbols, loadPrefs, normaliseSymbol, savePrefs } from './storage.js';
import { classifyError, connectToHere, fetchQuotes, pickConnector } from './data.js';
import * as fmt from './format.js';
import { broadcastInstrument, broadcastList, hasFdc3, initFdc3, raiseViewChart, tickerFromContext, tickersFromList } from './fdc3.js';

/** @typedef {import('./types.js').Quote} Quote */
/** @typedef {import('./types.js').ColumnDef} ColumnDef */

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const panels = { loading: $('p-loading'), data: $('p-data'), empty: $('p-empty'), error: $('p-error'), connect: $('p-connect') };

/** Single source of truth for panel visibility. */
function showState(state) {
    for (const [key, el] of Object.entries(panels)) el.classList.toggle('is-visible', key === state);
}
showState('loading');

const state = {
    prefs: loadPrefs(),
    /** @type {Map<string, Quote>} */ quotes: new Map(),
    /** @type {any} */ connectors: null,
    connectorId: '',
    connectorName: 'your market data connector',
    /** @type {string|null} */ selected: null,
    filter: '',
    loaded: false,
    updatedAt: 0,
    req: 0,
};

/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}

function persist() {
    savePrefs(state.prefs);
}

/* ---------- Banner ---------- */
let bannerAction = null;
function setBanner(text, actionLabel, onAction) {
    $('banner-text').textContent = text;
    const btn = $('banner-action');
    btn.textContent = actionLabel || '';
    btn.classList.toggle('is-visible', Boolean(actionLabel));
    bannerAction = onAction || null;
    $('banner').classList.add('is-visible');
}
function clearBanner() {
    $('banner').classList.remove('is-visible');
    bannerAction = null;
}
$('banner-action').addEventListener('click', () => {
    const fn = bannerAction;
    clearBanner();
    if (fn) fn();
});
$('banner-close').addEventListener('click', clearBanner);

/* ---------- Empty / error panels ---------- */
let emptyHandler = null;
function showEmpty(title, text, actionLabel, handler) {
    $('empty-title').textContent = title;
    $('empty-text').textContent = text;
    $('empty-action').textContent = actionLabel;
    emptyHandler = handler;
    showState('empty');
}
$('empty-action').addEventListener('click', () => emptyHandler && emptyHandler());
$('error-retry').addEventListener('click', () => refresh());
$('connect-retry').addEventListener('click', () => {
    state.connectors = null;
    refresh();
});

/* ---------- Data ---------- */
async function ensureConnected() {
    if (state.connectors) return;
    const connectors = await connectToHere();
    const picked = await pickConnector(connectors);
    state.connectors = connectors;
    state.connectorId = picked.id;
    state.connectorName = picked.name;
}

function setBusy(busy) {
    $('btn-refresh').classList.toggle('is-busy', busy);
}

async function refresh() {
    const id = ++state.req;
    const symbols = [...state.prefs.symbols];
    if (!symbols.length) {
        state.quotes = new Map();
        render();
        return;
    }
    if (!state.loaded) showState('loading');
    setBusy(true);
    try {
        await ensureConnected();
        const rows = await fetchQuotes(state.connectors, state.connectorId, symbols);
        if (id !== state.req) return;
        state.quotes = new Map(rows.map((q) => [q.symbol, q]));
        state.updatedAt = Date.now();
        state.loaded = true;
        clearBanner();
        render();
    } catch (err) {
        if (id !== state.req) return;
        handleError(err);
    } finally {
        if (id === state.req) setBusy(false);
    }
}

function handleError(err) {
    const code = err && err.code;
    if (code && String(code).startsWith('ERROR_APPSTUDIO_')) state.connectors = null;
    const info = classifyError(err, state.connectorName);
    if (info.kind === 'connect') {
        $('connect-text').textContent = info.message;
        showState('connect');
        return;
    }
    if (state.loaded) {
        setBanner("Couldn't refresh \u2014 showing the last prices received.", 'Retry', refresh);
        updateStatus();
        render();
        return;
    }
    $('error-title').textContent = info.title;
    $('error-text').textContent = info.message;
    showState('error');
}

/* ---------- Rendering ---------- */
/** @returns {ColumnDef[]} */
function visibleColumns() {
    const set = new Set(state.prefs.columns);
    return COLUMNS.filter((c) => set.has(c.id));
}

/** @param {ColumnDef} col @param {Quote|undefined} q */
function sortValue(col, q) {
    if (col.id === 'symbol') return null;
    if (!q) return null;
    if (col.id === 'range') {
        if (q.high === null || q.low === null || q.high <= q.low) return null;
        return (q.last - q.low) / (q.high - q.low);
    }
    const v = q[col.id];
    return typeof v === 'number' && isFinite(v) ? v : null;
}

function buildRows() {
    let rows = state.prefs.symbols.map((symbol) => ({ symbol, quote: state.quotes.get(symbol) }));
    if (state.filter) {
        const f = state.filter;
        rows = rows.filter((r) => r.symbol.toLowerCase().includes(f) || (r.quote && r.quote.name && r.quote.name.toLowerCase().includes(f)));
    }
    const sort = state.prefs.sort;
    if (sort) {
        const col = COLUMNS.find((c) => c.id === sort.key);
        if (col) {
            const dir = sort.dir === 'asc' ? 1 : -1;
            rows = [...rows].sort((a, b) => {
                if (col.id === 'symbol') return a.symbol.localeCompare(b.symbol) * dir;
                const av = sortValue(col, a.quote);
                const bv = sortValue(col, b.quote);
                if (av === null && bv === null) return 0;
                if (av === null) return 1;
                if (bv === null) return -1;
                return (av - bv) * dir;
            });
        }
    }
    return rows;
}

function dirClass(v) {
    if (typeof v !== 'number' || !isFinite(v) || v === 0) return 'flat';
    return v > 0 ? 'pos' : 'neg';
}

/** @param {ColumnDef} col @param {string} symbol @param {Quote|undefined} q */
function buildCell(col, symbol, q) {
    const td = el('td', 'c-' + col.id);
    td.dataset.pri = String(col.pri);
    if (col.align === 'right') td.classList.add('num');
    switch (col.id) {
        case 'symbol': {
            td.append(el('span', 'sym', symbol));
            if (q && q.name) td.append(el('span', 'sym-name', q.name));
            break;
        }
        case 'last':
            td.textContent = q ? fmt.price(q.last) : fmt.price(null);
            break;
        case 'change': {
            td.textContent = q ? fmt.signed(q.change) : fmt.signed(null);
            td.classList.add(dirClass(q ? q.change : null));
            break;
        }
        case 'changePct': {
            const cls = dirClass(q ? q.changePct : null);
            const pill = el('span', 'pill ' + cls);
            const arrow = cls === 'pos' ? '\u25B2 ' : cls === 'neg' ? '\u25BC ' : '';
            pill.textContent = arrow + (q ? fmt.pct(q.changePct) : fmt.pct(null)).replace(/^[+-]/, '');
            td.append(pill);
            break;
        }
        case 'volume':
            td.textContent = q ? fmt.compact(q.volume) : fmt.compact(null);
            break;
        case 'open':
        case 'prevClose':
            td.textContent = q ? fmt.price(q[col.id]) : fmt.price(null);
            break;
        case 'marketCap':
            td.textContent = q ? fmt.compact(q.marketCap) : fmt.compact(null);
            break;
        case 'range': {
            const wrap = el('div', 'range');
            const hasRange = q && q.high !== null && q.low !== null && q.high > q.low;
            if (hasRange) {
                const pos = Math.min(1, Math.max(0, (q.last - q.low) / (q.high - q.low)));
                const track = el('span', 'range-track');
                const dot = el('span', 'range-dot');
                dot.style.left = (pos * 100).toFixed(1) + '%';
                track.append(dot);
                wrap.append(el('span', 'range-lo', fmt.price(q.low)), track, el('span', 'range-hi', fmt.price(q.high)));
                wrap.setAttribute('role', 'img');
                wrap.setAttribute('aria-label', 'Day range ' + fmt.price(q.low) + ' to ' + fmt.price(q.high) + ', last ' + fmt.price(q.last));
            } else {
                wrap.textContent = fmt.price(null);
            }
            td.append(wrap);
            break;
        }
        default:
            td.textContent = '\u2014';
    }
    return td;
}

function renderHead(cols) {
    const head = $('grid-head');
    const tr = el('tr');
    const sort = state.prefs.sort;
    for (const col of cols) {
        const th = el('th', 'c-' + col.id);
        th.dataset.pri = String(col.pri);
        if (col.align === 'right') th.classList.add('num');
        th.setAttribute('scope', 'col');
        const active = sort && sort.key === col.id;
        th.setAttribute('aria-sort', active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
        const btn = el('button', 'th-btn');
        btn.type = 'button';
        btn.append(el('span', '', col.label), el('span', 'th-arrow', active ? (sort.dir === 'asc' ? '\u25B2' : '\u25BC') : ''));
        btn.addEventListener('click', () => toggleSort(col.id));
        th.append(btn);
        tr.append(th);
    }
    const act = el('th', 'c-actions');
    act.setAttribute('scope', 'col');
    const hidden = el('span', 'sr-only', 'Actions');
    act.append(hidden);
    tr.append(act);
    head.replaceChildren(tr);
}

function iconButton(label, pathD, extraClass) {
    const b = el('button', 'icon-btn icon-small act ' + (extraClass || ''));
    b.type = 'button';
    b.setAttribute('aria-label', label);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', pathD);
    svg.append(p);
    b.append(svg);
    return b;
}

function renderTable(rows) {
    const cols = visibleColumns();
    renderHead(cols);
    const body = $('grid-body');
    body.replaceChildren();
    for (const { symbol, quote } of rows) {
        const tr = el('tr', 'row');
        tr.dataset.symbol = symbol;
        tr.tabIndex = 0;
        const selected = state.selected === symbol;
        tr.classList.toggle('is-selected', selected);
        tr.setAttribute('aria-selected', selected ? 'true' : 'false');
        if (!quote) tr.classList.add('no-data');
        for (const col of cols) tr.append(buildCell(col, symbol, quote));

        const actions = el('td', 'c-actions');
        const box = el('div', 'act-box');
        if (hasFdc3()) {
            const chart = iconButton('Open chart for ' + symbol, 'M3 3v18h18M7 15l4-4 3 3 5-6');
            chart.addEventListener('click', (e) => {
                e.stopPropagation();
                raiseViewChart(symbol, quote ? quote.name : null).then((okRaised) => {
                    if (!okRaised) setBanner('No chart app is available for ' + symbol + '.');
                });
            });
            box.append(chart);
        }
        const del = iconButton('Remove ' + symbol, 'M6 6l12 12M18 6L6 18');
        del.addEventListener('click', (e) => {
            e.stopPropagation();
            removeSymbol(symbol);
        });
        box.append(del);
        actions.append(box);
        tr.append(actions);

        tr.addEventListener('click', () => selectSymbol(symbol, true));
        tr.addEventListener('keydown', (e) => {
            if (e.target !== tr) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                selectSymbol(symbol, true);
            }
        });
        body.append(tr);
    }
}

function updateBreadth() {
    let up = 0;
    let down = 0;
    for (const symbol of state.prefs.symbols) {
        const q = state.quotes.get(symbol);
        if (!q || q.changePct === null) continue;
        if (q.changePct > 0) up++;
        else if (q.changePct < 0) down++;
    }
    const show = state.loaded && state.quotes.size > 0;
    $('breadth').hidden = !show;
    $('adv').textContent = '\u25B2 ' + up;
    $('dec').textContent = '\u25BC ' + down;
    $('adv').setAttribute('aria-label', up + ' advancing');
    $('dec').setAttribute('aria-label', down + ' declining');
}

function updateStatus() {
    const s = $('status');
    if (!state.updatedAt) {
        s.textContent = '';
        s.classList.remove('is-stale');
        return;
    }
    const stale = Date.now() - state.updatedAt > STALE_AFTER_MS;
    s.textContent = (stale ? 'Stale \u00B7 ' : 'Updated ') + fmt.time(state.updatedAt);
    s.classList.toggle('is-stale', stale);
}
setInterval(updateStatus, 30000);

function render() {
    updateBreadth();
    updateStatus();
    if (!state.prefs.symbols.length) {
        showEmpty('Your watchlist is empty', 'Add a ticker above to start tracking prices, or load a starter list.', 'Load starter list', () => setSymbols(DEFAULT_SYMBOLS));
        return;
    }
    if (state.loaded && state.quotes.size === 0) {
        showEmpty('No market data returned', 'The data source had no quotes for these symbols. Check the tickers or try again.', 'Retry', refresh);
        return;
    }
    const rows = buildRows();
    if (!rows.length) {
        showEmpty('No matches', 'Nothing in your watchlist matches that filter.', 'Clear filter', () => {
            /** @type {HTMLInputElement} */ ($('filter-input')).value = '';
            state.filter = '';
            render();
        });
        return;
    }
    renderTable(rows);
    showState('data');
}

/* ---------- Actions ---------- */
function toggleSort(key) {
    const cur = state.prefs.sort;
    const first = key === 'symbol' ? 'asc' : 'desc';
    if (!cur || cur.key !== key) state.prefs.sort = { key, dir: first };
    else if (cur.dir === first) state.prefs.sort = { key, dir: first === 'asc' ? 'desc' : 'asc' };
    else state.prefs.sort = null;
    persist();
    render();
}

function selectSymbol(symbol, broadcast) {
    state.selected = symbol;
    render();
    if (broadcast) {
        const q = state.quotes.get(symbol);
        broadcastInstrument(symbol, q ? q.name : null);
    }
}

function setSymbols(list) {
    state.prefs.symbols = cleanSymbols(list);
    persist();
    state.loaded = false;
    state.quotes = new Map();
    refresh();
}

function addSymbols(list) {
    const merged = cleanSymbols([...state.prefs.symbols, ...list]);
    const added = merged.filter((s) => !state.prefs.symbols.includes(s));
    if (!added.length) {
        setBanner(list.length ? 'Already in your watchlist.' : 'Enter a valid ticker such as AAPL or BRK.B.');
        return;
    }
    if (state.prefs.symbols.length + added.length > MAX_SYMBOLS) return;
    state.prefs.symbols = merged;
    persist();
    clearBanner();
    refresh();
}

function removeSymbol(symbol) {
    state.prefs.symbols = state.prefs.symbols.filter((s) => s !== symbol);
    state.quotes.delete(symbol);
    if (state.selected === symbol) state.selected = null;
    persist();
    render();
}

/* ---------- Toolbar ---------- */
const addInput = /** @type {HTMLInputElement} */ ($('add-input'));
$('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const parts = addInput.value.split(/[\s,;]+/).filter(Boolean);
    const valid = parts.map(normaliseSymbol).filter(Boolean);
    if (!valid.length) {
        setBanner('Enter a valid ticker such as AAPL or BRK.B.');
        return;
    }
    addInput.value = '';
    addSymbols(valid);
});

$('filter-input').addEventListener('input', (e) => {
    state.filter = /** @type {HTMLInputElement} */ (e.target).value.trim().toLowerCase().slice(0, 30);
    if (state.loaded) render();
});

$('btn-refresh').addEventListener('click', () => refresh());

const shareBtn = $('btn-share');
if (hasFdc3()) {
    shareBtn.hidden = false;
    shareBtn.addEventListener('click', () => {
        const ok = broadcastList(state.prefs.symbols);
        setBanner(ok ? 'Shared ' + state.prefs.symbols.length + ' symbols with linked widgets.' : "Couldn't share the watchlist.");
    });
}

/* ---------- Column menu ---------- */
const menu = $('col-menu');
const colsBtn = $('btn-cols');
function renderMenu() {
    const list = $('col-list');
    list.replaceChildren();
    const on = new Set(state.prefs.columns);
    for (const col of COLUMNS) {
        const label = el('label', 'menu-item');
        const cb = /** @type {HTMLInputElement} */ (el('input'));
        cb.type = 'checkbox';
        cb.checked = on.has(col.id);
        cb.disabled = col.locked;
        cb.addEventListener('change', () => {
            const next = new Set(state.prefs.columns);
            if (cb.checked) next.add(col.id);
            else next.delete(col.id);
            state.prefs.columns = cleanColumns([...next]);
            persist();
            if (state.loaded) render();
        });
        label.append(cb, el('span', '', col.label));
        list.append(label);
    }
}
function setMenu(open) {
    if (open) renderMenu();
    menu.classList.toggle('is-open', open);
    colsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}
colsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMenu(!menu.classList.contains('is-open'));
});
menu.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.classList.contains('is-open')) {
        setMenu(false);
        colsBtn.focus();
    }
});
$('col-reset').addEventListener('click', () => {
    state.prefs.columns = cleanColumns(DEFAULT_COLUMNS);
    state.prefs.sort = null;
    persist();
    renderMenu();
    if (state.loaded) render();
});

/* ---------- FDC3 (listeners are registered before any async work) ---------- */
let pendingKey = '';
function offerAdd(tickers) {
    const fresh = tickers.filter((t) => !state.prefs.symbols.includes(t));
    if (!fresh.length) return;
    const key = fresh.join(',');
    if (key === pendingKey) return;
    pendingKey = key;
    const label = fresh.length === 1 ? fresh[0] : fresh.length + ' symbols';
    setBanner(label + ' received from a linked widget.', 'Add', () => {
        pendingKey = '';
        addSymbols(fresh);
    });
}

function onInstrument(ctx) {
    const ticker = tickerFromContext(ctx);
    if (!ticker) return;
    if (state.prefs.symbols.includes(ticker)) {
        if (state.selected === ticker) return;
        state.selected = ticker;
        if (state.loaded) {
            render();
            for (const row of document.querySelectorAll('#grid-body tr')) {
                if (/** @type {HTMLElement} */ (row).dataset.symbol === ticker) {
                    row.scrollIntoView({ block: 'nearest' });
                    break;
                }
            }
        }
    } else {
        offerAdd([ticker]);
    }
}

function onInstrumentList(ctx) {
    offerAdd(tickersFromList(ctx));
}

initFdc3({ onInstrument, onInstrumentList });

/* ---------- Boot ---------- */
refresh();
