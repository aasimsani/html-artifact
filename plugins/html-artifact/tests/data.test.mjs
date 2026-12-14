import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { doc } from './helpers.mjs';

// A temp repo with the files a source reads. `files` maps a relative path to its contents.
const repo = (files = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'ha-data-'));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  return dir;
};
const ORDERS = 'day,region,revenue\n2026-01-01,EU,100\n2026-01-02,US,250\n2026-01-03,EU,50\n';
const source = (id, lines) => `<script type="text/source" data-id="${id}">\n${lines}\n</script>`;
const snapshot = (html, id) => {
  const m = html.match(new RegExp(`<script type="application/json" data-snapshot="${id}"[^>]*>([\\s\\S]*?)</script>`));
  return m && JSON.parse(m[1]);
};
const run = (body, files) => {
  const problems = [];
  const html = build(doc(body), { root: repo(files), problems });
  return { html, problems };
};

test('a file source runs its query and the page embeds the result as a snapshot', () => {
  const { html, problems } = run(source('orders', 'from  = file orders.csv\nquery = select region, sum(revenue) as revenue from src group by 1 order by 1'), { 'orders.csv': ORDERS });
  assert.deepEqual(problems, []);
  const snap = snapshot(html, 'orders');
  assert.deepEqual(snap.columns.map(c => c.name), ['region', 'revenue']);
  assert.deepEqual(snap.rows, [['EU', 150], ['US', 250]]);
  assert.match(snap.asof, /^\d{4}-\d\d-\d\dT/);
  assert.doesNotMatch(html, /type="text\/source"/);
});

test('sqlite and duckdb files attach read-only, so the query names their tables', async () => {
  const dir = repo();
  const { DatabaseSync } = await import('node:sqlite');
  const lite = new DatabaseSync(join(dir, 'app.db'));
  lite.exec("create table users (name text, plan text); insert into users values ('ana','pro'), ('bo','free')");
  lite.close();
  execFileSync('duckdb', [join(dir, 'wh.duckdb'), '-c', 'create table events as select 1 as n union all select 2'], { env: { ...process.env, AI_AGENT: '' } });
  const problems = [];
  const html = build(doc(source('users', 'from  = sqlite app.db\nquery = select name from users where plan = \'pro\'')
    + source('events', 'from  = duckdb wh.duckdb\nquery = select sum(n) as total from events')), { root: dir, problems });
  assert.deepEqual(problems, []);
  assert.deepEqual(snapshot(html, 'users').rows, [['ana']]);
  assert.deepEqual(snapshot(html, 'events').rows, [[3]]);
});

test('a url source reads a CSV over http', async () => {
  // The server runs in its own process, because the build blocks this one while DuckDB runs.
  const server = spawn(process.execPath, ['-e', `require('http').createServer((q, r) => r.end(${JSON.stringify(ORDERS)})).listen(0, function () { console.log(this.address().port); })`]);
  const [port] = await once(server.stdout, 'data');
  try {
    const { html, problems } = run(source('remote', `from  = url http://127.0.0.1:${String(port).trim()}/orders.csv\nquery = select count(*) as n from src`));
    assert.deepEqual(problems, []);
    assert.deepEqual(snapshot(html, 'remote').rows, [[3]]);
  } finally { server.kill(); }
});

test('a run source reads the CSV or JSON a script writes to stdout', () => {
  const { html, problems } = run(
    source('py', 'from  = run rows.py\nquery = select sum(v) as v from src')
    + source('js', 'from  = run rows.mjs'),
    { 'rows.py': 'print("v")\nfor i in range(4): print(i)\n', 'rows.mjs': 'console.log(JSON.stringify([{ k: "a" }, { k: "b" }]));\n' });
  assert.deepEqual(problems, []);
  assert.deepEqual(snapshot(html, 'py').rows, [[6]]);
  assert.deepEqual(snapshot(html, 'js').rows, [['a'], ['b']]);
});

test('a later source can query an earlier one by its id', () => {
  const { html, problems } = run(
    source('orders', 'from  = file orders.csv')
    + source('eu', "query = select sum(revenue) as revenue from orders where region = 'EU'"), { 'orders.csv': ORDERS });
  assert.deepEqual(problems, []);
  assert.deepEqual(snapshot(html, 'eu').rows, [[150]]);
});

