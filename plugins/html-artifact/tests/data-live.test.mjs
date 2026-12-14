// The page runtime: when the reader changes an input that a query's $param reads, every block bound to
// that source re-renders from the snapshot's matching variant.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const PAGE = `
<div class="ask" data-id="region" data-default="EU">
  <p><b>Show which region?</b></p>
  <label><input type="radio" name="region" value="EU"> EU</label>
  <label><input type="radio" name="region" value="US"> US</label>
</div>
<script type="text/source" data-id="daily">
query = select day::date as day, revenue from (values
  ('2026-01-01', 'EU', 120), ('2026-01-02', 'EU', 90), ('2026-01-03', 'EU', 140),
  ('2026-01-01', 'US', 200), ('2026-01-02', 'US', 210), ('2026-01-03', 'US', 180), ('2026-01-04', 'US', 230)
) t(day, region, revenue) where region = $region order by day
</script>
<script type="text/source" data-id="total">
query = select sum(revenue) as "Revenue", count(*) as "Days" from daily
</script>
<figure class="chart" data-source="daily" data-mark="line" data-x="day" data-y="revenue" data-format="revenue:$,.0f">
  <figcaption>Daily revenue for the chosen region.</figcaption></figure>
<table data-source="daily" data-sortable></table>
<dl class="stats" data-source="total" data-format="Revenue:$,.0f"></dl>
<div class="explorer" data-source="daily"></div>
<p>The region earned <data data-bind="total.Revenue" data-format="$,.0f"></data> in total.</p>`;

let fx, plain, browser;
before(async () => {
  fx = fixture(doc(PAGE), 'live');
  plain = fixture(doc('<script type="text/source" data-id="one">\nquery = select 1 as n\n</script><table data-source="one"></table>'), 'static');
  browser = await launch();
});
after(() => browser.close());

const STATE = `(() => ({
  rows: document.querySelectorAll('table[data-source] tbody tr').length,
  count: document.querySelector('.table-tools .count').textContent,
  stat: document.querySelector('.stats dd').textContent,
  bound: document.querySelector('data[data-bind]').textContent,
  explorer: document.querySelector('.exp-count').textContent,
  label: [...document.querySelectorAll('.chart text.value')].map(t => t.textContent).join(' '),
  note: document.querySelector('[data-note="daily"] summary').textContent,
  notes: [...document.querySelectorAll('[data-note="daily"] summary')].map(s => s.textContent.split(' · ')[2]),
}))()`;

test('only a page whose sources take params gets the runtime', () => {
  assert.match(readFileSync(fx.file, 'utf8'), /<script data-component="live"/);
  assert.doesNotMatch(readFileSync(plain.file, 'utf8'), /<script data-component="live"/);
});

test('choosing another answer re-renders every block bound to the source', async () => {
  const p = await browser.open(fx.url);
  const before = await p.eval(STATE);
  await p.eval(`document.querySelector('input[name="region"][value="US"]').click()`);
  const after = await p.eval(STATE);
  await p.close();
  assert.deepEqual(before, { rows: 3, count: '3 of 3 rows', stat: '$350', bound: '$350', explorer: before.explorer, label: '$140', note: before.note, notes: ['region=EU', 'region=EU', 'region=EU'] });
  assert.match(before.explorer, /^3 of 3 rows/);
  assert.match(before.note, /daily · 3 rows · region=EU/);
  assert.equal(after.rows, 4);
  assert.equal(after.count, '4 of 4 rows');
  assert.equal(after.stat, '$820');
  assert.equal(after.bound, '$820');
  assert.match(after.explorer, /^4 of 4 rows/);
  assert.equal(after.label, '$230');
  assert.match(after.note, /daily · 4 rows · region=US/);
  assert.deepEqual(after.notes, ['region=US', 'region=US', 'region=US']);
});

test('a saved answer re-renders the blocks when the page opens again', async () => {
  const p = await browser.open(fx.url);
  await p.eval(`document.querySelector('input[name="region"][value="US"]').click()`);
  await p.eval('location.reload()');
  await new Promise(r => setTimeout(r, 400));
  const r = await p.eval(STATE);
  await p.close();
  assert.equal(r.stat, '$820');
});

test('a page with live blocks passes verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});
