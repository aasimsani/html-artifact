import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { renderFishbone, renderCynefin, renderIceberg, renderStorymap } from '../skills/html-artifact/scripts/frameworks.mjs';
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

test('a # comment is ignored, but a # inside a cause stays', () => {
  const { svg, problems } = renderFishbone('# causes from the retro\nproblem = X\npreset 4p   # or 4s\nPolicies: ticket #42 ignored\n  # an indented comment');
  assert.deepEqual(problems, []);
  assert.match(svg, /ticket #42 ignored/);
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

const CYN = `
complex: Search relevance | New pricing model
complicated: DB migration
clear: Rotate API keys
chaotic: Outage
confused: Bug or feature? | Flaky test | Slow login | Odd invoice
complex > complicated : pattern found
clear > chaotic : complacency
chaotic > complex : stabilised
`;
// The domain boxes by key, with their rectangle and the item badges inside each.
const domains = svg => Object.fromEntries([...svg.matchAll(/<g class="domain" data-domain="(\w+)"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[\s\S]*?<\/g><!--\/domain-->/g)]
  .map(([all, key, x, y, w, h]) => [key, { x: +x, y: +y, w: +w, h: +h, items: [...all.matchAll(/<g class="item">[\s\S]*?<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]) }]));

test('a Cynefin map puts Complex top left, Complicated top right, Chaotic bottom left and Clear bottom right', () => {
  const { svg, problems } = renderCynefin(CYN, 'Where each problem sits');
  assert.deepEqual(problems, []);
  assert.match(svg, /role="img" aria-label="Where each problem sits"/);
  const d = domains(svg);
  assert.ok(d.complex.x < d.complicated.x && d.complex.y === d.complicated.y);
  assert.ok(d.chaotic.x === d.complex.x && d.chaotic.y > d.complex.y);
  assert.ok(d.clear.x === d.complicated.x && d.clear.y === d.chaotic.y);
  assert.deepEqual(d.complex.items, ['Search relevance', 'New pricing model']);
  assert.deepEqual(d.clear.items, ['Rotate API keys']);
});

test('each domain names its response, and the halves read unordered and ordered', () => {
  const { svg } = renderCynefin(CYN);
  for (const r of ['probe → sense → respond', 'sense → analyse → respond', 'act → sense → respond', 'sense → categorise → respond']) assert.ok(svg.includes(r), r);
  assert.match(svg, />Unordered</);
  assert.match(svg, />Ordered</);
});

test('Confused sits in the middle with three items and a count of the rest', () => {
  const { svg } = renderCynefin(CYN);
  const blob = svg.match(/<g class="confused">[\s\S]*?<\/g>/)[0];
  assert.match(blob, /<ellipse/);
  for (const t of ['Bug or feature?', 'Flaky test', 'Slow login', '+1 more']) assert.ok(blob.includes(t), t);
  assert.ok(!blob.includes('Odd invoice'));
});

test('moves are labelled arrows, the cliff is a jagged line, and a legend explains both', () => {
  const { svg: all } = renderCynefin(CYN);
  const svg = all.split('<p class="legend">')[0];
  assert.equal((svg.match(/<path class="move"/g) || []).length, 3);
  assert.equal((svg.match(/<polygon class="arrowhead"/g) || []).length, 3);
  for (const l of ['pattern found', 'complacency', 'stabilised']) assert.match(svg, new RegExp(`<g class="move-label"><rect[^>]*/><text[^>]*>${l}</text>`));
  assert.match(svg, /<polyline class="cliff" points="([\d.]+,[\d.]+ ){6,}/);
  assert.match(all, /<p class="legend">[\s\S]*move[\s\S]*cliff/);
});

test('the text version stacks Clear, Complicated, Complex, Chaotic and Confused, and spells out each move', () => {
  const { svg } = renderCynefin(CYN);
  const titles = [...svg.matchAll(/<details open><summary>([^<]*)<\/summary>/g)].map(m => m[1].split(' · ')[0]);
  assert.deepEqual(titles, ['Clear', 'Complicated', 'Complex', 'Chaotic', 'Confused']);
  assert.match(svg, /<li>Moves to Chaotic because complacency<\/li>/);
  assert.match(svg, /<li>Odd invoice<\/li>/);
});

test('Mermaid names for the domains work too', () => {
  const { svg, problems } = renderCynefin('obvious: A\nsimple: B\ndisorder: C\nobvious > chaotic');
  assert.deepEqual(problems, []);
  assert.deepEqual(domains(svg).clear.items, ['A', 'B']);
});

test('the Cynefin map reports the mistakes it can find in the text', () => {
  has(renderCynefin('murky: a').problems, /line 1: murky is not a domain/);
  has(renderCynefin('clear > swamp : x').problems, /line 1: swamp is not a domain/);
  has(renderCynefin('clear > clear : x').problems, /line 1: .*itself/);
  has(renderCynefin('clear > chaotic : a\nchaotic > clear : b').problems, /line 2: .*one move/);
  has(renderCynefin('clear > chaotic : this label is far too long to fit').problems, /line 1: .*24/);
  has(renderCynefin('just words').problems, /line 1: "just words"/);
});

const CYN_FIG = `<figure class="cynefin"><script type="text/cynefin">${CYN}</script><figcaption>Where each open problem sits.</figcaption></figure>`;

test('a Cynefin page passes verify, and no text overlaps other text or the cliff', async () => {
  const fx = fixture(page(CYN_FIG));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
  const p = await browser.open(fx.url);
  assert.deepEqual(await p.eval(COLLISIONS('figure.cynefin', '.cliff')), []);
  await p.close();
});

test('on a phone the Cynefin map shows stacked domains instead of the picture', async () => {
  const fx = fixture(page(CYN_FIG));
  const p = await browser.open(fx.url, { width: 390 });
  const seen = await p.eval(`({
    svg: document.querySelector('figure.cynefin svg').checkVisibility(),
    move: [...document.querySelectorAll('figure.cynefin details.alt li')].find(li => li.textContent.startsWith('Moves to Chaotic')).checkVisibility(),
  })`);
  await p.close();
  assert.deepEqual(seen, { svg: false, move: true });
});

const ICE = `
patterns: Errors spike every Monday | Retries double the load
events: Checkout failed for 40 minutes
structures: Batch jobs share the checkout database
mental models: "Batch work is free because it runs at night"
`;

test('an iceberg stacks events above the waterline and patterns, structures and mental models below it', () => {
  const { svg, problems } = renderIceberg(ICE, 'Why checkout keeps failing');
  assert.deepEqual(problems, []);
  const order = [...svg.matchAll(/<div class="band (\w+)"|<p class="waterline"/g)].map(m => m[1] ?? 'waterline');
  assert.deepEqual(order, ['events', 'waterline', 'patterns', 'structures', 'models']);
  assert.match(svg, /<div class="band events"><b>Events<\/b><span class="q">[^<]+<\/span><ul><li>Checkout failed for 40 minutes<\/li><\/ul><\/div>/);
  assert.match(svg, /<li>&quot;Batch work is free because it runs at night&quot;<\/li>/);
});

test('a layer the text skips still shows its question, so the gap is visible', () => {
  const { svg } = renderIceberg('events: Outage');
  assert.match(svg, /<div class="band structures"><b>Structures<\/b><span class="q">[^<]+<\/span><\/div>/);
});

test('the iceberg reports the mistakes it can find in the text', () => {
  has(renderIceberg('feelings: a').problems, /line 1: feelings is not a layer/);
  has(renderIceberg('just words').problems, /line 1: "just words"/);
  has(renderIceberg('').problems, /no layers/);
});

const ICE_FIG = `<figure class="iceberg"><script type="text/iceberg">${ICE}</script><figcaption>Why checkout keeps failing.</figcaption></figure>`;

test('an iceberg page passes verify, widens toward the base on a desktop and stacks evenly on a phone', async () => {
  const fx = fixture(page(ICE_FIG));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
  const widths = `[...document.querySelectorAll('figure.iceberg .band')].map(b => Math.round(b.getBoundingClientRect().width))`;
  const desk = await browser.open(fx.url);
  const w = await desk.eval(widths);
  await desk.close();
  assert.ok(w[0] < w[1] && w[1] < w[2] && w[2] < w[3], `desktop widths ${w}`);
  const phone = await browser.open(fx.url, { width: 390 });
  const pw = await phone.eval(widths);
  await phone.close();
  assert.equal(new Set(pw).size, 1, `phone widths ${pw}`);
});

// The author writes the lists in any order, and data-q places each one.
const QUAD = `<div class="quadrant" data-x="Effort" data-y="Impact">
  <ul data-q="br" data-name="Money pit"><li>Rewrite the billing engine in a new language</li></ul>
  <ul data-q="tl" data-name="Quick wins"><li>Cache the pricing page</li><li>Fix the signup typo</li></ul>
  <ul data-q="tr" data-name="Big bets"><li>Self-serve enterprise plan</li></ul>
  <ul data-q="bl" data-name="Fill-ins"><li>Rename settings tabs</li></ul>
</div>`;
const PLACES = `Object.fromEntries([...document.querySelectorAll('.quadrant > ul')].map(u => {
  const r = u.getBoundingClientRect();
  return [u.dataset.q, { x: Math.round(r.left), y: Math.round(r.top), name: getComputedStyle(u, '::before').content }];
}))`;

test('auto mode inlines the frameworks component for div.quadrant', () => {
  assert.match(build(page(QUAD)), /data-component="frameworks"/);
});

test('a quadrant places each list by data-q, names it from data-name and labels both axes', async () => {
  const fx = fixture(page(QUAD));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
  for (const width of [1280, 390]) {
    const p = await browser.open(fx.url, { width });
    const q = await p.eval(PLACES);
    const axes = await p.eval(`[getComputedStyle(document.querySelector('.quadrant'), '::before').content, getComputedStyle(document.querySelector('.quadrant'), '::after').content]`);
    await p.close();
    assert.ok(q.tl.x < q.tr.x && q.tl.y === q.tr.y, `${width}: tl and tr share the top row`);
    assert.ok(q.bl.x === q.tl.x && q.bl.y > q.tl.y && q.br.y === q.bl.y && q.br.x === q.tr.x, `${width}: bl and br share the bottom row`);
    assert.equal(q.tl.name, '"Quick wins"');
    assert.match(axes[0], /Impact/);
    assert.match(axes[1], /Effort/);
  }
});

test('the eisenhower and impact-effort presets name the quadrants and the axes', async () => {
  const lists = '<ul data-q="tl"><li>a</li></ul><ul data-q="tr"><li>b</li></ul><ul data-q="bl"><li>c</li></ul><ul data-q="br"><li>d</li></ul>';
  const fx = fixture(page(`<div class="quadrant" data-preset="eisenhower">${lists}</div><div class="quadrant" data-preset="impact-effort">${lists}</div>`));
  const p = await browser.open(fx.url);
  const got = await p.eval(`[...document.querySelectorAll('.quadrant')].map(d => ({
    names: [...d.querySelectorAll('ul')].map(u => getComputedStyle(u, '::before').content.replace(/"/g, '')),
    x: getComputedStyle(d, '::after').content, y: getComputedStyle(d, '::before').content }))`);
  await p.close();
  assert.deepEqual(got.map(g => g.names), [['Do', 'Schedule', 'Delegate', 'Delete'], ['Quick wins', 'Big bets', 'Fill-ins', 'Money pit']]);
  assert.match(got[0].x, /urgent/i);
  assert.match(got[0].y, /important/i);
  assert.match(got[1].x, /Effort/);
  assert.match(got[1].y, /Impact/);
});

const STORY = `
Find a product: Search | Browse
Buy: Cart | Pay
--- Walking skeleton
Search: Keyword search
Cart: Add to cart
Pay: Card only
--- Release 2
Search: Filters | Sort by price
Pay: Apple Pay
`;
const cells = row => [...row.matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, , body]) => body.replace(/<\/li><li>/g, ', ').replace(/<[^>]+>/g, ''));

test('a story map puts activities and their steps across the top and one row per release below', () => {
  const { svg, problems } = renderStorymap(STORY, 'Checkout story map');
  assert.deepEqual(problems, []);
  assert.match(svg, /<table aria-label="Checkout story map">/);
  assert.match(svg, /<th scope="colgroup" colspan="2" class="activity">Find a product<\/th><th scope="colgroup" colspan="2" class="activity">Buy<\/th>/);
  const rows = [...svg.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(m => cells(m[1]));
  assert.deepEqual(rows[1], ['', 'Search', 'Browse', 'Cart', 'Pay']);
  assert.deepEqual(rows[2], ['Walking skeleton', 'Keyword search', '', 'Add to cart', 'Card only']);
  assert.deepEqual(rows[3], ['Release 2', 'Filters, Sort by price', '', '', 'Apple Pay']);
});

test('the story map text version lists each activity with its stories tagged by release', () => {
  const { svg } = renderStorymap(STORY);
  assert.match(svg, /<details open><summary>Find a product<\/summary><ul><li>Search<ul><li>Keyword search · Walking skeleton<\/li><li>Filters · Release 2<\/li><li>Sort by price · Release 2<\/li><\/ul><\/li><li>Browse<\/li><\/ul><\/details>/);
});

test('the story map reports the mistakes it can find in the text', () => {
  has(renderStorymap('--- R1\nSearch: a').problems, /no activities/);
  has(renderStorymap('A: Search\n--- R1\nPay: a').problems, /line 3: Pay is not a step/);
  has(renderStorymap('A: Search\nB: Search').problems, /line 2: .*Search.*twice/);
  has(renderStorymap('A: Search\n---\nSearch: a').problems, /line 2: .*name/);
  has(renderStorymap('A: Search\njust words').problems, /line 2: "just words"/);
});

const STORY_FIG = `<figure class="storymap"><script type="text/storymap">${STORY}</script><figcaption>What ships in each release.</figcaption></figure>`;

test('a story map page passes verify and shows one list per activity on a phone', async () => {
  const fx = fixture(page(STORY_FIG));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
  const p = await browser.open(fx.url, { width: 390 });
  const seen = await p.eval(`({
    table: document.querySelector('figure.storymap table').checkVisibility(),
    story: [...document.querySelectorAll('figure.storymap details.alt li')].find(li => li.textContent.startsWith('Apple Pay')).checkVisibility(),
  })`);
  await p.close();
  assert.deepEqual(seen, { table: false, story: true });
});
