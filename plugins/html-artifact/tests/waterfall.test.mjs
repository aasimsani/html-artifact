import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criticalPath, parseTrace, renderWaterfall } from '../skills/html-artifact/scripts/waterfall.mjs';

const path = spans => criticalPath(spans).map(s => `${s.id}[${s.from},${s.to}]`).join(' ');

test('the critical path walks back from the root end through the last-finishing child', () => {
  const spans = [
    { id: 'A', start: 0, end: 100 },
    { id: 'B', parent: 'A', start: 5, end: 40 },
    { id: 'C', parent: 'A', start: 10, end: 70 },
    { id: 'D', parent: 'C', start: 20, end: 60 },
    { id: 'E', parent: 'A', start: 75, end: 95 },
  ];
  assert.equal(path(spans), 'A[0,10] C[10,20] D[20,60] C[60,70] A[70,75] E[75,95] A[95,100]');
});

test('a child that runs past its parent is clipped to the parent', () => {
  assert.equal(path([{ id: 'A', start: 0, end: 100 }, { id: 'B', parent: 'A', start: 50, end: 120 }]), 'A[0,50] B[50,100]');
});

test('a consumer under a producer is left off the critical path', () => {
  const spans = [
    { id: 'A', start: 0, end: 100 },
    { id: 'P', parent: 'A', start: 0, end: 90, kind: 'producer' },
    { id: 'Q', parent: 'P', start: 10, end: 90, kind: 'consumer' },
  ];
  assert.equal(path(spans), 'P[0,90] A[90,100]');
});

const T0 = 1700000000000000000n;
const ns = n => String(T0 + BigInt(n));
const otlpSpan = (spanId, parentSpanId, name, from, to, extra = {}) => ({
  traceId: 'aa', spanId, parentSpanId, name, kind: 2, startTimeUnixNano: ns(from), endTimeUnixNano: ns(to), ...extra,
});
const OTLP = { resourceSpans: [
  { resource: { attributes: [{ key: 'service.name', value: { stringValue: 'gateway' } }] },
    scopeSpans: [{ spans: [otlpSpan('01', '', 'GET /checkout', 0, 120e6), otlpSpan('02', '01', 'auth', 2e6, 10e6)] }] },
  { resource: { attributes: [{ key: 'service.name', value: { stringValue: 'orders' } }] },
    scopeSpans: [{ spans: [
      otlpSpan('03', '01', 'load cart', 12e6, 60e6),
      otlpSpan('04', '01', 'charge card', 62e6, 118e6, { status: { code: 2 }, kind: 3 }),
      otlpSpan('05', '03', 'SELECT cart', 20e6, 58e6),
    ] }] },
] };

test('OTLP JSON becomes spans with services, nanosecond offsets and error status', () => {
  const { spans, problems } = parseTrace(JSON.stringify(OTLP));
  assert.deepEqual(problems, []);
  const s = Object.fromEntries(spans.map(x => [x.name, x]));
  assert.equal(s['GET /checkout'].parent, undefined);
  assert.equal(s['GET /checkout'].start, 0);
  assert.equal(s['GET /checkout'].end, 120e6);
  assert.equal(s['SELECT cart'].parent, '03');
  assert.equal(s['load cart'].service, 'orders');
  assert.equal(s['charge card'].error, true);
  assert.equal(s['charge card'].kind, 'client');
});

const JAEGER = { traceID: 'bb', processes: { p1: { serviceName: 'web' }, p2: { serviceName: 'queue' } }, spans: [
  { spanID: 'x1', operationName: 'publish', references: [], startTime: 1000, duration: 500, processID: 'p1', tags: [{ key: 'span.kind', value: 'producer' }] },
  { spanID: 'x2', operationName: 'consume', references: [{ refType: 'CHILD_OF', spanID: 'x1' }], startTime: 1100, duration: 300, processID: 'p2', tags: [{ key: 'error', value: true }] },
] };

test('Jaeger JSON reads as a bare trace or wrapped in data', () => {
  for (const json of [JAEGER, { data: [JAEGER] }]) {
    const { spans, problems } = parseTrace(JSON.stringify(json));
    assert.deepEqual(problems, []);
    const [a, b] = spans;
    assert.deepEqual([a.service, a.name, a.kind, a.start, a.end], ['web', 'publish', 'producer', 0, 500e3]);
    assert.deepEqual([b.parent, b.service, b.start, b.end, b.error], ['x1', 'queue', 100e3, 400e3, true]);
  }
});

test('JSON that is neither OTLP nor Jaeger is a problem', () => {
  assert.match(parseTrace('{"spans": 3}').problems[0], /OTLP|Jaeger/);
});

