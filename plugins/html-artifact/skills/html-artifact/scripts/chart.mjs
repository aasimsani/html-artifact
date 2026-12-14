// Draw a chart from a snapshot as an SVG string, following references/rules/charts.md.
//
//   renderChart(snap, { mark, x, y, series, formats, caption })  →  { svg, problems }
//
// Marks are line, area, bar and dot. A line or area takes one series per data-series value, or per
// column in a comma list of data-y. The SVG keeps its natural size, so its text stays 12px, and
// chart.css lets a wide chart scroll inside its own box. Colours come from classes, so dark mode works.
import { esc, format } from './render.mjs';

const MARKS = ['line', 'area', 'bar', 'dot'];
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
const day = ms => { const d = new Date(ms); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };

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

export function renderChart(snap, { mark, x, y = '', series: by, formats = {}, caption = 'Chart' }) {
  const problems = [];
  const col = Object.fromEntries(snap.columns.map((c, i) => [c.name, i]));
  const ys = y.split(',').map(s => s.trim()).filter(Boolean);
  if (!MARKS.includes(mark)) problems.push(`data-mark="${mark}" is not a chart mark. Use ${MARKS.join(', ')}`);
  for (const c of [x, ...ys, by].filter(Boolean)) if (!(c in col)) problems.push(`the source "${snap.id}" has no column "${c}"`);
  if (!x || !ys.length) problems.push('a chart needs data-x and data-y');
  if (problems.length) return { problems };

  const fmt = v => format(v, formats[ys[0]]);
  const label = `role="img" aria-label="${esc(caption)}"`;
  const wrap = (w, h, body) => ({ problems, svg: `<div class="scroll"><svg viewBox="0 0 ${r1(w)} ${r1(h)}" width="${r1(w)}" height="${r1(h)}" ${label}>${body}</svg></div>` });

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
  const xv = v => (isTime ? Date.parse(v) : isNum ? v : cats.indexOf(String(v)));
  const allY = series.flatMap(s => s.points.map(p => p[1]));
  const allX = series.flatMap(s => s.points.map(p => xv(p[0])));
  const yt = ticks(mark === 'area' ? Math.min(0, ...allY) : Math.min(...allY), Math.max(...allY));
  const endLabel = s => `${s.name ? `${s.name} ` : ''}${fmt(s.points.at(-1)[1])}`;
  const left = PAD + Math.max(...yt.map(v => fmt(v).length)) * CHAR + 6;
  const right = mark === 'dot' ? PAD : Math.max(...series.map(s => endLabel(s).length)) * CHAR + PAD + 6;
  const top = PAD, bottom = H - 30;
  const [x0, x1] = [Math.min(...allX), Math.max(...allX)];
  const sx = v => left + ((xv(v) - x0) / (x1 - x0 || 1)) * (W - left - right);
  const sy = v => bottom - ((v - yt[0]) / (yt.at(-1) - yt[0])) * (bottom - top);

  const grid = yt.map(v => `<line class="grid" x1="${r1(left)}" x2="${r1(W - right)}" y1="${r1(sy(v))}" y2="${r1(sy(v))}"/>${text(left - 8, sy(v) + 4, fmt(v), 'tick y', 'end')}`).join('');
  const xs = isNum ? ticks(x0, x1).filter(v => v >= x0 && v <= x1) : [...new Set(series.flatMap(s => s.points.map(p => p[0])))];
  const every = Math.ceil(xs.length / 6);
  const xLabels = xs.filter((_, i) => i % every === 0)
    .map(v => text(sx(v), bottom + 20, isTime ? day(Date.parse(v)) : isNum ? format(v, formats[x]) : String(v).slice(0, 12), 'tick x', 'middle')).join('');

  const marks = series.map((s, i) => {
    const pts = s.points.map(p => [sx(p[0]), sy(p[1])]);
    const d = pts.map(([px, py], j) => `${j ? 'L' : 'M'}${r1(px)},${r1(py)}`).join('');
    if (mark === 'dot') return pts.map(([px, py]) => `<circle class="dot s${i}" cx="${r1(px)}" cy="${r1(py)}" r="4"/>`).join('');
    const fill = mark === 'area' ? `<path class="area s${i}" d="${d}L${r1(pts.at(-1)[0])},${r1(sy(Math.max(0, yt[0])))}L${r1(pts[0][0])},${r1(sy(Math.max(0, yt[0])))}Z"/>` : '';
    return `${fill}<path class="line s${i}" d="${d}"/>`;
  }).join('');

  // End labels sit beside the last point, nudged apart so two series never print on top of each other.
  let labels = '';
  if (mark !== 'dot') {
    const ends = series.map((s, i) => ({ s, i, y: sy(s.points.at(-1)[1]) + 4 })).sort((a, b) => a.y - b.y);
    ends.forEach((e, k) => { if (k && e.y - ends[k - 1].y < 15) e.y = ends[k - 1].y + 15; });
    labels = ends.map(e => text(W - right + 6, e.y, endLabel(e.s), `value s${e.i}`)).join('');
  }
  return wrap(W, H, `${grid}<line class="axis" x1="${r1(left)}" x2="${r1(W - right)}" y1="${bottom}" y2="${bottom}"/>${xLabels}${marks}${labels}`);
}
