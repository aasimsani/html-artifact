// refresh = page: the page re-runs a source in DuckDB-WASM over the rows of earlier sources, so an input
// with open values, or a click on a bar, can drive the query. Needs network for the DuckDB-WASM download.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const ORDERS = `<script type="text/source" data-id="orders">
query = select * from (values ('2026-01-01', 'EU', 100), ('2026-01-02', 'EU', 50), ('2026-01-01', 'US', 300),
  ('2026-01-02', 'US', 20), ('2026-01-03', 'APAC', 70)) t(day, region, revenue)
</script>`;
const PAGE = `${ORDERS}
<script type="text/source" data-id="by_region">
query = select region, sum(revenue) as revenue from orders group by 1
</script>
<p><label>Smallest order <input type="number" name="min" value="0"></label></p>
<script type="text/source" data-id="picked">
query   = select count(*) as "Orders", sum(revenue) as "Revenue" from orders where revenue >= $min and ($region is null or region = $region)
refresh = page
</script>
<figure class="chart" data-source="by_region" data-mark="bar" data-x="region" data-y="revenue" data-select="region">
  <figcaption>Revenue by region. Click a bar to filter the totals.</figcaption></figure>
<dl class="stats" data-source="picked" data-format="Revenue:$,.0f"></dl>`;

const problemsOf = body => { const problems = []; build(doc(body), { problems }); return problems; };
const snapshot = (html, id) => JSON.parse(html.match(new RegExp(`data-snapshot="${id}"[^>]*>([\\s\\S]*?)</script>`))[1]);

let fx, browser;
before(async () => { fx = fixture(doc(PAGE), 'page'); browser = await launch(); });
after(() => browser.close());

test('the build runs a page source once with the inputs defaults and an unset selection', () => {
  const snap = snapshot(readFileSync(fx.file, 'utf8'), 'picked');
  assert.equal(snap.refresh, 'page');
  assert.deepEqual(snap.params, ['min', 'region']);
  assert.deepEqual(snap.rows, [[5, 540]]);
  assert.match(readFileSync(fx.file, 'utf8'), /<rect class="bar s0" data-value="US"/);
});

test('a source that reads an open input or a chart selection must be refresh = page', () => {
  const open = problemsOf(`${ORDERS}<input type="number" name="min" value="0">
<script type="text/source" data-id="big">\nquery = select * from orders where revenue >= $min\n</script>`);
  assert.match(open.join('\n'), /source "big": \$min comes from an input with open values.*refresh = page/);
  const withFrom = problemsOf(`<input type="number" name="min" value="0">
<script type="text/source" data-id="big">\nfrom = file x.csv\nquery = select * from src where n >= $min\nrefresh = page\n</script>`);
  assert.match(withFrom.join('\n'), /source "big": refresh = page reads only earlier sources/);
});

const STATE = `(() => ({
  stats: [...document.querySelectorAll('.stats dd')].map(d => d.textContent).join(' '),
  note: document.querySelector('[data-note="picked"] summary').textContent,
  pressed: [...document.querySelectorAll('.chart rect[aria-pressed="true"]')].map(r => r.dataset.value).join(),
}))()`;
const until = async (p, expr, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 200))) if (await p.eval(expr)) return;
  throw new Error(`timed out waiting for ${expr}`);
};

test('an open input and a bar click re-run the source in the page', async () => {
  const p = await browser.open(fx.url);
  await p.eval(`(() => { const i = document.querySelector('input[name="min"]'); i.value = '60'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(p, `document.querySelector('.stats dd').textContent === '3'`);
  const min = await p.eval(STATE);
  await p.eval(`document.querySelector('.chart rect[data-value="US"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await until(p, `document.querySelector('.stats dd').textContent === '1'`);
  const us = await p.eval(STATE);
  await p.eval(`document.querySelector('.chart rect[data-value="US"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await until(p, `document.querySelector('.stats dd').textContent === '3'`);
  const cleared = await p.eval(STATE);
  await p.close();
  assert.equal(min.stats, '3 $470');
  assert.match(min.note, /picked · 1 row · min=60 · in page/);
  assert.equal(us.stats, '1 $300');
  assert.equal(us.pressed, 'US');
  assert.match(us.note, /min=60, region=US · in page/);
  assert.equal(cleared.pressed, '');
});

test('when DuckDB-WASM cannot load, the block keeps its snapshot and says it is stale', async () => {
  const p = await browser.open(fx.url);
  await p.eval(`(() => {
    document.head.insertAdjacentHTML('beforeend', '<meta name="duckdb-wasm" content="http://127.0.0.1:9/missing.mjs">');
    const i = document.querySelector('input[name="min"]'); i.value = '60'; i.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await until(p, `/stale/.test(document.querySelector('[data-note="picked"] summary').textContent)`, 10000);
  const s = await p.eval(STATE);
  await p.close();
  assert.equal(s.stats, '5 $540');
});

test('a page with a selectable chart passes verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});
