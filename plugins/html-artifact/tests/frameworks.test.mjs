import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { renderFishbone } from '../skills/html-artifact/scripts/frameworks.mjs';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

// Text boxes that overlap each other, and line segments of `lines` that cross a text box, inside `sel`.
const COLLISIONS = (sel, lines = 'line') => `(() => {
  const svg = document.querySelector(${JSON.stringify(sel)} + ' svg');
  const boxes = [...svg.querySelectorAll('text')].map(t => ({ t: t.textContent.slice(0, 24), r: t.getBoundingClientRect() }));
  const hit = (a, x, y) => x > a.left + 1 && x < a.right - 1 && y > a.top + 1 && y < a.bottom - 1;
  const meet = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const out = [];
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => { if (meet(a.r, b.r)) out.push(a.t + ' / ' + b.t); }));
  const m = svg.getScreenCTM();
  for (const l of svg.querySelectorAll(${JSON.stringify(lines)})) {
    const len = l.getTotalLength();
    for (let s = 0; s <= len; s += 3) {
      const p = l.getPointAtLength(s).matrixTransform(m);
      const b = boxes.find(b => hit(b.r, p.x, p.y));
      if (b) { out.push('line through ' + b.t); break; }
    }
  }
  return out;
})()`;

const has = (problems, re) => assert.ok(problems.some(p => re.test(p)), `expected a problem matching ${re}, got ${JSON.stringify(problems)}`);
const ribs = svg => [...svg.matchAll(/<g class="rib (top|bottom)" data-cat="([^"]*)"/g)].map(([, side, cat]) => ({ side, cat }));

const FISH = `
problem = p99 latency doubled after release
Method:    no canary | schema change unreviewed
Machine:   undersized pool
  pool size copied from staging
Material:  new ORM version
People:    on-call was new
Measurement: no p99 alert
`;

test('a fishbone draws the problem at the head, one rib per category and the causes as twigs', () => {
  const { svg, problems } = renderFishbone(FISH, 'Why p99 doubled');
  assert.deepEqual(problems, []);
  assert.match(svg, /role="img" aria-label="Why p99 doubled"/);
  assert.match(svg, /class="head"[\s\S]*p99 latency doubled/);
  assert.deepEqual(ribs(svg).map(r => r.cat), ['Method', 'Machine', 'Material', 'People', 'Measurement']);
  for (const cause of ['no canary', 'schema change', 'undersized pool', 'no p99 alert']) assert.match(svg, new RegExp(cause));
});

test('the first three categories sit above the spine and the rest below it', () => {
  assert.deepEqual(ribs(renderFishbone(FISH).svg).map(r => r.side), ['top', 'top', 'top', 'bottom', 'bottom']);
});

test('an indented line is a sub-cause of the cause above it, in the picture and in the text version', () => {
  const { svg } = renderFishbone(FISH);
  assert.match(svg, /<text class="sub"[^>]*>[\s\S]*?pool size copied/);
  assert.match(svg, /<details class="alt"><summary>As text<\/summary>/);
  assert.match(svg, /<details open><summary>Machine<\/summary><ul><li>undersized pool<ul><li>pool size copied from staging<\/li><\/ul><\/li><\/ul><\/details>/);
});

test('twig text wraps at about 18 characters a line', () => {
  const { svg } = renderFishbone('problem = Slow\nMethod: the deploy script skips the warm-up step entirely');
  const lines = [...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map(m => m[1]).filter(l => !/Slow/.test(l));
  assert.ok(lines.length >= 3, `expected the cause to wrap, got ${JSON.stringify(lines)}`);
  for (const l of lines) assert.ok(l.length <= 18, `"${l}" is longer than 18 characters`);
});

test('preset 6m adds an empty rib for every category the text skips, and Manpower fills the People slot', () => {
  const { svg, problems } = renderFishbone('problem = Late release\npreset 6m\nManpower: one reviewer\nMethod: no checklist');
  assert.deepEqual(problems, []);
  assert.deepEqual(ribs(svg).map(r => r.cat), ['Machine', 'Method', 'Material', 'Manpower', 'Measurement', 'Mother Nature']);
});

test('preset 4p and 4s name their four categories', () => {
  assert.deepEqual(ribs(renderFishbone('problem = X\npreset 4p').svg).map(r => r.cat), ['Policies', 'Procedures', 'People', 'Plant']);
  assert.deepEqual(ribs(renderFishbone('problem = X\npreset 4s').svg).map(r => r.cat), ['Surroundings', 'Suppliers', 'Systems', 'Skills']);
});

test('the fishbone reports the mistakes it can find in the text', () => {
  has(renderFishbone('Method: a').problems, /no problem/);
  has(renderFishbone('problem = X\n  orphan').problems, /line 2: .*sub-cause.*no cause/);
  has(renderFishbone('problem = X\npreset 7q').problems, /preset 7q/);
  has(renderFishbone('problem = X\njust words').problems, /line 2: "just words"/);
  has(renderFishbone('problem = X\nA: a\nB: b\nC: c\nD: d\nE: e\nF: f\nG: g').problems, /7 categories/);
});

const page = body => doc(body);
const FISH_FIG = `<figure class="fishbone"><script type="text/fishbone">${FISH}</script><figcaption>Why p99 doubled after the release.</figcaption></figure>`;

test('the build draws figure.fishbone from its text and inlines the frameworks component', () => {
  const html = build(page(FISH_FIG));
  assert.doesNotMatch(html, /type="text\/fishbone"/);
  assert.match(html, /<figure class="fishbone"><div class="scroll"><svg[^>]*aria-label="Why p99 doubled after the release\."/);
  assert.match(html, /data-component="frameworks"/);
});

test('the build reports a fishbone it cannot draw and keeps the text', () => {
  const problems = [];
  const html = build(page('<figure class="fishbone"><script type="text/fishbone">Method: a</script></figure>'), { problems });
  assert.ok(problems.some(p => /^fishbone: .*no problem/.test(p)), JSON.stringify(problems));
  assert.match(html, /type="text\/fishbone"/);
});

test('a fishbone page passes verify, and no twig text overlaps other text or a rib', async () => {
  const fx = fixture(page(FISH_FIG));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
  const p = await browser.open(fx.url);
  assert.deepEqual(await p.eval(COLLISIONS('figure.fishbone', 'line, path')), []);
  await p.close();
});

test('on a phone the fishbone shows its categories as text instead of the picture', async () => {
  const fx = fixture(page(FISH_FIG));
  const p = await browser.open(fx.url, { width: 390 });
  const seen = await p.eval(`({
    svg: document.querySelector('figure.fishbone svg').checkVisibility(),
    cause: [...document.querySelectorAll('figure.fishbone details.alt li')].find(li => li.textContent.startsWith('no canary')).checkVisibility(),
  })`);
  await p.close();
  assert.deepEqual(seen, { svg: false, cause: true });
});
