import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const BODY = `
<figure class="flow"><ol>
  <li>Client<small>browser or SDK</small></li>
  <li data-label="HTTPS">Edge proxy<small>global 5k rps</small></li>
  <li data-label="per key" data-tone="low">Rate limiter<small>token bucket</small></li>
</ol><figcaption>Where the limiter sits.</figcaption></figure>
<figure class="diagram">
  <svg viewBox="0 0 640 220" role="img" aria-label="Limiter and its store">
    <g class="node" data-detail="Terminates TLS and enforces the global 5k rps cap."><rect x="10" y="40" width="160" height="56" rx="6"/><text x="90" y="72">edge proxy</text></g>
    <g class="node hot" data-detail="Holds one token bucket per API key."><rect x="250" y="40" width="160" height="56" rx="6"/><text x="330" y="72">rate limiter</text></g>
    <g class="node store"><path d="M260,160 a70,10 0 0 1 140,0 v40 a70,10 0 0 1 -140,0 z"/><text x="330" y="192">Redis</text></g>
    <path class="edge" d="M170,68 L248,68"/>
    <path class="edge async" d="M330,96 L330,148"/>
    <g class="label"><rect x="180" y="44" width="60" height="18"/><text x="210" y="57">request</text></g>
    <g class="node"><rect x="460" y="40" width="160" height="64" rx="6"/>
      <foreignObject x="460" y="40" width="160" height="64"><div class="fo" xmlns="http://www.w3.org/1999/xhtml">Authentication and authorization service<small>tier 0</small></div></foreignObject></g>
  </svg>
  <figcaption>The limiter reads and writes Redis on every request.</figcaption>
</figure>`;

let fx, browser;
before(async () => { fx = fixture(doc(BODY)); browser = await launch(); });
after(() => browser.close());

test('auto mode inlines the diagram component', () => {
  assert.match(readFileSync(fx.file, 'utf8'), /data-component="diagram"/);
});

test('flow and svg diagram pass verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

test('flow lays out as a row on desktop and a column on a phone', async () => {
  const pos = async width => {
    const p = await browser.open(fx.url, { width });
    const r = await p.eval(`[...document.querySelectorAll('.flow li')].map(li => { const b = li.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; })`);
    await p.close();
    return r;
  };
  const desk = await pos(1280), phone = await pos(400);
  assert.ok(desk.every(([, y]) => y === desk[0][1]));
  assert.ok(phone.every(([x]) => x === phone[0][0]));
});

test('every edge gets an arrowhead and async edges are dashed', async () => {
  const p = await browser.open(fx.url);
  const r = await p.eval(`[...document.querySelectorAll('.diagram .edge')].map(e => [e.getAttribute('marker-end') || getComputedStyle(e).markerEnd, getComputedStyle(e).strokeDasharray])`);
  await p.close();
  assert.ok(r.every(([m]) => m && m !== 'none'), JSON.stringify(r));
  assert.notEqual(r[1][1], 'none');
});

test('activating a node with data-detail shows its detail under the figure', async () => {
  const p = await browser.open(fx.url);
  const shown = await p.eval(`(() => {
    const node = document.querySelectorAll('.diagram .node')[1];
    node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const panel = document.querySelector('.diagram .detail');
    return [node.getAttribute('tabindex'), panel && !panel.hidden ? panel.textContent : ''];
  })()`);
  await p.close();
  assert.equal(shown[0], '0');
  assert.match(shown[1], /token bucket per API key/);
});

test('copy svg produces standalone markup with inline colours', async () => {
  const p = await browser.open(fx.url);
  const svg = await p.eval(`HA.diagram.serialize(document.querySelector('.diagram svg'))`);
  const hasButton = await p.eval(`!!document.querySelector('.diagram button.copy-svg')`);
  await p.close();
  assert.ok(hasButton);
  assert.match(svg, /^<svg[^>]*xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /stroke="rgb/);
  assert.doesNotMatch(svg, /var\(--/);
});

test('a .fo label inside foreignObject wraps to fit its box', async () => {
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => { const d = document.querySelector('.diagram .fo'); const cs = getComputedStyle(d);
    return { over: d.scrollWidth - d.clientWidth, overY: d.scrollHeight - d.clientHeight, wrap: cs.overflowWrap, size: parseFloat(cs.fontSize), align: cs.textAlign, pad: parseFloat(cs.paddingLeft) }; })()`);
  await p.close();
  assert.ok(r.over <= 1 && r.overY <= 1, JSON.stringify(r));
  assert.ok(r.size >= 12);
  assert.equal(r.wrap, 'anywhere');
  assert.equal(r.align, 'center');
  assert.ok(r.pad >= 8, 'label needs 8px of padding');
});

test('a flow label fits its gap word by word and sits above the arrow', async () => {
  const long = fixture(doc(`<figure class="flow"><ol>
    <li>Staff in /admin<small>assign the role</small></li>
    <li data-label="role_name = implementation">Room membership<small>no seat used</small></li>
    <li data-label="room login">Consultant<small>past the IP allowlist</small></li>
    <li data-label="Admin minus 7">Customer app<small>every write posts to Slack</small></li>
  </ol></figure>`), 'long-label');
  const p = await browser.open(long.url, { width: 1280 });
  const r = await p.eval(`(() => { const ctx = document.createElement('canvas').getContext('2d');
    return [...document.querySelectorAll('.flow li[data-label]')].map(li => {
      const a = getComputedStyle(li, '::after'), b = getComputedStyle(li, '::before');
      ctx.font = a.font;
      const word = Math.max(...li.dataset.label.split(' ').map(w => ctx.measureText(w).width));
      const gap = li.getBoundingClientRect().left - li.previousElementSibling.getBoundingClientRect().right;
      const room = gap - parseFloat(a.paddingLeft) - parseFloat(a.paddingRight);
      const labelBottom = parseFloat(a.top) + parseFloat(a.height), arrowTop = li.offsetHeight / 2 - parseFloat(b.height) / 2;
      return { word, room, labelBottom, arrowTop };
    }); })()`);
  await p.close();
  for (const g of r) {
    assert.ok(g.room >= g.word, JSON.stringify(g));
    assert.ok(g.labelBottom <= g.arrowTop, JSON.stringify(g));
  }
});
