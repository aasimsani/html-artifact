// Chart overlays: reference lines, event markers, bands and dashed series, plus the heat mark.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { renderChart } from '../skills/html-artifact/scripts/chart.mjs';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const snap = (id, cols, rows) => ({ id, columns: cols.map(([name, type]) => ({ name, type })), rows });
// Request latency every five minutes from 14:00, with three percentiles.
const LATENCY = snap('lat', [['ts', 'TIMESTAMP'], ['p50', 'DOUBLE'], ['p95', 'DOUBLE'], ['p99', 'DOUBLE']],
  [0, 5, 10, 15, 20, 25, 30].map((m, i) => [`2026-03-02 14:${String(m).padStart(2, '0')}:00`, 100 + i * 10, 180 + i * 20, 260 + i * 40]));
const EVENTS = snap('ev', [['ts', 'TIMESTAMP'], ['label', 'VARCHAR'], ['kind', 'VARCHAR']], [
  ['2026-03-02 14:20:00', 'mitigated', 'fix'],
  ['2026-03-02 14:05:00', 'detected', 'alert'],
  ['2026-03-02 14:06:00', 'paged', 'alert'],
  ['2026-03-02 14:02:00', 'v2.3', 'deploy'],
]);
const line = (opts, s = LATENCY) => renderChart(s, { mark: 'line', x: 'ts', y: 'p50', caption: 'Latency', ...opts });
const attrs = (svg, re) => [...svg.matchAll(re)].map(m => m[1]);

test('a reference line is dashed, labelled at the left and inside the y range', () => {
  const { svg, problems } = line({ refs: 'SLO 300:300; page:500:crit' });
  assert.deepEqual(problems, []);
  assert.equal((svg.match(/<line class="ref[ "]/g) || []).length, 2);
  assert.match(svg, /<line class="ref t-crit"/);
  // The data tops out at 160, so the axis must grow to show the 500 line.
  assert.ok(attrs(svg, /class="tick y"[^>]*>([\d,.]+)</g).some(v => +v.replace(/,/g, '') >= 500));
  const left = +svg.match(/<line class="axis" x1="([\d.]+)"/)[1];
  const lx = +svg.match(/<text class="ref-label[^"]*" x="([\d.]+)"[^>]*>SLO 300</)[1];
  assert.ok(lx > left && lx < left + 20, `label x ${lx} sits at the left of the plot, which starts at ${left}`);
});

test('a reference that is not label:value[:tone] is a problem', () => {
  assert.match(line({ refs: 'SLO 300' }).problems.join(), /data-refs="SLO 300".*label:value/);
  assert.match(line({ refs: 'a:1:purple' }).problems.join(), /tone "purple"/);
});

test('bands fill between two columns, and the narrower band is darker and drawn on top', () => {
  const { svg, problems } = line({ bands: 'p50:p99; p50:p95' });
  assert.deepEqual(problems, []);
  const bands = attrs(svg, /<path class="band (b\d)"/g);
  assert.deepEqual(bands, ['b0', 'b1'], 'the wide p50–p99 band comes first and lighter');
  assert.ok(svg.indexOf('class="band') < svg.indexOf('class="line'), 'bands sit under the line');
  assert.match(svg, /<ul class="key bands">.*b1.*p50–p95.*<\/ul>/s);
  assert.match(line({ bands: 'p50:p999' }).problems.join(), /no column "p999"/);
});

test('data-dashed draws the named series dashed', () => {
  const { svg } = line({ y: 'p95,p99', dashed: 'p99' });
  assert.match(svg, /<path class="line s1 dashed"/);
  assert.doesNotMatch(svg, /<path class="line s0 dashed"/);
  assert.doesNotMatch(line({}).svg, /dashed/, 'a single unnamed series stays solid without data-dashed');
});

test('events draw numbered badges in time order and a legend that maps number to label and time', () => {
  const { svg, problems } = line({ events: EVENTS });
  assert.deepEqual(problems, []);
  assert.deepEqual(attrs(svg, /<text class="badge-n"[^>]*>(\d+)</g), ['1', '2', '3']);
  assert.equal((svg.match(/<circle class="badge"[^>]*r="9"/g) || []).length, 3);
  assert.equal((svg.match(/<line class="event-rule"/g) || []).length, 3);
  assert.match(svg, /<ul class="key events"><li>1 · detected · 14:05<\/li><li>2 · paged · 14:06<\/li><li>3 · mitigated · 14:20<\/li>/);
  // An intraday x axis reads in hours and minutes.
  assert.match(svg, /class="tick x"[^>]*>14:00</);
});

