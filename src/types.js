/**
 * @typedef {Object} Quote
 * @property {string} symbol            Upper-case ticker
 * @property {string|null} name         Display name
 * @property {number} last              Last price (required)
 * @property {number|null} change       Absolute change vs previous close
 * @property {number|null} changePct    Percent change (1.5 means +1.5%)
 * @property {number|null} volume       Shares traded
 * @property {number|null} open
 * @property {number|null} high         Day high
 * @property {number|null} low          Day low
 * @property {number|null} prevClose
 * @property {number|null} marketCap
 */

/**
 * @typedef {Object} ColumnDef
 * @property {string} id
 * @property {string} label
 * @property {1|2|3} pri        Container-width priority: 1 always, 2 from ~400px, 3 from ~560px
 * @property {boolean} locked   Cannot be hidden by the user
 * @property {'left'|'right'} align
 */

/**
 * @typedef {Object} SortState
 * @property {string} key
 * @property {'asc'|'desc'} dir
 */

/**
 * @typedef {Object} Prefs
 * @property {string[]} symbols
 * @property {string[]} columns   Visible column ids, in display order
 * @property {SortState|null} sort
 */

/**
 * @typedef {Object} ErrorInfo
 * @property {'connect'|'error'} kind
 * @property {string} title
 * @property {string} message
 */

export {};
