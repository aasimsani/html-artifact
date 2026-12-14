// Pure render functions that turn a snapshot into HTML. The build runs them in Node, and
// components/data.js inlines this file so a page re-renders a block with the same code.
// Keep it free of imports and of anything a browser lacks.

export const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const NUMBER_TYPE = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|DOUBLE|REAL|DECIMAL|NUMERIC)/;

// A small d3-style number format: an optional prefix, "," for grouping, ".N" for decimals, "%" to
// multiply by 100, and an optional suffix. "$,.0f" gives $12,598 and ".1%" gives 12.5%.
export function format(v, fmt) {
  if (typeof v !== 'number' || !fmt) return v === null || v === undefined ? '' : String(v);
  const [, pre, group, digits, kind, post] = fmt.match(/^([^,.%\d]*)(,?)(?:\.(\d+))?([f%]?)(.*)$/);
  const n = (kind === '%' ? v * 100 : v).toLocaleString('en-US', {
    useGrouping: !!group, minimumFractionDigits: digits ? +digits : 0, maximumFractionDigits: digits ? +digits : 20,
  });
  return `${pre}${n}${kind === '%' ? '%' : ''}${post}`;
}

// data-format="revenue:$,.0f; share:.1%" maps column names to formats.
export const parseFormats = text => Object.fromEntries((text || '').split(';')
  .map(f => f.split(/:(.*)/s).map(x => x.trim())).filter(([k, v]) => k && v));

export function renderTable(snap, fmt) {
  const num = snap.columns.map(c => NUMBER_TYPE.test(c.type));
  const th = snap.columns.map((c, i) => `<th${num[i] ? ' class="num"' : ''}>${esc(c.name)}</th>`).join('');
  const tr = snap.rows.map(r => `<tr>${r.map((v, i) => `<td${num[i] ? ' class="num"' : ''}>${esc(format(v, fmt[snap.columns[i].name]))}</td>`).join('')}</tr>`).join('');
  return `<thead><tr>${th}</tr></thead><tbody>${tr}</tbody>`;
}

// A stats list shows the first row, one stat per column, so the query names each stat with its alias.
export const renderStats = (snap, fmt) => snap.columns.map((c, i) => `<div><dt>${esc(c.name)}</dt><dd>${esc(format(snap.rows[0]?.[i], fmt[c.name]))}</dd></div>`).join('');

// rows = data.issues names the list of records inside a connector's payload. An empty path is the payload itself.
export const pick = (payload, path) => (path || '').split('.').filter(Boolean).reduce((o, k) => o?.[k], payload);

export const rowObjects = snap => snap.rows.map(r => Object.fromEntries(snap.columns.map((c, i) => [c.name, r[i]])));

// The provenance line under a bound block: the source, its rows, the variant shown, and when it ran.
const asof = iso => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
// `mode` is "live" when a server sent the rows and "stale" when the page wanted a server and fell back.
export const noteSummary = (snap, key, mode) => `${snap.id} · ${snap.rows.length} row${snap.rows.length === 1 ? '' : 's'}${key ? ` · ${key.replace(/&/g, ', ')}` : ''}${mode ? ` · ${mode}` : ''} · as of ${asof(snap.asof)}`;
export const note = (snap, key) => `<details class="source-note" data-note="${esc(snap.id)}"><summary>${esc(noteSummary(snap, key))}</summary>`
  + `<pre><code class="language-sql">${esc(snap.query || `select * from ${snap.id}`)}</code></pre></details>`;