test('a deploy draws a short tick on the x axis and no badge', () => {
  const { svg } = line({ events: EVENTS });
  assert.equal((svg.match(/<line class="deploy"/g) || []).length, 1);
  assert.match(svg, /<li class="deploy">deploy · v2.3 · 14:02<\/li>/);
});

test('badges closer than 20px stack at different heights', () => {
  const { svg } = line({ events: EVENTS });
  const [a, b, c] = [...svg.matchAll(/<circle class="badge" cx="([\d.]+)" cy="([\d.]+)"/g)].map(m => [+m[1], +m[2]]);
  assert.ok(b[0] - a[0] < 20, 'detected and paged are a minute apart');
  assert.notEqual(a[1], b[1]);
  assert.equal(a[1], c[1], 'a badge far from the rest goes back to the first row');
});

test('an event outside the x range is a problem, and the chart still draws the rest', () => {
  const late = snap('ev', [['ts', 'TIMESTAMP'], ['label', 'VARCHAR']], [['2026-03-02 14:05:00', 'detected'], ['2026-03-02 18:00:00', 'closed']]);
  const { svg, problems } = line({ events: late });
  assert.match(problems.join(), /"closed" falls outside/);
  assert.match(svg, /<li>1 · detected · 14:05<\/li><\/ul>/);
});

test('events need a time or number x axis and the columns ts and label', () => {
  const cats = snap('c', [['team', 'VARCHAR'], ['n', 'INTEGER']], [['a', 1], ['b', 2]]);
  assert.match(renderChart(cats, { mark: 'line', x: 'team', y: 'n', events: EVENTS }).problems.join(), /events need a time or number x axis/);
  assert.match(line({ events: snap('ev', [['at', 'TIMESTAMP']], []) }).problems.join(), /columns ts and label/);
});

// Pages served per hour of each weekday, with one hot cell far above the rest.
const HEAT = snap('h', [['hour', 'INTEGER'], ['weekday', 'VARCHAR'], ['n', 'BIGINT']], [
  [0, 'Mon', 2], [1, 'Mon', 0], [2, 'Mon', 5], [0, 'Tue', 3], [2, 'Tue', 4000], [3, 'Wed', 7],
]);
const heat = (s = HEAT, opts = {}) => renderChart(s, { mark: 'heat', x: 'hour', y: 'weekday', value: 'n', caption: 'Pages', ...opts });

test('a heat chart draws one cell per non-zero count on a lightness ramp', () => {
  const { svg, problems } = heat();
  assert.deepEqual(problems, []);
  assert.equal((svg.match(/<rect class="cell"/g) || []).length, 5, 'the zero cell draws nothing');
  assert.match(svg, /<svg[^>]*role="img"[^>]*aria-label="Pages"/);
  // Hours run 0 to 3 even though no row has hour 1 with a count, so every column keeps its place.
  assert.equal(attrs(svg, /class="tick x"[^>]*>(\d+)</g).join(), '0,1,2,3');
  assert.deepEqual(attrs(svg, /class="tick y"[^>]*>(\w+)</g), ['Mon', 'Tue', 'Wed']);
  const t = attrs(svg, /style="--t:(\d+)%"/g).map(Number);
  assert.equal(Math.max(...t), 100);
});

test('a heat chart uses a log scale when counts span more than two decades and says so', () => {
  const { svg } = heat();
  assert.match(svg, /<p class="key heat">[^]*>2<[^]*>4,000<[^]*log scale/);
  const linear = heat(snap('h', HEAT.columns.map(c => [c.name, c.type]), [[0, 'Mon', 10], [1, 'Mon', 40]])).svg;
  assert.doesNotMatch(linear, /log scale/);
});