// Each drawn row as { cls, title, name, nameX, bar: {x, y, w}, crit: [{x, w}], dur }, read back from the SVG.
const rows = html => [...html.matchAll(/<g class="(span[^"]*)"><title>([^<]*)<\/title><text class="name" x="([\d.]+)" y="[\d.]+">([^<]*)<\/text><rect class="bar" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"[^>]*\/>((?:<rect class="crit"[^>]*\/>)*)<text class="dur"[^>]*>([^<]*)<\/text><\/g>/g)]
  .map(([, cls, title, nameX, name, x, y, w, crit, dur]) => ({ cls, title, name, nameX: +nameX, bar: { x: +x, y: +y, w: +w }, dur,
    crit: [...crit.matchAll(/x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].map(([, cx, cw]) => ({ x: +cx, w: +cw })) }));

test('rows go depth first with children by start time, indented 12px a level', () => {
  const { html, problems } = renderWaterfall(JSON.stringify(OTLP), { caption: 'Checkout trace' });
  assert.deepEqual(problems, []);
  const r = rows(html);
  assert.deepEqual(r.map(x => x.name), ['gateway · GET /checkout', 'gateway · auth', 'orders · load cart', 'orders · SELECT cart', 'orders · charge card']);
  assert.equal(r[3].nameX - r[2].nameX, 12);
  assert.equal(r[1].bar.y - r[0].bar.y, 20);
});

test('a bar starts at its offset on the shared axis and is as long as its duration', () => {
  const r = rows(renderWaterfall(JSON.stringify(OTLP)).html);
  const [root, auth] = r;
  assert.equal(root.bar.x, 240);
  assert.equal(root.bar.w, 600);
  assert.equal(auth.bar.x, 250);
  assert.equal(auth.bar.w, 40);
  assert.equal(auth.dur, '8 ms');
});

test('a very short span still draws 2px wide', () => {
  const json = structuredClone(OTLP);
  json.resourceSpans[0].scopeSpans[0].spans[1].endTimeUnixNano = ns(2e6 + 1000);
  assert.equal(rows(renderWaterfall(JSON.stringify(json)).html)[1].bar.w, 2);
});

test('the critical path draws as a strip over the segments of each bar it covers', () => {
  const r = Object.fromEntries(rows(renderWaterfall(JSON.stringify(OTLP)).html).map(x => [x.name.split(' · ')[1], x]));
  assert.deepEqual(r['charge card'].crit, [{ x: 550, w: 280 }]);
  assert.equal(r.auth.crit.length, 1);
  assert.equal(r['GET /checkout'].crit.length, 4);
});

test('an error span gets the err class and says so in its label', () => {
  const r = rows(renderWaterfall(JSON.stringify(OTLP)).html).find(x => x.name.endsWith('charge card'));
  assert.match(r.cls, /\berr\b/);
  assert.match(r.dur, /^error · 56 ms$/);
});

test('the axis ticks step by 1, 2 or 5 in a readable unit', () => {
  const { html } = renderWaterfall(JSON.stringify(OTLP));
  const ticks = [...html.matchAll(/<text class="tick"[^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
  assert.deepEqual(ticks, ['0 ms', '20 ms', '40 ms', '60 ms', '80 ms', '100 ms', '120 ms']);
});

test('services get a legend when there is more than one', () => {
  const { html } = renderWaterfall(JSON.stringify(OTLP));
  assert.match(html, /<p class="legend">.*gateway.*orders/);
  const one = structuredClone(OTLP);
  one.resourceSpans.pop();
  assert.doesNotMatch(renderWaterfall(JSON.stringify(one)).html, /swatch c\d/);
});

test('more than 60 rows folds spans below a depth into their parent, with a problem', () => {
  const spans = [otlpSpan('r', '', 'root', 0, 100)];
  for (let i = 0; i < 10; i++) {
    spans.push(otlpSpan(`c${i}`, 'r', `child ${i}`, i, i + 10));
    for (let j = 0; j < 8; j++) spans.push(otlpSpan(`c${i}g${j}`, `c${i}`, `leaf ${j}`, i, i + 1));
  }
  const json = { resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [{ spans }] }] };
  const { html, problems } = renderWaterfall(JSON.stringify(json));
  const r = rows(html);
  assert.equal(r.length, 11);
  assert.match(r[1].name, /\+8$/);
  assert.match(problems[0], /91 spans/);
});

test('the figure is an image named by its caption with a span table as text', () => {
  const { html } = renderWaterfall(JSON.stringify(OTLP), { caption: 'Checkout trace' });
  assert.match(html, /<svg [^>]*role="img" aria-label="Checkout trace"/);
  const alt = html.match(/<details class="alt"><summary>As text<\/summary>([\s\S]*)<\/details>/)[1];
  assert.match(alt, /<tr><td>orders<\/td><td>charge card<\/td><td>62 ms<\/td><td>56 ms<\/td><td>✓<\/td><\/tr>/);
  assert.match(alt, /<tr><td>gateway<\/td><td>auth<\/td><td>2 ms<\/td><td>8 ms<\/td><td>✓<\/td><\/tr>/);
});

test('a span with a missing timestamp is a problem, not a crash', () => {
  const json = { resourceSpans: [{ scopeSpans: [{ spans: [{ spanId: '1', name: 'x' }] }] }] };
  assert.match(parseTrace(JSON.stringify(json)).problems[0], /could not be read/);
});
