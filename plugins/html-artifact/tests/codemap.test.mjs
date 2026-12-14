import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { doc } from './helpers.mjs';
import { renderCalls, recorded, renderLineage, renderAtlas, atlasData } from '../skills/html-artifact/scripts/codemap.mjs';

const FIX = new URL('./fixtures/codemap/', import.meta.url).pathname;
const json = name => JSON.parse(readFileSync(FIX + name, 'utf8'));
const CALLS = json('calls.json');
const STAMP = { commit: CALLS.commit, date: CALLS.date };

// The node labels in the order the markup draws them, and the edges as "from -> to" with their classes.
const labels = svg => [...svg.matchAll(/<div class="fo"[^>]*>([^<]*)/g)].map(m => m[1]);
const edgeClasses = svg => Object.fromEntries([...svg.matchAll(/<path class="([^"]*)" d="[^"]*" data-from="([^"]*)" data-to="([^"]*)"/g)]
  .map(([, cls, from, to]) => [`${from} -> ${to}`, cls]));
const idOf = (name, file) => CALLS.responses.flatMap(r => r.targets).find(t => t.name === name && (!file || t.filePath === file)).id;
const has = (problems, re) => assert.ok(problems.some(p => re.test(p)), `expected a problem matching ${re}, got ${JSON.stringify(problems)}`);

test('figure.calls walks callees to the given depth and labels each node with its file and line', () => {
  const { svg, problems } = renderCalls({ symbol: 'build', file: 'scripts/build.mjs', depth: 2 }, 'Build', { run: recorded(CALLS), stamp: STAMP });
  assert.deepEqual(problems, []);
  const names = labels(svg);
  assert.equal(names.length, 24);
  for (const n of ['build', 'lint', 'fillCode', 'resolve', 'renderGraph', 'outside', 'bindValues']) assert.ok(names.includes(n), n);
  assert.match(svg, /<small>build\.mjs:135<\/small>/);
  assert.match(svg, /data-detail="scripts\/build\.mjs:135"/);
  assert.match(svg, /role="img" aria-label="Build"/);
  const box = Object.fromEntries([...svg.matchAll(/<foreignObject x="([\d.]+)"[^>]*><div class="fo"[^>]*>([^<]*)/g)].map(m => [m[2], +m[1]]));
  assert.ok(box.lint > box.build && box.inner > box.lint, 'callees run left to right');
  // A node reached twice (detect and resolve both call read) is drawn once.
  assert.equal(names.filter(n => n === 'read').length, 1);
});

test('siblings keep the order of their call sites, which the text alternative shows', () => {
  const { svg } = renderCalls({ symbol: 'build', file: 'scripts/build.mjs', depth: 1 }, 'Build', { run: recorded(CALLS), stamp: STAMP });
  const alt = svg.match(/<details class="alt">[\s\S]*<\/details>/)[0];
  const order = [...alt.matchAll(/build → (\w+)/g)].map(m => m[1]);
  assert.deepEqual(order, ['lint', 'fillCode', 'drawDiagrams', 'bindData', 'detect', 'resolve', 'minCss', 'sectionTexts', 'minJs', 'insertBefore']);
  assert.equal(labels(svg).length, 11);
});

test('a recursive call is dashed and a guessed call is faint, and the legend says so', () => {
  const { svg } = renderCalls({ symbol: 'build', file: 'scripts/build.mjs', depth: 2 }, 'Build', { run: recorded(CALLS), stamp: STAMP });
  const e = edgeClasses(svg);
  const resolve = idOf('resolve');
  assert.match(e[`${resolve} -> ${resolve}`], /\bback\b/);
  assert.match(e[`${idOf('drawDiagrams')} -> ${idOf('renderGraph')}`], /\bfaint\b/);
  assert.doesNotMatch(e[`${idOf('build')} -> ${idOf('lint')}`], /\b(back|faint)\b/);
  assert.match(svg, /<p class="legend">[\s\S]*recursive or back call[\s\S]*name match only/);
});

