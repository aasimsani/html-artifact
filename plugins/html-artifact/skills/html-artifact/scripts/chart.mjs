// Draw a chart from a snapshot as an SVG string, following references/rules/charts.md.
//
//   renderChart(snap, { mark, x, y, series, formats, caption, refs, bands, dashed, events, value })  →  { svg, problems }
//
// Marks are line, area, bar, dot and heat. A line or area takes one series per data-series value, or per
// column in a comma list of data-y. A line, area or dot chart can also carry reference lines (refs), bands
// between two columns (bands), dashed series (dashed) and event markers from a second snapshot (events).
// A heat chart colours one cell per x and y pair by its value column. The SVG keeps its natural size, so its text stays 12px, and
// chart.css lets a wide chart scroll inside its own box. Colours come from classes, so dark mode works.
import { esc, format } from './render.mjs';

const MARKS = ['line', 'area', 'bar', 'dot', 'heat'];
const TONES = ['crit', 'high', 'med', 'low', 'good', 'q'];
const MAX_BANDS = 3;
const MAX_SERIES = 6;
const CHAR = 7.3; // The width of one 12px monospace character, so labels get room without a browser.
const W = 640, H = 260, PAD = 14;
const r1 = n => Math.round(n * 10) / 10;
const text = (x, y, s, cls, anchor = 'start') => `<text class="${cls}" x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}">${esc(s)}</text>`;

// Ticks at 1, 2 or 5 times a power of ten, covering [lo, hi].
function ticks(lo, hi, count = 5) {
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw);
  const out = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
  if (out.at(-1) < hi) out.push(+(out.at(-1) + step).toFixed(10));
  return out;
}

