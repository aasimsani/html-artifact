// Draw one trace as a waterfall of spans on a shared time axis, with its critical path marked.
//
//   renderWaterfall(otlpOrJaegerJson, { caption })  →  { html, problems }
//
// The text is OTLP JSON (resourceSpans) or Jaeger JSON (a trace with spans and processes, bare or
// inside data). html holds the SVG, a legend and a text table of the spans.

import { esc } from './render.mjs';

const GUTTER = 240, PLOT = 600, W = GUTTER + PLOT + 80, ROW = 20, AXIS = 28, CHAR = 7.2, MAX_ROWS = 60, COLOURS = 6;
const KINDS = ['unspecified', 'internal', 'server', 'client', 'producer', 'consumer'];
const r2 = n => Math.round(n * 100) / 100;
const num = v => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
const UNITS = [[1e9, 's'], [1e6, 'ms'], [1e3, 'µs']];
const unitOf = ns => UNITS.find(([u]) => ns >= u) ?? UNITS[2];
const time = (ns, [u, name] = unitOf(ns)) => `${num(Math.round(ns / u * 100) / 100)} ${name}`;

// Critical path, as the Jaeger UI computes it. From the root's end, walk back and take the child that
// finished last. Time between children is the parent's own, and a sibling that overlaps the chosen
// child is skipped. Children are clipped to their parent, and a consumer under a producer is left
// out, because the producer doesn't wait for it.
export function criticalPath(spans) {
  const ids = new Set(spans.map(s => s.id));
  const kids = new Map();
  for (const s of spans) if (ids.has(s.parent)) (kids.get(s.parent) ?? kids.set(s.parent, []).get(s.parent)).push(s);
  const children = p => (kids.get(p.id) ?? [])
    .filter(c => !(p.kind === 'producer' && c.kind === 'consumer'))
    .map(c => ({ ...c, start: Math.max(c.start, p.start), end: Math.min(c.end, p.end) }))
    .filter(c => c.end > c.start);
  const out = [];
  const walk = (s, cur) => {
    const cs = children(s);
    for (;;) {
      const c = cs.filter(c => (cur === s.end ? c.end <= cur : c.end < cur)).sort((a, b) => b.end - a.end)[0];
      if (!c) break;
      if (c.end < cur) out.push({ id: s.id, from: c.end, to: cur });
      walk(c, c.end);
      cur = c.start;
    }
    if (cur > s.start) out.push({ id: s.id, from: s.start, to: cur });
  };
  const root = spans.filter(s => !ids.has(s.parent)).sort((a, b) => a.start - b.start)[0];
  if (root) walk(root, root.end);
  return out.sort((a, b) => a.from - b.from);
}

const kindOf = k => (typeof k === 'number' ? KINDS[k] : String(k ?? '').replace(/^SPAN_KIND_/, '').toLowerCase()) || 'unspecified';
const attr = (list, key) => list?.find(a => a.key === key)?.value;

function otlp(json) {
  const out = [];
  for (const rs of json.resourceSpans) {
    const service = attr(rs.resource?.attributes, 'service.name')?.stringValue ?? 'unknown';
    for (const ss of rs.scopeSpans ?? []) for (const s of ss.spans ?? []) {
      out.push({ trace: s.traceId, id: s.spanId, parent: s.parentSpanId || undefined, service, name: s.name, kind: kindOf(s.kind),
        start: BigInt(s.startTimeUnixNano), end: BigInt(s.endTimeUnixNano), error: [2, 'STATUS_CODE_ERROR'].includes(s.status?.code) });
    }
  }
  return out;
}

function jaeger(trace) {
  return trace.spans.map(s => {
    const tag = key => s.tags?.find(t => t.key === key)?.value;
    const ref = s.references?.find(r => r.refType === 'CHILD_OF') ?? s.references?.[0];
    const start = BigInt(s.startTime) * 1000n;
    return { trace: s.traceID ?? trace.traceID, id: s.spanID, parent: ref?.spanID, service: trace.processes?.[s.processID]?.serviceName ?? 'unknown',
      name: s.operationName, kind: kindOf(tag('span.kind')), start, end: start + BigInt(s.duration) * 1000n, error: [true, 'true'].includes(tag('error')) };
  });
}

// Read OTLP or Jaeger JSON into spans whose start and end are nanoseconds after the trace began.
export function parseTrace(text) {
  const problems = [];
  let json;
  try { json = JSON.parse(text); } catch (e) { return { spans: [], problems: [`the trace is not valid JSON: ${e.message}`] }; }
  const trace = json?.data?.[0] ?? json;
  let spans;
  try {
    if (Array.isArray(json?.resourceSpans)) spans = otlp(json);
    else if (Array.isArray(trace?.spans)) spans = jaeger(trace);
    else return { spans: [], problems: ['the JSON is neither OTLP (resourceSpans) nor Jaeger (a trace with spans and processes)'] };
  } catch (e) { return { spans: [], problems: [`a span could not be read: ${e.message}`] }; }
  const first = spans[0]?.trace;
  if (spans.some(s => s.trace !== first)) {
    problems.push('the file holds more than one trace, so only the first is drawn. Export one trace');
    spans = spans.filter(s => s.trace === first);
  }
  const t0 = spans.reduce((m, s) => (s.start < m ? s.start : m), spans[0]?.start ?? 0n);
  return { spans: spans.map(s => ({ ...s, start: Number(s.start - t0), end: Number(s.end - t0) })), problems };
}