test('the provenance line stamps the commit and date, and marks the map stale when the file changed since', () => {
  const fresh = renderCalls({ symbol: 'build', file: 'scripts/build.mjs', depth: 1 }, 'Build', { run: recorded(CALLS), stamp: STAMP });
  assert.match(fresh.svg, /<p class="provenance">[^<]*0e77802[^<]*2026-12-14/);
  assert.doesNotMatch(fresh.svg, /stale/);
  const stale = renderCalls({ symbol: 'build', file: 'scripts/build.mjs', depth: 1 }, 'Build', { run: recorded(CALLS), stamp: STAMP, changed: '2026-12-20T10:00:00Z' });
  assert.match(stale.svg, /<p class="provenance stale">[^<]*scripts\/build\.mjs changed after the index, on 2026-12-20/);
});

test('callers point at the function they call', () => {
  const { svg, problems } = renderCalls({ symbol: 'nodeTag', file: 'scripts/diagram.mjs', depth: 2, direction: 'callers' }, 'Callers', { run: recorded(CALLS), stamp: STAMP });
  assert.deepEqual(problems, []);
  assert.deepEqual(labels(svg).sort(), ['drawDiagrams', 'nodeTag', 'renderDiagram', 'renderGraph']);
  const e = edgeClasses(svg);
  assert.ok(e[`${idOf('renderGraph')} -> ${idOf('nodeTag')}`]);
  assert.ok(e[`${idOf('drawDiagrams')} -> ${idOf('renderGraph')}`]);
});

test('a wide call tree keeps the first 25 nodes in call-site order and says how many it left out', () => {
  const callee = i => ({ id: `function:${i}`, name: `step${i}`, kind: 'function', filePath: 'a.js', startLine: 100 + i, relationships: ['calls'], lines: [10 + i], recursive: false });
  const run = () => ({ symbol: 'main', aggregation: 'definition', ambiguous: false, targets: [{ id: 'function:main', name: 'main', filePath: 'a.js', startLine: 1 }],
    definitions: [{ definition: { id: 'function:main', name: 'main', kind: 'function', filePath: 'a.js', startLine: 1 }, callees: Array.from({ length: 30 }, (_, i) => callee(29 - i)), edges: [] }] });
  const { svg } = renderCalls({ symbol: 'main', file: 'a.js', depth: 1 }, 'Main', { run, stamp: STAMP });
  const names = labels(svg);
  assert.equal(names.length, 25);
  assert.ok(names.includes('step0') && names.includes('step23') && !names.includes('step24'));
  assert.match(svg, /\+6 more not shown/);
});

test('calls that are only references, and callees that are not functions, stay out of the map', () => {
  const run = () => ({ symbol: 'main', aggregation: 'definition', targets: [{ id: 'f:m', name: 'main', filePath: 'a.js', startLine: 1 }],
    definitions: [{ definition: { id: 'f:m', name: 'main', kind: 'function', filePath: 'a.js', startLine: 1 }, edges: [], callees: [
      { id: 'f:a', name: 'helper', kind: 'function', filePath: 'a.js', startLine: 5, relationships: ['calls'], lines: [2] },
      { id: 'c:b', name: 'Config', kind: 'class', filePath: 'a.js', startLine: 9, relationships: ['instantiates'], lines: [3] },
      { id: 'f:c', name: 'callback', kind: 'function', filePath: 'a.js', startLine: 12, relationships: ['references'], lines: [4] },
    ] }] });
  assert.deepEqual(labels(renderCalls({ symbol: 'main', file: 'a.js', depth: 1 }, 'Main', { run, stamp: STAMP }).svg), ['main', 'helper']);
});