const DATE = /^\d{4}-\d\d-\d\d/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = t => { const d = new Date(t); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
// DuckDB writes a timestamp as "2026-03-02 14:05:00" with no zone, which Date.parse would read as local time.
const ms = v => { const s = String(v).replace(' ', 'T'); return Date.parse(/T[\d:.]+$/.test(s) ? `${s}Z` : s); };
const hhmm = t => new Date(t).toISOString().slice(11, 16);
// A time axis reads in days, in hours and minutes within one day, or in both when the times span longer.
const clock = times => {
  const span = Math.max(...times) - Math.min(...times);
  if (!times.some(t => t % 864e5)) return day;
  return t => (span < 864e5 ? hhmm(t) : `${day(t)} ${hhmm(t)}`);
};
const list = s => (s || '').split(';').map(t => t.trim()).filter(Boolean);

// Split rows into named series of [x, y] points.
function seriesOf(rows, col, x, ys, by) {
  const out = new Map();
  for (const r of rows) {
    for (const y of ys) {
      const name = by ? String(r[col[by]]) : ys.length > 1 ? y : '';
      if (!out.has(name)) out.set(name, []);
      out.get(name).push([r[col[x]], r[col[y]]]);
    }
  }
  return [...out].map(([name, points]) => ({ name, points }));
}

// The values along one heat axis. Integer buckets fill their whole range, so an empty bucket keeps its place.
function levels(vals) {
  const u = [...new Set(vals)];
  if (!u.every(v => typeof v === 'number')) return u.map(String);
  const lo = Math.min(...u), n = Math.max(...u) - lo + 1;
  return u.every(Number.isInteger) && n <= 1000 ? Array.from({ length: n }, (_, i) => lo + i) : u.sort((a, b) => a - b);
}

// A heat chart draws one cell per x and y pair, darker for a bigger value, and a table of its top cells as text.
function heatChart(snap, col, { x, y, value, formats }, problems, wrap) {
  const at = c => r => r[col[c]];
  const tick = c => v => (typeof v === 'number' ? format(v, formats[c]) : DATE.test(v) ? day(ms(v)) : String(v).slice(0, 12));
  const fv = v => format(v, formats[value] || ',');
  const xs = levels(snap.rows.map(at(x))), ys = levels(snap.rows.map(at(y)));
  const left = PAD + Math.max(...ys.map(v => tick(y)(v).length)) * CHAR + 8;
  const room = W - left - PAD, cw = room / xs.length;
  if (cw < 6) {
    problems.push(`the heat chart on "${snap.id}" has ${xs.length} columns, so each cell is ${r1(cw)}px wide. Bucket data-x wider in the query, to at most ${Math.floor(room / 6)} columns`);
    return { problems };
  }
  const rh = Math.max(18, Math.min(28, Math.floor(200 / ys.length))), top = PAD, bottom = top + ys.length * rh;
  const key = v => (typeof v === 'number' ? v : String(v));
  const cells = snap.rows.filter(r => r[col[value]] > 0);
  const counts = cells.map(at(value)), lo = Math.min(...counts), hi = Math.max(...counts);
  // Counts that span more than two decades get a log scale, or every cell but the hottest would look empty.
  const log = hi / lo > 100;
  const t = c => (hi === lo ? 1 : log ? Math.log(c / lo) / Math.log(hi / lo) : (c - lo) / (hi - lo));
  const rects = cells.map(r => {
    const i = xs.indexOf(key(r[col[x]])), j = ys.indexOf(key(r[col[y]]));
    return `<rect class="cell" x="${r1(left + i * cw)}" y="${top + j * rh}" width="${r1(cw - 1)}" height="${rh - 1}" style="--t:${Math.round(12 + 88 * t(r[col[value]]))}%">`
      + `<title>${esc(`${tick(x)(r[col[x]])} · ${tick(y)(r[col[y]])} · ${fv(r[col[value]])}`)}</title></rect>`;
  }).join('');
  const every = Math.ceil((Math.max(...xs.map(v => tick(x)(v).length)) * CHAR + 8) / cw);
  const xLabels = xs.map((v, i) => (i % every ? '' : text(left + (i + 0.5) * cw, bottom + 20, tick(x)(v), 'tick x', 'middle'))).join('');
  const yLabels = ys.map((v, j) => text(left - 8, top + j * rh + rh / 2 + 4, tick(y)(v), 'tick y', 'end')).join('');
  const legend = counts.length ? `<p class="key heat">${esc(value)} <span>${esc(fv(lo))}</span><span class="ramp" aria-hidden="true"></span><span>${esc(fv(hi))}</span>${log ? ' · log scale' : ''}</p>` : '';
  const top10 = [...cells].sort((a, b) => b[col[value]] - a[col[value]]).slice(0, 10)
    .map(r => `<tr><td>${esc(tick(x)(r[col[x]]))}</td><td>${esc(tick(y)(r[col[y]]))}</td><td>${esc(fv(r[col[value]]))}</td></tr>`).join('');
  const alt = `<details class="alt"><summary>As text</summary><table><thead><tr><th>${esc(x)}</th><th>${esc(y)}</th><th>${esc(value)}</th></tr></thead><tbody>${top10}</tbody></table></details>`;
  return wrap(W, bottom + 30, `${rects}${xLabels}${yLabels}`, legend + alt);
}

export function renderChart(snap, { mark, x, y = '', series: by, formats = {}, caption = 'Chart', refs: refText, bands: bandText, dashed = '', events, value }) {
  const problems = [];
  const col = Object.fromEntries(snap.columns.map((c, i) => [c.name, i]));
  const ys = y.split(',').map(s => s.trim()).filter(Boolean);
  // data-refs="SLO 300:300; page:500:crit" is label:value pairs with an optional tone.
  const refs = list(refText).map(s => {
    const m = s.match(/^(.+?):(-?\d*\.?\d+(?:e-?\d+)?)(?::(\w+))?$/);
    if (!m) problems.push(`data-refs="${s}" needs label:value pairs split by ;, with an optional :tone`);
    else if (m[3] && !TONES.includes(m[3])) problems.push(`the tone "${m[3]}" in data-refs is not one of ${TONES.join(', ')}`);
    return m && { label: m[1].trim(), v: +m[2], tone: m[3] };
  }).filter(Boolean);
  // data-bands="p50:p99; p50:p95" is pairs of low and high columns.
  const bands = list(bandText).map(s => s.split(':').map(c => c.trim()));
  if (bands.some(b => b.length !== 2 || !b[0] || !b[1])) problems.push(`data-bands="${bandText}" needs low:high column pairs split by ;`);
  if (bands.length > MAX_BANDS) problems.push(`data-bands has ${bands.length} bands, more than ${MAX_BANDS}`);
  if (bands.length && by) problems.push('bands draw from one series, so a chart with data-bands takes no data-series');
  if (!MARKS.includes(mark)) problems.push(`data-mark="${mark}" is not a chart mark. Use ${MARKS.join(', ')}`);
  if (mark === 'heat' && !value) problems.push('a heat chart needs data-value, the column that holds each cell\'s count');
  for (const c of [x, ...ys, by, value, ...bands.flat()].filter(Boolean)) if (!(c in col)) problems.push(`the source "${snap.id}" has no column "${c}"`);
  if (!x || !ys.length) problems.push('a chart needs data-x and data-y');
  if (problems.length) return { problems };

  const fmt = v => format(v, formats[ys[0]]);
  const label = `role="img" aria-label="${esc(caption)}"`;
  const wrap = (w, h, body, extra = '') => ({ problems, svg: `<div class="scroll"><svg viewBox="0 0 ${r1(w)} ${r1(h)}" width="${r1(w)}" height="${r1(h)}" ${label}>${body}</svg></div>${extra}` });
  if (mark === 'heat') return heatChart(snap, col, { x, y: ys[0], value, formats }, problems, wrap);

  // A bar chart compares categories, so its bars run sideways, sorted, from a zero line.
  if (mark === 'bar') {
    const rows = [...snap.rows].sort((a, b) => b[col[ys[0]]] - a[col[ys[0]]]);
    const left = PAD + Math.min(30, Math.max(...rows.map(r => String(r[col[x]]).length))) * CHAR;
    const right = Math.max(...rows.map(r => fmt(r[col[ys[0]]]).length)) * CHAR + PAD;
    const max = Math.max(0, ...rows.map(r => r[col[ys[0]]]));
    const sx = v => left + (v / (max || 1)) * (W - left - right);
    const body = rows.map((r, i) => {
      const top = PAD + i * 30, v = r[col[ys[0]]];
      return `<rect class="bar s0" data-value="${esc(r[col[x]])}" x="${r1(left)}" y="${top}" width="${r1(sx(v) - left)}" height="22"/>`
        + text(left - 8, top + 15, String(r[col[x]]).slice(0, 30), 'tick x', 'end')
        + text(sx(v) + 6, top + 15, fmt(v), 'value');
    }).join('');
    return wrap(W, PAD * 2 + rows.length * 30 - 8, `<line class="axis" x1="${r1(left)}" x2="${r1(left)}" y1="${PAD - 4}" y2="${PAD + rows.length * 30 - 4}"/>${body}`);
  }

  const series = seriesOf(snap.rows, col, x, ys, by);
  if (series.length > MAX_SERIES) {
    problems.push(`the chart on "${snap.id}" has ${series.length} series, more than 6. Group the rest in the query`);
    return { problems };
  }
  const xType = snap.columns[col[x]].type;
  const isTime = /DATE|TIMESTAMP/.test(xType) || snap.rows.every(r => DATE.test(String(r[col[x]])));
  const isNum = !isTime && snap.rows.every(r => typeof r[col[x]] === 'number');
  const cats = [...new Set(snap.rows.map(r => String(r[col[x]])))];
  const xv = v => (isTime ? ms(v) : isNum ? v : cats.indexOf(String(v)));
  const allY = [...series.flatMap(s => s.points.map(p => p[1])), ...refs.map(r => r.v), ...snap.rows.flatMap(r => bands.flat().map(c => r[col[c]]))];
  const allX = series.flatMap(s => s.points.map(p => xv(p[0])));
  const [x0, x1] = [Math.min(...allX), Math.max(...allX)];
  const when = isTime ? clock(allX) : v => format(v, formats[x]);

  // Events come from a second source with the columns ts, label and an optional kind.
  let flagged = [], deploys = [];
  if (events) {
    const ec = Object.fromEntries(events.columns.map((c, i) => [c.name, i]));
    if (!('ts' in ec && 'label' in ec)) return { problems: [`the events source "${events.id}" needs the columns ts and label, and kind is optional`] };
    if (!isTime && !isNum) return { problems: [`events need a time or number x axis, and "${x}" holds categories`] };
    const all = events.rows.map(r => ({ at: isTime ? ms(r[ec.ts]) : r[ec.ts], label: String(r[ec.label]), deploy: r[ec.kind] === 'deploy' }))
      .sort((a, b) => a.at - b.at);
    // An event outside the x range is reported but not drawn, so a live page that narrows the range keeps its chart.
    const inside = all.filter(e => e.at >= x0 && e.at <= x1);
    for (const e of all) if (!inside.includes(e)) problems.push(`the event "${e.label}" falls outside the chart's x range`);
    flagged = inside.filter(e => !e.deploy);
    deploys = inside.filter(e => e.deploy);
  }

  const yt = ticks(mark === 'area' ? Math.min(0, ...allY) : Math.min(...allY), Math.max(...allY));
  const endLabel = s => `${s.name ? `${s.name} ` : ''}${fmt(s.points.at(-1)[1])}`;
  const left = PAD + Math.max(...yt.map(v => fmt(v).length)) * CHAR + 6;
  const right = mark === 'dot' ? PAD : Math.max(...series.map(s => endLabel(s).length)) * CHAR + PAD + 6;
  const px = t => left + ((t - x0) / (x1 - x0 || 1)) * (W - left - right);
  const sx = v => px(xv(v));
  // Each badge takes the highest row where no earlier badge sits within 20px, and the plot starts below the rows.
  flagged.forEach((e, n) => {
    e.n = n + 1;
    e.x = px(e.at);
    for (e.k = 0; flagged.slice(0, n).some(o => o.k === e.k && Math.abs(o.x - e.x) < 20); e.k++);
  });
  const badgeRows = flagged.length && Math.max(...flagged.map(e => e.k)) + 1;
  const top = PAD + (badgeRows ? badgeRows * 20 + 4 : 0), bottom = H - 30;
  const sy = v => bottom - ((v - yt[0]) / (yt.at(-1) - yt[0])) * (bottom - top);

  const grid = yt.map(v => `<line class="grid" x1="${r1(left)}" x2="${r1(W - right)}" y1="${r1(sy(v))}" y2="${r1(sy(v))}"/>${text(left - 8, sy(v) + 4, fmt(v), 'tick y', 'end')}`).join('');
  const xs = isNum ? ticks(x0, x1).filter(v => v >= x0 && v <= x1) : [...new Set(series.flatMap(s => s.points.map(p => p[0])))];
  const every = Math.ceil(xs.length / 6);
  const xLabels = xs.filter((_, i) => i % every === 0)
    .map(v => text(sx(v), bottom + 20, isTime ? when(ms(v)) : isNum ? format(v, formats[x]) : String(v).slice(0, 12), 'tick x', 'middle')).join('');

  // The widest band is drawn first and lightest, so each narrower band sits on top and darker.
  const spread = ([lo, hi]) => snap.rows.reduce((sum, r) => sum + r[col[hi]] - r[col[lo]], 0);
  const ranked = [...bands].sort((a, b) => spread(b) - spread(a));
  const bandPaths = ranked.map(([lo, hi], i) => {
    const pts = [...snap.rows.map(r => [sx(r[col[x]]), sy(r[col[hi]])]), ...snap.rows.map(r => [sx(r[col[x]]), sy(r[col[lo]])]).reverse()];
    return `<path class="band b${i}" d="${pts.map(([a, b], j) => `${j ? 'L' : 'M'}${r1(a)},${r1(b)}`).join('')}Z"/>`;
  }).join('');
  const refLines = refs.map(r => {
    const tone = r.tone ? ` t-${r.tone}` : '';
    return `<line class="ref${tone}" x1="${r1(left)}" x2="${r1(W - right)}" y1="${r1(sy(r.v))}" y2="${r1(sy(r.v))}"/>${text(left + 6, sy(r.v) - 5, r.label, `ref-label${tone}`)}`;
  }).join('');
  const rules = flagged.map(e => `<line class="event-rule" x1="${r1(e.x)}" x2="${r1(e.x)}" y1="${PAD + 18 + e.k * 20}" y2="${bottom}"/>`).join('')
    + deploys.map(e => `<line class="deploy" x1="${r1(px(e.at))}" x2="${r1(px(e.at))}" y1="${bottom - 6}" y2="${bottom + 6}"/>`).join('');
  const badges = flagged.map(e => `<circle class="badge" cx="${r1(e.x)}" cy="${PAD + 9 + e.k * 20}" r="9"/>${text(e.x, PAD + 13 + e.k * 20, String(e.n), 'badge-n', 'middle')}`).join('');

  const dash = new Set(dashed.split(',').map(s => s.trim()).filter(Boolean));
  const marks = series.map((s, i) => {
    const pts = s.points.map(p => [sx(p[0]), sy(p[1])]);
    const d = pts.map(([px, py], j) => `${j ? 'L' : 'M'}${r1(px)},${r1(py)}`).join('');
    if (mark === 'dot') return pts.map(([px, py]) => `<circle class="dot s${i}" cx="${r1(px)}" cy="${r1(py)}" r="4"/>`).join('');
    const fill = mark === 'area' ? `<path class="area s${i}" d="${d}L${r1(pts.at(-1)[0])},${r1(sy(Math.max(0, yt[0])))}L${r1(pts[0][0])},${r1(sy(Math.max(0, yt[0])))}Z"/>` : '';
    return `${fill}<path class="line s${i}${dash.has(s.name) ? ' dashed' : ''}" d="${d}"/>`;
  }).join('');

  // End labels sit beside the last point, nudged apart so two series never print on top of each other.
  let labels = '';
  if (mark !== 'dot') {
    const ends = series.map((s, i) => ({ s, i, y: sy(s.points.at(-1)[1]) + 4 })).sort((a, b) => a.y - b.y);
    ends.forEach((e, k) => { if (k && e.y - ends[k - 1].y < 15) e.y = ends[k - 1].y + 15; });
    labels = ends.map(e => text(W - right + 6, e.y, endLabel(e.s), `value s${e.i}`)).join('');
  }
  // The keys below the chart name each band and map each badge number to its event, so they are also its text.
  const bandKey = ranked.length ? `<ul class="key bands">${ranked.map(([lo, hi], i) => `<li><span class="swatch b${i}" aria-hidden="true"></span>${esc(lo)}–${esc(hi)}</li>`).join('')}</ul>` : '';
  const eventKey = flagged.length || deploys.length ? `<ul class="key events">${flagged.map(e => `<li>${e.n} · ${esc(e.label)} · ${esc(when(e.at))}</li>`).join('')}`
    + `${deploys.map(e => `<li class="deploy">deploy · ${esc(e.label)} · ${esc(when(e.at))}</li>`).join('')}</ul>` : '';
  return wrap(W, H, `${grid}${bandPaths}${refLines}${rules}<line class="axis" x1="${r1(left)}" x2="${r1(W - right)}" y1="${bottom}" y2="${bottom}"/>${xLabels}${marks}${badges}${labels}`, bandKey + eventKey);
}