test('a heat chart carries a table of its top cells as text', () => {
  const { svg } = heat();
  const alt = svg.match(/<details class="alt"><summary>As text<\/summary>([\s\S]*?)<\/details>/)[1];
  assert.match(alt, /<th>hour<\/th><th>weekday<\/th><th>n<\/th>/);
  assert.match(alt, /<tbody><tr><td>2<\/td><td>Tue<\/td><td>4,000<\/td><\/tr>/, 'the hottest cell comes first');
});

test('a heat chart with cells under 6px or without data-value is a problem', () => {
  const wide = snap('w', [['x', 'INTEGER'], ['y', 'VARCHAR'], ['n', 'INTEGER']], Array.from({ length: 200 }, (_, i) => [i, 'a', 1]));
  assert.match(heat(wide, { x: 'x', y: 'y' }).problems.join(), /200 columns.*at most \d+/);
  assert.match(heat(HEAT, { value: undefined }).problems.join(), /data-value/);
});

// The build passes the events source to the chart, and the page runtime keeps every overlay when it re-renders.
const PAGE = `
<div class="ask" data-id="svc" data-default="api">
  <p><b>Which service?</b></p>
  <label><input type="radio" name="svc" value="api"> api</label>
  <label><input type="radio" name="svc" value="web"> web</label>
</div>
<script type="text/source" data-id="lat">
query = select ts::timestamp as ts, p50, p95, p99 from (values
  ('api', '2026-03-02 14:00', 100, 180, 260), ('api', '2026-03-02 14:10', 120, 220, 340), ('api', '2026-03-02 14:20', 140, 260, 420),
  ('web', '2026-03-02 14:00', 90, 150, 200), ('web', '2026-03-02 14:10', 95, 160, 210), ('web', '2026-03-02 14:20', 99, 170, 230)
) t(svc, ts, p50, p95, p99) where svc = $svc order by ts
</script>
<script type="text/source" data-id="ev">
query = select ts::timestamp as ts, label, kind from (values ('2026-03-02 14:05', 'detected', 'alert'), ('2026-03-02 14:12', 'v2.3', 'deploy')) t(ts, label, kind)
</script>
<script type="text/source" data-id="cal">
query = select * from (values (1, 'Mon', 3), (2, 'Mon', 9), (1, 'Tue', 1)) t(week, day, pages)
</script>
<figure class="chart" data-source="lat" data-mark="line" data-x="ts" data-y="p50" data-refs="SLO:300" data-bands="p50:p99; p50:p95" data-events="ev">
  <figcaption>Latency stays under the SLO at the median.</figcaption></figure>
<figure class="chart" data-source="cal" data-mark="heat" data-x="week" data-y="day" data-value="pages">
  <figcaption>Monday of week two had the most pages.</figcaption></figure>`;

let fx, browser, built;
const problems = [];
before(async () => {
  built = build(doc(PAGE), { problems });
  fx = fixture(doc(PAGE), 'overlays');
  browser = await launch();
});
after(() => browser.close());

test('the build draws overlays from a figure\'s attributes and reads events from their own source', () => {
  assert.deepEqual(problems, []);
  assert.match(built, /<line class="ref/);
  assert.match(built, /<path class="band b1"/);
  assert.match(built, /<li>1 · detected · 14:05<\/li>/);
  assert.match(built, /<rect class="cell"/);
  const bad = [];
  build(doc(PAGE.replace('data-events="ev"', 'data-events="nope"')), { problems: bad });
  assert.match(bad.join(), /data-events="nope" names no source/);
});

test('the page runtime redraws a chart with its overlays exactly once', async () => {
  const p = await browser.open(fx.url);
  await p.eval(`document.querySelector('input[value="web"]').click()`);
  await new Promise(r => setTimeout(r, 300));
  const r = await p.eval(`(() => { const f = document.querySelector('figure.chart'); return {
    svgs: f.querySelectorAll('svg').length, keys: f.querySelectorAll('.key').length, refs: f.querySelectorAll('line.ref').length,
    badges: f.querySelectorAll('circle.badge').length, end: [...f.querySelectorAll('text.value')].map(t => t.textContent).join() }; })()`);
  await p.close();
  assert.deepEqual(r, { svgs: 1, keys: 2, refs: 1, badges: 1, end: '99' });
});

test('overlays and the heat mark pass verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});