test('an ambiguous symbol, a missing CLI and a bad attribute each give one problem and no svg', () => {
  const union = () => ({ symbol: 'build', aggregation: 'union', ambiguous: true, targets: [{ filePath: 'a.js' }, { filePath: 'b.js' }], definitions: [] });
  const a = renderCalls({ symbol: 'build', depth: 1 }, 'X', { run: union, stamp: STAMP });
  assert.equal(a.svg, null);
  has(a.problems, /matches 2 definitions.*data-file/);
  const missing = () => { throw Object.assign(new Error('spawn codegraph ENOENT'), { code: 'ENOENT' }); };
  const m = renderCalls({ symbol: 'build', file: 'scripts/build.mjs', depth: 1 }, 'X', { run: missing, stamp: STAMP });
  assert.equal(m.svg, null);
  has(m.problems, /codegraph/);
  has(renderCalls({ symbol: '--help', depth: 1 }, 'X', { run: missing }).problems, /data-symbol/);
  has(renderCalls({ symbol: 'build', depth: 1, direction: 'sideways' }, 'X', { run: missing }).problems, /data-direction/);
  has(renderCalls({ symbol: 'nope', file: 'x.js', depth: 1 }, 'X', { run: recorded(CALLS) }).problems, /no recorded callees of nope/);
});

const MANIFEST = json('manifest.json');
const RESULTS = json('run_results.json');
// Node boxes keyed by label, with their classes and position, read back the way graph.test.mjs does.
const boxes = svg => Object.fromEntries([...svg.matchAll(/<g class="node([^"]*)"([^>]*)>\s*<(rect|path)([^>]*)>[\s\S]*?<foreignObject x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"><div class="fo"[^>]*>([^<]*)(?:<small>([^<]*)<\/small>)?/g)]
  .map(([, cls, attrs, shape, shapeAttrs, x, y, w, h, label, sub]) => [label, { cls: cls.trim().split(' '), attrs, shape, shapeAttrs, x: +x, y: +y, w: +w, h: +h, sub }]));

test('figure.lineage draws the manifest left to right with tests folded into their models', () => {
  const { svg, problems } = renderLineage(MANIFEST, {}, 'Shop lineage');
  assert.deepEqual(problems, []);
  const b = boxes(svg);
  assert.equal(Object.keys(b).length, 14);
  assert.ok(!Object.keys(b).some(l => /^(unique|not_null|accepted|relationships)_/.test(l)), 'tests are not nodes');
  assert.ok(b.orders.x > b.stg_orders.x);
  assert.ok(b['Revenue dashboard'].x > b.revenue_daily.x);
  assert.equal(b.orders.sub, 'incremental · 4 tests');
  assert.equal(b.stg_orders.sub, 'view');
});

test('each resource type has its own shape or style, and the legend names them', () => {
  const { svg } = renderLineage(MANIFEST, {}, 'Shop lineage');
  const b = boxes(svg);
  assert.equal(b.orders.shape, 'rect');
  const source = Object.values(b).find(x => x.cls.includes('source'));
  assert.equal(source.shape, 'path', 'a source is a cylinder');
  assert.equal(source.sub, 'source');
  assert.ok(b.country_codes.cls.includes('seed'));
  assert.ok(b.customers_snapshot.cls.includes('snapshot'));
  const exposure = b['Revenue dashboard'];
  assert.ok(exposure.cls.includes('exposure'));
  assert.match(exposure.shapeAttrs, new RegExp(`rx="${exposure.h / 2}"`), 'an exposure is a pill');
  for (const w of ['source', 'seed', 'model', 'snapshot', 'exposure']) assert.match(svg.match(/<p class="legend">[\s\S]*?<\/p>/)[0], new RegExp(`</i>${w}</span>`));
});

test('run results turn the test count into passes and failures, and a failing model gets the crit outline', () => {
  const { svg } = renderLineage(MANIFEST, {}, 'Shop lineage', { results: RESULTS });
  const b = boxes(svg);
  assert.equal(b.orders.sub, 'incremental · ✓3 ✗1');
  assert.ok(b.orders.cls.includes('problem'));
  assert.equal(b.customers.sub, 'table · ✓2');
  assert.ok(!b.customers.cls.includes('problem'));
  assert.match(svg, /failing tests/);
});

test('a focus model gets a heavier border, and nodes more than data-hops away are dimmed', () => {
  const { svg } = renderLineage(MANIFEST, { focus: 'model.shop.orders', hops: 1 }, 'Orders');
  const b = boxes(svg);
  assert.ok(b.orders.cls.includes('focus'));
  for (const near of ['int_order_payments', 'stg_customers', 'customers', 'revenue_daily', 'Revenue dashboard']) assert.ok(!b[near].cls.includes('far'), near);
  for (const far of ['stg_orders', 'country_codes', 'customers_snapshot', 'Churn model']) assert.ok(b[far].cls.includes('far'), far);
  assert.match(svg, /more than 1 hop away/);
});

