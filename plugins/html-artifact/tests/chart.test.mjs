import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const SOURCES = `<script type="text/source" data-id="daily">
query = select day::date as day, region, revenue from (values
  ('2026-01-01', 'EU', 120), ('2026-01-02', 'EU', 90), ('2026-01-03', 'EU', 140), ('2026-01-04', 'EU', 160),
  ('2026-01-01', 'US', 200), ('2026-01-02', 'US', 210), ('2026-01-03', 'US', 180), ('2026-01-04', 'US', 230)
) t(day, region, revenue)
</script>
<script type="text/source" data-id="by_region">
query = select region, sum(revenue) as revenue from daily group by 1
</script>
<script type="text/source" data-id="latency">
query = select * from (values (10, 120.5), (20, 180.0), (30, 260.25), (40, 310.0)) t(rps, p95_ms)
</script>`;

const CHARTS = `
<figure class="chart" data-source="daily" data-mark="line" data-x="day" data-y="revenue" data-series="region" data-format="revenue:$,.0f">
  <figcaption>US revenue stays above EU on every day.</figcaption></figure>
<figure class="chart" data-source="daily" data-mark="area" data-x="day" data-y="revenue" data-series="region">
  <figcaption>Both regions grow over four days.</figcaption></figure>
<figure class="chart" data-source="by_region" data-mark="bar" data-x="region" data-y="revenue" data-format="revenue:$,.0f">
  <figcaption>US earns more than EU.</figcaption></figure>
<figure class="chart" data-source="latency" data-mark="dot" data-x="rps" data-y="p95_ms">
  <figcaption>Latency rises with load.</figcaption></figure>`;

let fx, browser, html;
const problems = [];
before(async () => {
  html = build(doc(SOURCES + CHARTS), { problems });
  fx = fixture(doc(SOURCES + CHARTS), 'charts');
  browser = await launch();
});
after(() => browser.close());

const figures = () => [...html.matchAll(/<figure class="chart"[^>]*>([\s\S]*?)<\/figure>/g)].map(m => m[1]);

test('every chart builds without problems and names its picture after its caption', () => {
  assert.deepEqual(problems, []);
  for (const f of figures()) {
    const caption = f.match(/<figcaption>\s*([\s\S]*?)<\/figcaption>/)[1].trim();
    assert.match(f, new RegExp(`<svg[^>]*role="img"[^>]*aria-label="${caption}"`));
  }
});

test('a line chart draws one line per series and labels each line end', () => {
  const line = figures()[0];
  assert.equal((line.match(/class="line s\d"/g) || []).length, 2);
  assert.match(line, />EU \$160</);
  assert.match(line, />US \$230</);
});

test('an area chart fills from a zero baseline', () => {
  const area = figures()[1];
  assert.equal((area.match(/class="area s\d"/g) || []).length, 2);
  assert.match(area, /class="tick y"[^>]*>0</);
});

test('a bar chart sorts its bars, starts at zero and labels each bar end', () => {
  const bar = figures()[2];
  const values = [...bar.matchAll(/class="value"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.deepEqual(values, ['$820', '$510']);
  const xs = [...bar.matchAll(/<rect class="bar s0" x="([\d.]+)"/g)].map(m => +m[1]);
  assert.ok(xs.every(x => x === xs[0]), 'every bar starts at the same zero line');
});

test('a dot chart draws one dot per row on numeric axes', () => {
  assert.equal((figures()[3].match(/<circle class="dot/g) || []).length, 4);
});

test('charts pass verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

test('a chart keeps 12px text on a phone by scrolling inside its own box', async () => {
  const p = await browser.open(fx.url, { width: 400 });
  const r = await p.eval(`(() => { const s = document.querySelector('.chart .scroll'); return { over: document.documentElement.scrollWidth - innerWidth, inner: s.scrollWidth > s.clientWidth }; })()`);
  await p.close();
  assert.ok(r.over <= 0, JSON.stringify(r));
  assert.ok(r.inner, 'the chart scrolls inside its box');
});

test('a chart with a missing column, an unknown mark or too many series is a problem', () => {
  const bad = [];
  build(doc(SOURCES
    + '<figure class="chart" data-source="daily" data-mark="pie" data-x="day" data-y="revenue"><figcaption>x</figcaption></figure>'
    + '<figure class="chart" data-source="daily" data-mark="line" data-x="day" data-y="profit"><figcaption>x</figcaption></figure>'
    + '<script type="text/source" data-id="seven">\nquery = select i as x, i as y, i as g from range(7) t(i)\n</script>'
    + '<figure class="chart" data-source="seven" data-mark="line" data-x="x" data-y="y" data-series="g"><figcaption>x</figcaption></figure>'), { problems: bad });
  assert.equal(bad.length, 3, bad.join('\n'));
  assert.match(bad[0], /data-mark="pie".*line, area, bar, dot/);
  assert.match(bad[1], /no column "profit"/);
  assert.match(bad[2], /7 series, more than 6/);
});