// Ticks every 1, 2 or 5 of a power of ten, about six across the axis.
function ticks(span) {
  const raw = span / 6, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw);
  const unit = unitOf(step);
  return Array.from({ length: Math.floor(span / step + 1e-9) + 1 }, (_, i) => ({ t: i * step, label: time(i * step, unit) }));
}

export function renderWaterfall(text, { caption = 'Trace waterfall' } = {}) {
  const { spans, problems } = parseTrace(text);
  if (!spans.length) {
    if (!problems.length) problems.push('the trace holds no spans');
    return { html: null, problems };
  }
  const ids = new Set(spans.map(s => s.id));
  const kids = new Map();
  for (const s of spans) if (ids.has(s.parent)) (kids.get(s.parent) ?? kids.set(s.parent, []).get(s.parent)).push(s);
  const byStart = list => [...list].sort((a, b) => a.start - b.start);
  const order = [];
  const visit = (s, depth) => {
    const before = order.length;
    order.push({ s, depth });
    for (const k of byStart(kids.get(s.id) ?? [])) visit(k, depth + 1);
    order[before].below = order.length - before - 1;
  };
  for (const r of byStart(spans.filter(s => !ids.has(s.parent)))) visit(r, 0);

  // A trace with more than 60 rows keeps the deepest level that still fits, and each row at that
  // level counts the spans folded into it.
  let rows = order;
  if (order.length > MAX_ROWS) {
    let d = 0;
    while (order.filter(o => o.depth <= d + 1).length <= MAX_ROWS) d++;
    rows = order.filter(o => o.depth <= d).slice(0, MAX_ROWS).map(o => ({ ...o, folded: o.depth === d ? o.below : 0 }));
    problems.push(`the trace has ${order.length} spans, more than ${MAX_ROWS} rows, so spans below depth ${d} fold into their parent. Draw one subtree instead`);
  }

  const end = Math.max(...spans.map(s => s.end)) || 1;
  const x = t => GUTTER + t / end * PLOT;
  const crit = criticalPath(spans);
  const onPath = new Set(crit.map(c => c.id));
  const services = [...new Set(order.map(o => o.s.service))];
  const H = AXIS + rows.length * ROW + 4;

  const axis = ticks(end).map(({ t, label }) => `<line class="grid" x1="${r2(x(t))}" y1="${AXIS - 6}" x2="${r2(x(t))}" y2="${H}"/><text class="tick" x="${r2(x(t))}" y="12">${label}</text>`);
  const bars = rows.map(({ s, depth, folded }, i) => {
    const y = AXIS + i * ROW;
    const fit = Math.floor((GUTTER - 16 - depth * 12) / CHAR);
    const full = `${s.service} · ${s.name}${folded ? ` +${folded}` : ''}`;
    const name = full.length <= fit ? full : `${full.slice(0, fit - 2)}..`;
    const bx = x(s.start), bw = Math.max(2, x(s.end) - bx);
    const dur = `${s.error ? 'error · ' : ''}${time(s.end - s.start)}`;
    const tw = dur.length * CHAR;
    // The duration sits after the bar, inside it when there is no room after, or before it otherwise.
    const label = bx + bw + 6 + tw <= W ? `x="${r2(bx + bw + 6)}"` : bw >= tw + 8 ? `x="${r2(bx + 4)}"` : `x="${r2(bx - 6)}" text-anchor="end"`;
    const strips = crit.filter(c => c.id === s.id)
      .map(c => `<rect class="crit" x="${r2(x(c.from))}" y="${y + 13}" width="${r2(Math.max(1, x(c.to) - x(c.from)))}" height="4"/>`).join('');
    const cls = ['span', `c${services.indexOf(s.service) % COLOURS}`, s.error ? 'err' : ''].filter(Boolean).join(' ');
    return `<g class="${cls}"><title>${esc(full)} · ${dur} · starts at ${time(s.start)}</title>`
      + `<text class="name" x="${8 + depth * 12}" y="${y + 10}">${esc(name)}</text>`
      + `<rect class="bar" x="${r2(bx)}" y="${y + 3}" width="${r2(bw)}" height="14"/>${strips}`
      + `<text class="dur" ${label} y="${y + 10}">${dur}</text></g>`;
  });

  const keys = services.length > 1 ? services.map((s, i) => `<span><i class="swatch c${i % COLOURS}"></i>${esc(s)}</span>`) : [];
  keys.push('<span><i class="swatch crit"></i>critical path</span>');
  if (spans.some(s => s.error)) keys.push('<span><i class="swatch err"></i>error</span>');
  const table = '<table><thead><tr><th>Service</th><th>Span</th><th>Start</th><th>Duration</th><th>Critical</th></tr></thead><tbody>'
    + order.map(({ s }) => `<tr><td>${esc(s.service)}</td><td>${esc(s.name)}</td><td>${time(s.start)}</td><td>${time(s.end - s.start)}</td><td>${onPath.has(s.id) ? '✓' : ''}</td></tr>`).join('')
    + '</tbody></table>';
  const html = `<div class="scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(caption)}">\n`
    + `${axis.join('')}\n${bars.join('\n')}\n</svg></div>\n<p class="legend">${keys.join('')}</p>\n`
    + `<details class="alt"><summary>As text</summary>${table}</details>`;
  return { html, problems };
}
