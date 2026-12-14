// figure.flame and figure.waterfall in a built page: the build draws them, and the page passes verify.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const FOLDED = 'main;handle;parse_json 40\nmain;handle;render_html;escape 25\nmain;handle;render_html 10\nmain;gc 25';
const TRACE = JSON.stringify({ traceID: 't1', processes: { p1: { serviceName: 'web' }, p2: { serviceName: 'db' } }, spans: [
  { spanID: 'a', operationName: 'GET /orders', references: [], startTime: 0, duration: 90000, processID: 'p1' },
  { spanID: 'b', operationName: 'SELECT orders', references: [{ refType: 'CHILD_OF', spanID: 'a' }], startTime: 5000, duration: 60000, processID: 'p2' },
] });
const BODY = `
<figure class="flame" data-focus="render"><script type="text/folded">
${FOLDED}
</script><figcaption>Rendering HTML takes a third of the request.</figcaption></figure>
<figure class="waterfall"><script type="application/json">${TRACE}</script>
<figcaption>The orders query holds the request for 60 ms.</figcaption></figure>`;

const built = (body, opts = {}) => { const problems = []; return { html: build(doc(body), { problems, ...opts }), problems }; };

test('the build draws inline folded stacks and an inline trace, and inlines the perf component', () => {
  const { html, problems } = built(BODY);
  assert.deepEqual(problems, []);
  assert.match(html, /<figure class="flame"[^>]*><div class="scroll"><svg [^>]*aria-label="Rendering HTML takes a third of the request\."/);
  assert.match(html, /<g class="f c\d focus"><title>render_html/);
  assert.match(html, /<figure class="waterfall"><div class="scroll"><svg [^>]*aria-label="The orders query/);
  assert.doesNotMatch(html, /type="text\/folded"/);
  assert.match(html, /data-component="perf"/);
});

test('data-orient="up" reaches the renderer', () => {
  const y = html => +html.match(/<title>all ·[^<]*<\/title><rect x="0" y="(\d+)"/)[1];
  const down = built(`<figure class="flame"><script type="text/folded">${FOLDED}</script></figure>`).html;
  const up = built(`<figure class="flame" data-orient="up"><script type="text/folded">${FOLDED}</script></figure>`).html;
  assert.equal(y(down), 0);
  assert.ok(y(up) > 0);
});

test('data-src reads a profile or trace under --root, and a rebuild draws it once', () => {
  const root = mkdtempSync(join(tmpdir(), 'ha-perf-'));
  mkdirSync(join(root, 'data'));
  writeFileSync(join(root, 'data', 'cpu.folded'), FOLDED);
  writeFileSync(join(root, 'data', 'trace.json'), TRACE);
  const body = '<figure class="flame" data-src="data/cpu.folded"><figcaption>CPU.</figcaption></figure>'
    + '<figure class="waterfall" data-src="data/trace.json"><figcaption>Trace.</figcaption></figure>';
  const { html, problems } = built(body, { root });
  assert.deepEqual(problems, []);
  assert.equal(html.match(/<svg /g).length, 2);
  const again = [];
  assert.equal(build(html, { root, problems: again }).match(/<svg /g).length, 2);
  assert.deepEqual(again, []);
});

test('data-src refuses paths outside --root, symlinks out of it and secrets-named files', () => {
  const root = mkdtempSync(join(tmpdir(), 'ha-perf-'));
  const away = mkdtempSync(join(tmpdir(), 'ha-away-'));
  writeFileSync(join(away, 'cpu.folded'), FOLDED);
  symlinkSync(join(away, 'cpu.folded'), join(root, 'link.folded'));
  writeFileSync(join(root, 'secrets.json'), TRACE);
  for (const [src, why] of [['../x.folded', /outside --root/], ['link.folded', /outside --root/], ['secrets.json', /secrets file/], ['none.folded', /no such file/]]) {
    const { html, problems } = built(`<figure class="flame" data-src="${src}"></figure>`, { root });
    assert.match(problems.join('\n'), why, src);
    assert.doesNotMatch(html, /<svg /);
  }
});

test('a renderer problem becomes a build problem named after the figure', () => {
  const { problems } = built('<figure class="waterfall"><script type="application/json">{"nope": 1}</script></figure>');
  assert.match(problems[0], /^waterfall: /);
});

let fx, browser;
before(async () => { fx = fixture(doc(BODY)); browser = await launch(); });
after(() => browser.close());

test('both figures pass verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

test('on a phone the figure scrolls inside its own box at full size', async () => {
  const p = await browser.open(fx.url, { width: 390 });
  const r = await p.eval(`[...document.querySelectorAll('figure.flame .scroll, figure.waterfall .scroll')].map(s => [s.scrollWidth > s.clientWidth, s.querySelector('svg').getBoundingClientRect().width])`);
  await p.close();
  assert.deepEqual(r, [[true, 920], [true, 920]]);
});

test('frames and bars take their colour from theme variables, never from a fixed hex', async () => {
  const p = await browser.open(fx.url);
  const r = await p.eval(`[...document.querySelectorAll('figure.flame rect, figure.waterfall rect.bar')].map(e => getComputedStyle(e).fill)`);
  await p.close();
  assert.ok(r.length && r.every(f => f !== 'rgb(0, 0, 0)' && f !== 'none'), JSON.stringify(r.slice(0, 5)));
});