test('each guard prints one problem line instead of running the source', () => {
  const cases = [
    ['from  = file ../outside.csv', /outside --root/],
    ['from  = file .env', /secrets file/],
    ['from  = run ../evil.sh', /outside --root/],
    ['from  = postgres postgresql://me:hunter2@db/prod', /env:NAME/],
    ['from  = postgres env:HA_TEST_UNSET_VAR', /HA_TEST_UNSET_VAR is not set/],
    ['from  = url file:///etc/passwd', /http or https/],
    ['from  = parquet x', /not a source kind/],
    ['from  = run fail.sh', /boom/],
    ['from  = file orders.csv\nquery = select * from range(10001)', /more than 10000 rows.*max_rows/],
  ];
  for (const [lines, why] of cases) {
    const { html, problems } = run(source('s', lines), { 'orders.csv': ORDERS, '.env': 'X=1', 'fail.sh': 'echo boom >&2; exit 3' });
    assert.equal(problems.length, 1, `${lines} → ${problems.join(' | ')}`);
    assert.match(problems[0], why, lines);
    assert.equal(snapshot(html, 's'), null, lines);
  }
});

test('a data-id that is not a plain identifier is refused, because later queries name it as a table', () => {
  const { problems } = run(source('a; drop table x', 'query = select 1'));
  assert.match(problems.join('\n'), /letters, digits and underscores/);
});

test('max_rows raises the row cap for one source', () => {
  const { html, problems } = run(source('big', 'query = select * from range(10001)\nmax_rows = 20000'));
  assert.deepEqual(problems, []);
  assert.equal(snapshot(html, 'big').rows.length, 10001);
});

test('a missing duckdb binary names the install command', () => {
  const was = process.env.DUCKDB_BIN;
  process.env.DUCKDB_BIN = '/nonexistent/duckdb';
  try {
    const { problems } = run(source('s', 'query = select 1 as one'));
    assert.match(problems.join('\n'), /DuckDB CLI.*brew install duckdb/);
  } finally { if (was === undefined) delete process.env.DUCKDB_BIN; else process.env.DUCKDB_BIN = was; }
});

const BOUND = source('orders', 'from  = file orders.csv')
  + source('kpis', 'query = select sum(revenue) as "Revenue", count(*) as "Orders" from orders');

