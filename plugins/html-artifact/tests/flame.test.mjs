import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProfile, renderFlame } from '../skills/html-artifact/scripts/flame.mjs';

const kid = (n, ...path) => path.reduce((x, name) => x.kids.get(name), n);

test('folded stacks build a prefix tree, and identical stacks sum', () => {
  const { root, unit, problems } = parseProfile('main;a;b;c 1\nmain;a;b;d 4\nmain;a;b 5\nmain;e 2\nmain;e 3');
  assert.deepEqual(problems, []);
  assert.equal(unit, 'samples');
  assert.equal(root.v, 15);
  assert.equal(kid(root, 'main', 'a').v, 10);
  assert.equal(kid(root, 'main', 'e').v, 5);
  assert.equal(kid(root, 'main', 'a', 'b').self, 5);
});

test('a folded line without a count is a problem', () => {
  const { problems } = parseProfile('main;a 3\nmain;b\n');
  assert.match(problems[0], /line 2/);
});

const FRAMES = { frames: [{ name: 'main', file: 'app.js' }, { name: 'parse', file: 'parser.js' }, { name: 'eval', file: 'vm.js' }, { name: 'gc' }] };

test('speedscope sampled profiles sum weights per stack, root first', () => {
  const json = { shared: FRAMES, profiles: [{ type: 'sampled', unit: 'milliseconds', samples: [[0, 1], [0, 1], [0, 2], [0, 2, 3]], weights: [2, 3, 4, 1] }] };
  const { root, unit, problems } = parseProfile(JSON.stringify(json));
  assert.deepEqual(problems, []);
  assert.equal(unit, 'milliseconds');
  assert.equal(root.v, 10);
  assert.equal(kid(root, 'main').v, 10);
  assert.equal(kid(root, 'main', 'parse').v, 5);
  assert.equal(kid(root, 'main', 'eval').v, 5);
  assert.equal(kid(root, 'main', 'eval', 'gc').v, 1);
  assert.equal(kid(root, 'main', 'parse').file, 'parser.js');
});

test('speedscope samples written leaf first come out the same as root first', () => {
  const json = { shared: FRAMES, profiles: [{ type: 'sampled', unit: 'none', samples: [[1, 0], [1, 0], [2, 0], [3, 2, 0]], weights: [2, 3, 4, 1] }] };
  const { root } = parseProfile(JSON.stringify(json));
  assert.equal(kid(root, 'main').v, 10);
  assert.equal(kid(root, 'main', 'eval', 'gc').v, 1);
});

test('speedscope evented profiles weigh each stack by the time it was open', () => {
  const events = [['O', 0, 0], ['O', 2, 1], ['C', 7, 1], ['O', 7, 2], ['O', 8, 3], ['C', 9, 3], ['C', 10, 2], ['C', 10, 0]]
    .map(([type, at, frame]) => ({ type, at, frame }));
  const json = { shared: FRAMES, profiles: [{ type: 'evented', unit: 'milliseconds', startValue: 0, endValue: 10, events }] };
  const { root } = parseProfile(JSON.stringify(json));
  assert.equal(kid(root, 'main').v, 10);
  assert.equal(kid(root, 'main').self, 2);
  assert.equal(kid(root, 'main', 'parse').v, 5);
  assert.equal(kid(root, 'main', 'eval').v, 3);
  assert.equal(kid(root, 'main', 'eval', 'gc').v, 1);
});

test('JSON that is not a speedscope file is a problem', () => {
  assert.match(parseProfile('{"nodes": []}').problems[0], /speedscope/);
});

// Each drawn frame as { name, x, y, w, cls, label, title }, read back from the SVG.
const frames = html => [...html.matchAll(/<g class="([^"]*)"><title>([^<]*)<\/title><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"[^>]*\/>(?:<text[^>]*>([^<]*)<\/text>)?<\/g>/g)]
  .map(([, cls, title, x, y, w, label]) => ({ name: title.split(' · ')[0], title, cls, x: +x, y: +y, w: +w, label }));
const STACKS = 'main;b_load;read 30\nmain;a_parse;lex 50\nmain;a_parse 10\nmain;c 10';

