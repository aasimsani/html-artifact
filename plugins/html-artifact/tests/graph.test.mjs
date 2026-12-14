import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { renderGraph } from '../skills/html-artifact/scripts/graph.mjs';
import { renderDiagram } from '../skills/html-artifact/scripts/diagram.mjs';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const GRAPH = `
cluster edge = Edge tier { web gateway }
web     = Web app [external]
gateway = API gateway / auth + routing [hot] # Checks the session and routes by path.
orders  = Orders service
db      = Orders DB [store]
jobs    = Fulfilment queue [queue]
web -> gateway : HTTPS
gateway -> orders : /orders
orders --> db : INSERT
orders ..> jobs : enqueue [problem]
jobs -> orders : retry
`;

const MACHINE = `
direction = LR
idle    = Idle
paying  = Paying
paid    = Paid
failed  = Failed
[*] -> idle
idle -> paying : checkout [cart ok] / reserve
paying -> paid : captured
paying -> failed : declined / release
failed -> idle : retry
paying -> paying : poll [pending]
paid -> [*]
`;

// Node boxes keyed by label, read back from the markup the way diagram-dsl.test.mjs does.
const boxes = svg => Object.fromEntries([...svg.matchAll(/<g class="node([^"]*)"([^>]*)>\s*<(?:rect|path)[^>]*>[\s\S]*?<foreignObject x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"><div class="fo"[^>]*>([^<]*)/g)]
  .map(([, cls, attrs, x, y, w, h, label]) => [label, { cls: cls.trim(), attrs, x: +x, y: +y, w: +w, h: +h }]));
const has = (problems, re) => assert.ok(problems.some(p => re.test(p)), `expected a problem matching ${re}, got ${JSON.stringify(problems)}`);

test('text/graph places nodes itself: top to bottom by default, left to right with direction = LR', () => {
  const tb = renderGraph(GRAPH);
  assert.deepEqual(tb.problems, []);
  const n = boxes(tb.svg);
  assert.equal(Object.keys(n).length, 5);
  assert.ok(n['API gateway'].y > n['Web app'].y + n['Web app'].h);
  assert.ok(n['Orders DB'].y > n['Orders service'].y + n['Orders service'].h);
  const m = boxes(renderGraph(MACHINE).svg);
  assert.ok(m.Paying.x > m.Idle.x + m.Idle.w);
  assert.ok(m.Paid.x > m.Paying.x + m.Paying.w);
});