test('models sit in bands by group, or by schema when they have no group', () => {
  const { svg } = renderLineage(MANIFEST, {}, 'Shop lineage');
  const bands = [...svg.matchAll(/<g class="cluster">[\s\S]*?<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]).sort();
  assert.deepEqual(bands, ['finance', 'marketing', 'raw', 'snapshots', 'staging']);
});

test('a manifest over 40 nodes keeps only the focus neighbourhood and says how many it left out', () => {
  const nodes = {}, parent_map = {};
  for (let i = 0; i < 60; i++) {
    nodes[`model.p.m${i}`] = { unique_id: `model.p.m${i}`, resource_type: 'model', name: `m${i}`, schema: 's', config: { materialized: 'view' } };
    parent_map[`model.p.m${i}`] = i ? [`model.p.m${i - 1}`] : [];
  }
  const big = { nodes, sources: {}, exposures: {}, parent_map };
  const { svg } = renderLineage(big, { focus: 'model.p.m30', hops: 2 }, 'Big');
  assert.deepEqual(Object.keys(boxes(svg)).sort(), ['m28', 'm29', 'm30', 'm31', 'm32']);
  assert.match(svg, /\+55 more than 2 hops away not shown/);
  const all = renderLineage(big, {}, 'Big');
  assert.equal(all.svg, null);
  has(all.problems, /60 nodes.*data-focus/);
  has(renderLineage(MANIFEST, { focus: 'model.shop.nope' }, 'X').problems, /data-focus="model.shop.nope" is not in the manifest/);
});

const ATLAS = atlasData(readFileSync(FIX + 'atlas.html', 'utf8'));
const INDEX = json('index.json');
const edgeNames = svg => Object.keys(edgeClasses(svg)).sort();

test('figure.atlas draws one level of the map, boxed by parent, without quiet hubs', () => {
  const { svg, problems } = renderAtlas(ATLAS, { depth: 2 }, 'shopfront');
  assert.deepEqual(problems, []);
  const b = boxes(svg);
  assert.deepEqual(Object.keys(b).sort(), ['Auth', 'Cart &amp; checkout', 'Jobs', 'Mailers', 'Orders', 'Pages', 'Payments', 'Postmark', 'Routes', 'Stripe', 'customers', 'orders', 'payments']);
  assert.equal(b.Routes.sub, '2 files');
  assert.ok(b.Stripe.cls.includes('external'));
  assert.equal(b.orders.shape, 'path', 'a table is a cylinder');
  const bands = [...svg.matchAll(/<g class="cluster">[\s\S]*?<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]).sort();
  assert.deepEqual(bands, ['API server', 'Postgres', 'Third parties', 'Web app', 'Worker']);
});

test('file edges add up between the boxes they land in, and weak edges inside a box stay hidden', () => {
  const { svg } = renderAtlas(ATLAS, { depth: 2 }, 'shopfront');
  const e = edgeNames(svg);
  assert.ok(e.includes('routes -> orders'));
  assert.match(svg, /calls · 11/, 'routes calls orders 8 + 3 times');
  assert.ok(!e.includes('orders -> auth'), 'a weight of 1 is under 15% of the strongest edge inside API server');
  assert.ok(e.includes('pages -> auth'), 'edges between top-level boxes always show');
  assert.ok(!e.some(x => /util|ui/.test(x)), 'quiet hubs are hidden');
  assert.ok(!e.includes('orders -> orders'), 'edges inside one box collapse');
});

test('depth 1 draws the containers alone', () => {
  const b = boxes(renderAtlas(ATLAS, { depth: 1 }, 'shopfront').svg);
  assert.deepEqual(Object.keys(b).sort(), ['API server', 'Postgres', 'Third parties', 'Web app', 'Worker']);
});

