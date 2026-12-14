// html-artifact serve: the page's refresh = serve sources re-run on each request, behind a token, on
// 127.0.0.1 only. The page swaps in the fresh rows and falls back to its snapshot when the server is gone.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '../skills/html-artifact/scripts/serve.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { doc } from './helpers.mjs';
import { build } from '../skills/html-artifact/scripts/build.mjs';

const PAGE = `
<div class="ask" data-id="region" data-default="EU">
  <p><b>Show which region?</b></p>
  <label><input type="radio" name="region" value="EU"> EU</label>
  <label><input type="radio" name="region" value="US"> US</label>
</div>
<script type="text/source" data-id="daily">
from    = file sales.csv
query   = select day, sum(revenue) as revenue from src where region = $region group by 1 order by 1
refresh = serve
</script>
<script type="text/source" data-id="total">
query   = select sum(revenue) as "Revenue" from daily
refresh = serve
</script>
<script type="text/source" data-id="fixed">
query = select 1 as n
</script>
<table data-source="daily" data-sortable></table>
<dl class="stats" data-source="total" data-format="Revenue:$,.0f"></dl>`;

let root, srv, browser;
const csv = 'day,region,revenue\n2026-01-01,EU,100\n2026-01-02,EU,50\n2026-01-01,US,300\n';
before(async () => {
  root = mkdtempSync(join(tmpdir(), 'ha-serve-'));
  writeFileSync(join(root, 'sales.csv'), csv);
  writeFileSync(join(root, 'page.src.html'), doc(PAGE));
  srv = await serve(join(root, 'page.src.html'), { root });
  browser = await launch();
});
after(() => { srv.close(); browser.close(); });

const url = (path, token = srv.token) => `${srv.origin}${path}${path.includes('?') ? '&' : '?'}token=${token}`;
const json = async path => { const r = await fetch(url(path)); return { status: r.status, body: r.status === 200 ? await r.json() : null }; };
const STATE = `(() => ({
  stat: document.querySelector('.stats dd').textContent,
  rows: document.querySelectorAll('table[data-source] tbody tr').length,
  note: document.querySelector('[data-note="total"] summary').textContent,
}))()`;

test('the server answers only with its token and only to a local Host header', async () => {
  assert.equal((await fetch(`${srv.origin}/`)).status, 403);
  assert.equal((await fetch(url('/', 'wrong'))).status, 403);
  const page = await fetch(url('/'));
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<script data-component="live"/);
  const foreign = await new Promise(done => get(url('/'), { headers: { Host: 'evil.example' } }, r => { r.resume(); done(r.statusCode); }));
  assert.equal(foreign, 403);
  assert.match(srv.url, /^http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]{20,}$/);
});

test('a named query re-runs with the request params and the sources it reads', async () => {
  const us = await json('/q/daily?region=US');
  assert.equal(us.status, 200);
  assert.deepEqual(us.body.rows, [['2026-01-01', 300]]);
  assert.deepEqual(us.body.columns.map(c => c.name), ['day', 'revenue']);
  appendFileSync(join(root, 'sales.csv'), '2026-01-03,EU,25\n');
  assert.deepEqual((await json('/q/total?region=EU')).body.rows, [[175]]);
});

test('the server refuses queries the page does not mark for serving and answers it does not offer', async () => {
  assert.equal((await json('/q/fixed')).status, 404);
  assert.equal((await json('/q/nope')).status, 404);
  assert.equal((await json('/q/daily?region=APAC')).status, 400);
  assert.equal((await fetch(`${srv.origin}/q/daily?region=EU`)).status, 403);
});

test('the served page shows the server rows on load and when the answer changes', async () => {
  appendFileSync(join(root, 'sales.csv'), '2026-01-04,US,1000\n');
  const p = await browser.open(srv.url);
  await new Promise(r => setTimeout(r, 500));
  const eu = await p.eval(STATE);
  await p.eval(`document.querySelector('input[name="region"][value="US"]').click()`);
  await new Promise(r => setTimeout(r, 500));
  const us = await p.eval(STATE);
  await p.close();
  assert.equal(eu.stat, '$175');
  assert.equal(us.stat, '$1,300');
  assert.equal(us.rows, 2);
  assert.doesNotMatch(us.note, /stale/);
  assert.match(us.note, /total · 1 row · region=US · live/);
});

test('without the server the page keeps its snapshot and says it is stale', async () => {
  const file = join(root, 'offline.html');
  writeFileSync(file, build(doc(PAGE), { root }));
  const p = await browser.open(pathToFileURL(file).href);
  await new Promise(r => setTimeout(r, 300));
  const s = await p.eval(STATE);
  await p.close();
  assert.match(s.note, /stale/);
  assert.equal(s.rows, 3);
});

test('when the server stops, a changed answer falls back to the snapshot and says it is stale', async () => {
  const short = await serve(join(root, 'page.src.html'), { root });
  const p = await browser.open(short.url);
  await new Promise(r => setTimeout(r, 500));
  short.close();
  await p.eval(`document.querySelector('input[name="region"][value="US"]').click()`);
  await new Promise(r => setTimeout(r, 500));
  const s = await p.eval(STATE);
  await p.close();
  assert.match(s.note, /region=US · stale/);
});

test('a page with stale notes passes verify in both themes at both widths', async () => {
  const file = join(root, 'stale.html');
  writeFileSync(file, build(doc(PAGE), { root }));
  const [r] = await verify([file]);
  assert.deepEqual(r.problems, []);
});