test('frames sit alphabetically under their parent, as wide as their share of the total', () => {
  const { html, problems } = renderFlame(STACKS, { caption: 'Where CPU goes' });
  assert.deepEqual(problems, []);
  const f = Object.fromEntries(frames(html).map(x => [x.name, x]));
  assert.equal(f.all.w, 920);
  assert.equal(f.main.y, f.all.y + 18);
  assert.equal(f.a_parse.x, f.main.x);
  assert.equal(f.a_parse.w, 552);
  assert.equal(f.b_load.x, f.a_parse.x + f.a_parse.w);
  assert.equal(f.c.x, f.b_load.x + f.b_load.w);
  assert.equal(f.lex.y, f.a_parse.y + 18);
});

test('every frame names itself, its value and its share in a title, so hover works without JS', () => {
  const f = frames(renderFlame(STACKS).html).find(x => x.name === 'a_parse');
  assert.equal(f.title, 'a_parse · 60 samples · 60%');
});

test('a label shows when three characters fit, and a long name is cut with ..', () => {
  const long = 'com.example.service.RequestHandler.handleIncomingRequest';
  const { html } = renderFlame(`main;${long} 80\nmain;tiny 10\nmain;z 910`);
  const f = Object.fromEntries(frames(html).map(x => [x.name, x]));
  assert.equal(f.tiny.label, undefined);
  assert.ok(f[long].label.endsWith('..'));
  assert.ok(f[long].label.length * 7.2 <= f[long].w - 6);
});

test('frames thinner than 0.1px merge into one hatched block so the row still adds up', () => {
  const tiny = Array.from({ length: 5 }, (_, i) => `main;t${i} 1`).join('\n');
  const { html } = renderFlame(`main;big 100000\n${tiny}`);
  const f = frames(html);
  const other = f.filter(x => x.cls.includes('other'));
  assert.equal(other.length, 1);
  assert.ok(!f.some(x => /^t\d$/.test(x.name)));
  const row = f.filter(x => x.y === f.find(y => y.name === 'big').y);
  assert.ok(Math.abs(row.reduce((a, x) => a + x.w, 0) - 920) < 0.2);
});

test('data-orient="up" puts the root at the bottom', () => {
  const f = Object.fromEntries(frames(renderFlame(STACKS, { orient: 'up' }).html).map(x => [x.name, x]));
  assert.ok(f.all.y > f.main.y && f.main.y > f.lex.y);
});

test('colour follows the module, so frames from one module share a colour on every build', () => {
  const colour = html => Object.fromEntries(frames(html).map(x => [x.name, x.cls.match(/\bc\d\b/)?.[0]]));
  const a = colour(renderFlame('main;pkg.mod.fn 1\nmain;pkg.mod.other 1\nmain;zz.y 1').html);
  assert.ok(a['pkg.mod.fn']);
  assert.equal(a['pkg.mod.fn'], a['pkg.mod.other']);
  const json = { shared: FRAMES, profiles: [{ type: 'sampled', samples: [[0, 1], [0, 2]], weights: [1, 1] }] };
  assert.deepEqual(colour(renderFlame(JSON.stringify(json)).html), colour(renderFlame(JSON.stringify(json)).html));
});

test('a profile deeper than 40 frames is cut at 40 rows with a problem', () => {
  const deep = Array.from({ length: 50 }, (_, i) => `f${i}`).join(';');
  const { html, problems } = renderFlame(`${deep} 1`);
  assert.equal(new Set(frames(html).map(x => x.y)).size, 40);
  assert.match(problems[0], /50 frames deep/);
});

test('data-focus marks the frames whose name matches', () => {
  const f = frames(renderFlame(STACKS, { focus: 'parse' }).html);
  assert.deepEqual(f.filter(x => x.cls.includes('focus')).map(x => x.name), ['a_parse']);
});

test('the picture is an image named by its caption, with a text table of the top frames', () => {
  const { html } = renderFlame(STACKS, { caption: 'Where CPU goes' });
  assert.match(html, /<svg [^>]*role="img" aria-label="Where CPU goes"/);
  const alt = html.match(/<details class="alt"><summary>As text<\/summary>([\s\S]*)<\/details>/)[1];
  const bySelf = alt.match(/<table>[\s\S]*?<\/table>/)[0];
  assert.match(bySelf, /<td>lex<\/td><td>50<\/td><td>50%<\/td><td>50<\/td>/);
  assert.ok(bySelf.indexOf('lex') < bySelf.indexOf('read'));
});

test('a speedscope sample naming a missing frame is a problem, not a crash', () => {
  const json = { shared: FRAMES, profiles: [{ type: 'sampled', samples: [[0, 9]], weights: [1] }] };
  assert.match(parseProfile(JSON.stringify(json)).problems[0], /could not be read/);
});