test('changed files mark their groups hot through the map, then index.json, and the rest are listed as off the map', () => {
  const changed = ['api/orders/refund.ts', 'api/payments/webhook.ts', 'docs/README.md'];
  const { svg } = renderAtlas(ATLAS, { depth: 2 }, 'shopfront', { changed, index: INDEX });
  const b = boxes(svg);
  assert.ok(b.Orders.cls.includes('hot'));
  assert.ok(b.Payments.cls.includes('hot'), 'webhook.ts is only in index.json');
  assert.ok(!b.Routes.cls.includes('hot'));
  assert.match(svg, /<p class="provenance">[^<]*2 groups changed[^<]*off the map: docs\/README\.md/);
  assert.match(svg, /<\/i>changed<\/span>/);
});

test('model.json globs place a changed file that index.json does not know', () => {
  const model = { root: { id: 'world', children: [{ id: 'api', children: [{ id: 'payments', paths: ['api/payments/**'] }] }] } };
  const { svg } = renderAtlas(ATLAS, { depth: 2 }, 'shopfront', { changed: ['api/payments/refunds/stripe.ts'], index: {}, model });
  assert.ok(boxes(svg).Payments.cls.includes('hot'));
});

test('a changed quiet hub shows, and no absolute path from the atlas reaches the page', () => {
  const { svg } = renderAtlas(ATLAS, { depth: 2, href: 'atlas.html' }, 'shopfront', { changed: ['api/util/log.ts'], index: INDEX });
  assert.ok(boxes(svg).Utilities.cls.includes('hot'));
  assert.doesNotMatch(svg, /\/Users\//);
  assert.match(svg, /<a href="atlas.html">Open the full map<\/a>/);
});

test('a level with more than 25 boxes keeps the 25 with the heaviest edges and counts the rest', () => {
  const nodes = [{ id: 'r', parent: null, name: 'R', kind: 'system', depth: 0 }, { id: 'c', parent: 'r', name: 'C', kind: 'container', depth: 1 }];
  const edges = [];
  for (let i = 0; i < 30; i++) {
    nodes.push({ id: `g${i}`, parent: 'c', name: `G${i}`, kind: 'group', depth: 2 });
    if (i) edges.push({ s: 'g0', t: `g${i}`, w: 100 - i, l: [] });
  }
  const { svg } = renderAtlas({ root: 'r', nodes, edges }, { depth: 2 }, 'Wide');
  const names = Object.keys(boxes(svg));
  assert.equal(names.length, 25);
  assert.ok(names.includes('G24') && !names.includes('G25'));
  assert.match(svg, /\+5 more boxes not shown/);
});

// The build reads code-map inputs under --root, so these pages build with the tests folder as the root.
const ROOT = new URL('.', import.meta.url).pathname;
const built = (body, root = ROOT) => { const problems = []; return { html: build(doc(body), { root, problems }), problems }; };
const CALLS_FIG = `<figure class="calls" data-json="fixtures/codemap/calls.json" data-symbol="build" data-file="scripts/build.mjs" data-depth="1">
<p>build calls lint, fillCode and drawDiagrams.</p><figcaption>What build calls.</figcaption></figure>`;

test('the build fills figure.calls from recorded JSON and keeps the caption', () => {
  const { html, problems } = built(CALLS_FIG);
  assert.deepEqual(problems, []);
  const fig = html.match(/<figure class="calls diagram"[^>]*>[\s\S]*?<\/figure>/)[0];
  assert.match(fig, /<svg[^>]*role="img" aria-label="What build calls\."/);
  assert.match(fig, /<figcaption>What build calls\.<\/figcaption><\/figure>$/);
  assert.doesNotMatch(fig, /build calls lint, fillCode/);
  assert.match(fig, /index at 0e77802/);
  assert.match(html, /data-component="codemap"/);
  assert.match(html, /data-component="diagram"/);
  // A rebuilt page draws the same figure again.
  const again = []; build(html, { root: ROOT, problems: again });
  assert.deepEqual(again, []);
});

test('without data-json the build runs the codegraph CLI, and a missing CLI leaves the fallback with one problem', () => {
  const before = process.env.CODEGRAPH_BIN;
  process.env.CODEGRAPH_BIN = '/nonexistent/codegraph';
  try {
    const { html, problems } = built(CALLS_FIG.replace(/ data-json="[^"]*"/, ''));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^calls: .*codegraph/);
    assert.match(html, /build calls lint, fillCode/);
  } finally {
    if (before === undefined) delete process.env.CODEGRAPH_BIN; else process.env.CODEGRAPH_BIN = before;
  }
});

test('the build fills figure.lineage from a manifest and optional run results', () => {
  const { html, problems } = built(`<figure class="lineage" data-src="fixtures/codemap/manifest.json" data-results="fixtures/codemap/run_results.json" data-focus="model.shop.orders" data-hops="1">
<p>orders feeds revenue_daily.</p><figcaption>Where orders comes from.</figcaption></figure>`);
  assert.deepEqual(problems, []);
  assert.match(html, /<figure class="lineage diagram"/);
  assert.match(html, /incremental · ✓3 ✗1/);
});

test('the build fills figure.atlas and reads index.json next to atlas.html for data-changed', () => {
  const { html, problems } = built(`<figure class="atlas" data-src="fixtures/codemap/atlas.html" data-depth="2" data-changed="api/payments/webhook.ts, docs/README.md">
<p>The API server holds most of the code.</p><figcaption>shopfront at group level.</figcaption></figure>`);
  assert.deepEqual(problems, []);
  assert.match(html, /<g class="node hot" data-id="payments"/);
  assert.match(html, /off the map: docs\/README\.md/);
  assert.match(html, /<a href="fixtures\/codemap\/atlas.html">Open the full map<\/a>/);
});

test('data-changed="git:<range>" lists the files git changed in that range under --root', () => {
  const repo = mkdtempSync(join(tmpdir(), 'ha-atlas-'));
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'pipe' });
  mkdirSync(join(repo, 'map'));
  for (const f of ['atlas.html', 'index.json']) copyFileSync(FIX + f, join(repo, 'map', f));
  mkdirSync(join(repo, 'api/orders'), { recursive: true });
  writeFileSync(join(repo, 'api/orders/refund.ts'), 'one\n');
  git('init', '-q'); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');
  writeFileSync(join(repo, 'api/orders/refund.ts'), 'two\n');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'two');
  const { html, problems } = built('<figure class="atlas" data-src="map/atlas.html" data-changed="git:HEAD~1..HEAD"><figcaption>Changed.</figcaption></figure>', repo);
  assert.deepEqual(problems, []);
  assert.match(html, /<g class="node hot" data-id="orders"/);
  const bad = built('<figure class="atlas" data-src="map/atlas.html" data-changed="git:--output=x"><figcaption>Changed.</figcaption></figure>', repo);
  assert.match(bad.problems.join('\n'), /git range/);
});