test('nodes and edges look the same as in text/diagram', () => {
  const { svg } = renderGraph(GRAPH);
  const n = boxes(svg);
  assert.equal(n['API gateway'].cls, 'hot');
  assert.match(n['API gateway'].attrs, /data-detail="Checks the session and routes by path\."/);
  assert.equal(n['Web app'].cls, 'external');
  assert.equal(n['Orders DB'].cls, 'store');
  assert.match(svg, /<path class="edge async" d="/);
  assert.match(svg, /<path class="edge fallback problem" d="/);
  const labels = [...svg.matchAll(/<g class="label"><rect[^>]*\/><text[^>]*>([^<]*)<\/text><\/g>/g)].map(m => m[1]);
  assert.deepEqual(labels.sort(), ['/orders', 'HTTPS', 'INSERT', 'enqueue', 'retry']);
});

test('a cluster draws a labelled box around its members', () => {
  const { svg } = renderGraph(GRAPH);
  const c = svg.match(/<g class="cluster"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*\/><text[^>]*>Edge tier<\/text><\/g>/);
  assert.ok(c, 'cluster box with its label');
  const [x, y, w, h] = c.slice(1).map(Number), n = boxes(svg);
  for (const id of ['Web app', 'API gateway']) assert.ok(n[id].x > x && n[id].y > y && n[id].x + n[id].w < x + w && n[id].y + n[id].h < y + h, id);
  assert.ok(!(n['Orders service'].y > y && n['Orders service'].y < y + h && n['Orders service'].x > x && n['Orders service'].x < x + w));
});

test('a state machine draws a filled start dot, a ringed final dot, a self-loop and a transition table', () => {
  const { svg, problems } = renderGraph(MACHINE);
  assert.deepEqual(problems, []);
  assert.match(svg, /<g class="node start" data-id="__start"[^>]*><circle /);
  assert.match(svg, /<g class="node end" data-id="__end"[^>]*><circle [^>]*\/><circle /);
  assert.match(svg, /<path class="edge" d="M[\d.]+,[\d.]+C[\d.]+,[\d.]+ [\d.]+,[\d.]+ [\d.]+,[\d.]+" data-from="paying" data-to="paying"/);
  const table = svg.match(/<details class="alt"><summary>As text<\/summary><table>([\s\S]*?)<\/table><\/details>/);
  assert.ok(table, 'the text alternative is a table');
  const rows = [...table[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(r => [...r[1].matchAll(/<t[hd]>([^<]*)<\/t[hd]>/g)].map(c => c[1]));
  assert.deepEqual(rows[0], ['From', 'Event', 'Guard', 'Action', 'To']);
  assert.deepEqual(rows.find(r => r[0] === 'Idle'), ['Idle', 'checkout', 'cart ok', 'reserve', 'Paying']);
  assert.deepEqual(rows.find(r => r[0] === 'start'), ['start', '', '', '', 'Idle']);
  assert.deepEqual(rows.find(r => r[4] === 'end'), ['Paid', '', '', '', 'end']);
  assert.match(svg, /<p class="legend">[\s\S]*initial state[\s\S]*final state/);
});

test('every node, edge and label carries the ids that neighbour highlighting reads', () => {
  for (const svg of [renderGraph(GRAPH).svg, renderDiagram('a = Alpha\nb = Beta\na -> b : go').svg]) {
    assert.match(svg, /<g class="node[^"]*" data-id="a(lpha)?"|<g class="node[^"]*" data-id="web"/);
    assert.ok([...svg.matchAll(/<path class="edge[^"]*" d="[^"]*" data-from="[\w-]+" data-to="[\w-]+"/g)].length >= 1);
    assert.match(svg, /<g data-from="[\w-]+" data-to="[\w-]+"><g class="label">/);
  }
});

test('text/diagram and text/graph both carry a role, a name and an outline as the text alternative', () => {
  const d = renderDiagram('edge = Edge proxy\nlimiter = Rate limiter\nredis = Redis [store]\n| edge | limiter | redis |\nedge -> limiter : request\nlimiter --> redis : INCR', 'Where the limiter sits');
  assert.match(d.svg, /role="img" aria-label="Where the limiter sits"/);
  const alt = d.svg.match(/<details class="alt"><summary>As text<\/summary>([\s\S]*?)<\/details>/);
  assert.ok(alt, 'text/diagram gets a details.alt');
  assert.match(alt[1], /<li>Edge proxy<ul><li>Edge proxy → Rate limiter \(request\)<\/li><\/ul><\/li>/);
  assert.match(alt[1], /Rate limiter → Redis \(INCR, async\)/);
  const g = renderGraph(GRAPH, 'The order path');
  assert.match(g.svg, /role="img" aria-label="The order path"/);
  assert.match(g.svg, /<details class="alt"><summary>As text<\/summary><ul>[\s\S]*Orders service → Fulfilment queue \(enqueue, fallback, problem\)/);
});

test('a legend names every line style, colour and shape the graph uses', () => {
  const { svg } = renderGraph(GRAPH);
  const legend = svg.match(/<p class="legend">([\s\S]*?)<\/p>/)[1];
  for (const word of ['call', 'async', 'fallback', 'problem path', 'changed', 'third party', 'data store', 'queue']) assert.match(legend, new RegExp(word));
  assert.doesNotMatch(renderGraph('a = A\nb = B\na -> b').svg, /class="legend"/, 'a plain graph needs no legend');
});

test('reports what it cannot parse or draw, with the line number', () => {
  has(renderGraph('a = A\n| a |').problems, /line 2: text\/graph places nodes itself, so remove the grid row/);
  has(renderGraph('direction = UP\na = A').problems, /line 1: direction UP is not TB or LR/);
  has(renderGraph('a = A\na -> b').problems, /edge a -> b names "b", which is not a node/);
  has(renderGraph('a = A\ncluster c = C { a z }').problems, /line 2: cluster "c" names "z", which is not a node/);
  has(renderGraph('a = A\ncluster c = C { a }\ncluster d = D { a }').problems, /line 3: node "a" is already in cluster "c"/);
  has(renderGraph('a = This label is far too long to be a node label').problems, /label of "a" is \d+ characters/);
  has(renderGraph('a = A\nb = B\na -> b : this transition label is far too long to read').problems, /label on a -> b is \d+ characters/);
  has(renderGraph(Array.from({ length: 41 }, (_, i) => `n${i} = Node ${i}`).join('\n')).problems, /41 nodes is too many/);
  assert.equal(renderGraph('a = A\na -> b').svg, null);
});

const figure = (kind, text, caption = 'The order path.') => `<figure class="diagram"><script type="text/${kind}">${text}</script><figcaption>${caption}</figcaption></figure>`;

test('build swaps text/graph for svg and reports its problems with a graph: prefix', () => {
  const problems = [];
  const once = build(doc(figure('graph', GRAPH)), { problems });
  assert.deepEqual(problems, []);
  assert.doesNotMatch(once, /text\/graph/);
  assert.match(once, /<figure class="diagram"><div class="scroll"><svg [^>]*aria-label="The order path\."/);
  assert.equal(build(once), once);
  const bad = [];
  build(doc(figure('graph', 'a = A\na -> b')), { problems: bad });
  has(bad, /^graph: edge a -> b names "b"/);
});

let fx, browser;
before(async () => {
  fx = fixture(doc(figure('graph', GRAPH) + figure('graph', MACHINE, 'Payment states.') + figure('diagram', 'a = Alpha\nb = Beta\nc = Gamma\na -> b\nb -> c', 'A chain.')));
  browser = await launch();
});
after(() => browser.close());

test('a built page with graphs passes verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

test('hovering or focusing a node dims everything it does not touch, and Escape clears it', async () => {
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => {
    const fig = document.querySelectorAll('figure.diagram')[2], svg = fig.querySelector('svg');
    const op = sel => getComputedStyle(svg.querySelector(sel)).opacity;
    const a = svg.querySelector('.node[data-id="a"]');
    const tab = [...svg.querySelectorAll('.node')].map(n => n.getAttribute('tabindex'));
    a.dispatchEvent(new FocusEvent('focus'));
    const focused = { a: op('.node[data-id="a"]'), b: op('.node[data-id="b"]'), c: op('.node[data-id="c"]'), ab: op('.edge[data-from="a"]'), bc: op('.edge[data-from="b"]') };
    a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const cleared = op('.node[data-id="c"]');
    svg.querySelector('.node[data-id="c"]').dispatchEvent(new MouseEvent('mouseenter'));
    const hovered = op('.node[data-id="a"]');
    return { tab, focused, cleared, hovered };
  })()`);
  await p.close();
  assert.ok(r.tab.every(t => t === '0'), JSON.stringify(r.tab));
  assert.equal(r.focused.a, '1');
  assert.equal(r.focused.b, '1');
  assert.equal(r.focused.ab, '1');
  assert.ok(+r.focused.c < 0.5 && +r.focused.bc < 0.5, JSON.stringify(r.focused));
  assert.equal(r.cleared, '1');
  assert.ok(+r.hovered < 0.5);
});

test('print keeps a figure on one page and scales its svg to the page width', async () => {
  const p = await browser.open(fx.url);
  const css = await p.eval(`[...document.styleSheets].flatMap(s => [...s.cssRules]).filter(r => r.media && [...r.media].includes('print')).map(r => r.cssText).join('\\n')`);
  await p.close();
  assert.match(css, /figure\.diagram[^{]*\{[^}]*break-inside: avoid/);
  assert.match(css, /\.diagram \.scroll[^{]*\{[^}]*overflow: visible/);
  assert.match(css, /\.diagram \.scroll svg[^{]*\{[^}]*width: 100%/);
});

test('a box is as wide as its label needs, from 96px up to the text/diagram width of 168px', () => {
  const n = boxes(renderGraph('a = api/\nb = Authentication and authorization / tier 0\nc = Orders / a sublabel that runs long\na -> b\na -> c').svg);
  assert.equal(n['api/'].w, 96);
  assert.equal(n['Authentication and authorization'].w, 168);
  assert.ok(n.Orders.w > 96 && n.Orders.w <= 168);
});