test('a table, a stats list and an explorer each fill from their source, with a provenance line', () => {
  const { html, problems } = run(BOUND
    + '<table data-source="orders" data-format="revenue:$,.0f"></table>'
    + '<dl class="stats" data-source="kpis" data-format="Revenue:$,.0f"></dl>'
    + '<div class="explorer" data-source="orders" data-facets="region"></div>', { 'orders.csv': ORDERS });
  assert.deepEqual(problems, []);
  assert.match(html, /<thead><tr><th>day<\/th><th>region<\/th><th class="num">revenue<\/th><\/tr><\/thead>/);
  assert.match(html, /<td>US<\/td><td class="num">\$250<\/td>/);
  assert.match(html, /<div><dt>Revenue<\/dt><dd>\$400<\/dd><\/div><div><dt>Orders<\/dt><dd>3<\/dd><\/div>/);
  const rows = JSON.parse(html.match(/<div class="explorer"[^>]*><script type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(rows[1], { day: '2026-01-02', region: 'US', revenue: 250 });
  assert.equal((html.match(/class="source-note"/g) || []).length, 3);
  assert.match(html, /<summary>orders · 3 rows · as of \d{4}-\d\d-\d\d \d\d:\d\d UTC<\/summary>/);
});

test('a block that names an unknown source is a problem', () => {
  const { problems } = run('<table data-source="nope"></table>');
  assert.match(problems.join('\n'), /data-source="nope" names no source/);
});

test('the build command lists every embedded source on a data from: line', () => {
  const dir = repo({ 'orders.csv': ORDERS });
  writeFileSync(join(dir, 'page.src.html'), doc(BOUND + '<table data-source="orders"></table>'));
  const out = execFileSync(process.execPath, [join(import.meta.dirname, '../skills/html-artifact/scripts/build.mjs'), 'page.src.html'], { cwd: dir, encoding: 'utf8' });
  assert.match(out, /^data from: orders \(3 rows, file orders\.csv\), kpis \(1 row\)$/m);
});

const ASK = `<div class="ask" data-id="region" data-default="EU">
  <p><b>Show which region?</b></p>
  <label><input type="radio" name="region" value="EU"> EU</label>
  <label><input type="radio" name="region" value="US"> US</label>
</div>`;

test('a $param takes every value of the page input with that name, and the snapshot holds one variant per value', () => {
  const { html, problems } = run(ASK + source('orders', 'from  = file orders.csv\nquery = select day, revenue from src where region = $region order by day')
    + '<table data-source="orders"></table>', { 'orders.csv': ORDERS });
  assert.deepEqual(problems, []);
  const snap = snapshot(html, 'orders');
  assert.deepEqual(snap.params, ['region']);
  assert.equal(snap.default, 'region=EU');
  assert.deepEqual(Object.keys(snap.variants), ['region=EU', 'region=US']);
  assert.deepEqual(snap.variants['region=US'], [['2026-01-02', 250]]);
  assert.deepEqual(snap.rows, snap.variants['region=EU']);
  assert.match(html, /<td>2026-01-03<\/td>/, 'the page renders the default variant');
  assert.doesNotMatch(html, /<td>2026-01-02<\/td>/);
});

test('a select or a radio group supplies a param, and a value with a quote stays a value', () => {
  const page = '<form class="playground" data-id="f" data-target="#t"><select name="who"><option>ana</option><option selected>O\'Brien</option></select></form><div id="t"></div>'
    + '<label><input type="radio" name="n" value="1" checked> one</label><label><input type="radio" name="n" value="2"> two</label>'
    + source('q', 'query = select $who as who, $n::int + 1 as n');
  const { html, problems } = run(page);
  assert.deepEqual(problems, []);
  const snap = snapshot(html, 'q');
  assert.equal(snap.default, "who=O'Brien&n=1");
  assert.deepEqual(snap.variants["who=O'Brien&n=2"], [["O'Brien", 3]]);
  assert.equal(Object.keys(snap.variants).length, 4);
});

test('a $param with no input of that name is a problem', () => {
  const { problems } = run(source('q', 'query = select $missing as x'));
  assert.match(problems.join('\n'), /\$missing.*no input named missing/);
});

test('a source that queries a parameterised source varies with the same param', () => {
  const { html, problems } = run(ASK + source('orders', 'from  = file orders.csv\nquery = select * from src where region = $region')
    + source('total', 'query = select sum(revenue) as revenue from orders'), { 'orders.csv': ORDERS });
  assert.deepEqual(problems, []);
  const snap = snapshot(html, 'total');
  assert.deepEqual(snap.params, ['region']);
  assert.deepEqual(snap.variants, { 'region=EU': [[150]], 'region=US': [[250]] });
});

test('an expect line passes quietly, and a failing one names the source, the check and the variant', () => {
  const ok = run(source('orders', 'from  = file orders.csv\nexpect = count(*) = 3 and min(revenue) > 0'), { 'orders.csv': ORDERS });
  assert.deepEqual(ok.problems, []);
  const bad = run(ASK + source('orders', "from  = file orders.csv\nquery = select * from src where region = $region\nexpect = count(*) >= 2"), { 'orders.csv': ORDERS });
  assert.equal(bad.problems.length, 1);
  assert.match(bad.problems[0], /source "orders": expect count\(\*\) >= 2 failed \(with region=US\)/);
});

test('a data element bound to a source column shows the first row, formatted, and keeps the raw value', () => {
  const { html, problems } = run(BOUND + '<p>Revenue reached <data data-bind="kpis.Revenue" data-format="$,.0f"></data> on <data data-bind="kpis.Orders"></data> orders.</p>', { 'orders.csv': ORDERS });
  assert.deepEqual(problems, []);
  assert.match(html, /<data data-bind="kpis.Revenue" data-format="\$,.0f" value="400">\$400<\/data> on <data data-bind="kpis.Orders" value="3">3<\/data>/);
});

test('a data element bound to an unknown source or column is a problem', () => {
  const { problems } = run(BOUND + '<data data-bind="kpis.Profit"></data><data data-bind="nope.x"></data>', { 'orders.csv': ORDERS });
  assert.equal(problems.length, 2, problems.join('\n'));
  assert.match(problems[0], /data-bind="kpis.Profit".*no column "Profit"/);
  assert.match(problems[1], /data-bind="nope.x" names no source/);
});

test('a source without params runs after a parameterised one it does not read', () => {
  const { html, problems } = run(ASK + source('orders', 'from  = file orders.csv\nquery = select * from src where region = $region')
    + source('fixed', 'query = select 1 as n'), { 'orders.csv': ORDERS });
  assert.deepEqual(problems, []);
  assert.deepEqual(snapshot(html, 'fixed').rows, [[1]]);
});