test('a code map refuses a source outside --root and reports a missing or broken file', () => {
  const out = built('<figure class="lineage" data-src="../../../../../etc/hosts"><figcaption>x</figcaption></figure>');
  assert.match(out.problems.join('\n'), /^lineage: .*outside --root/);
  assert.match(built('<figure class="atlas" data-src="fixtures/none.html"><figcaption>x</figcaption></figure>').problems.join('\n'), /^atlas: .*no such file/);
  assert.match(built('<figure class="atlas" data-src="fixtures/codemap/index.json"><figcaption>x</figcaption></figure>').problems.join('\n'), /not an atlas\.html/);
});

test('a page with all three code maps passes verify in both themes at both widths', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ha-codemap-'));
  const file = join(dir, 'page.html');
  const { html, problems } = built(`${CALLS_FIG.replace('data-depth="1"', 'data-depth="2"')}
<figure class="lineage" data-src="fixtures/codemap/manifest.json" data-results="fixtures/codemap/run_results.json"><figcaption>Shop lineage.</figcaption></figure>
<figure class="atlas" data-src="fixtures/codemap/atlas.html" data-changed="api/orders/refund.ts"><figcaption>shopfront.</figcaption></figure>`);
  assert.deepEqual(problems, []);
  writeFileSync(file, html);
  const [r] = await verify([file]);
  assert.deepEqual(r.problems, []);
});
