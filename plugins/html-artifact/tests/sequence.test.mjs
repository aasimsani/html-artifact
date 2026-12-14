import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderSequence } from '../skills/html-artifact/scripts/sequence.mjs';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { doc, fixture } from './helpers.mjs';

const OAUTH = `
user = Browser [actor]
app = Web app
idp = Auth server [external]
api = Resource API
user -> app : GET /login
app ..> user : 302 to /authorize
user -> idp : GET /authorize?code_challenge
idp ..> user : 302 /callback?code
user -> app : GET /callback?code&state
app -> app : check state
app -> idp : POST /token code + verifier
alt verifier ok
  idp ..> app : access + refresh token
  app -> api : GET /me (Bearer)
  api ..> app : 200 profile
  app ..> user : set session, 302 /
else bad code
  idp ..> app : 400 invalid_grant
  app ..> user : 401 sign in again
end
`;

const CACHE = `
client = Client
svc = Orders API
cache = Redis [store]
db = Postgres [store]
client -> svc : GET /orders/42
svc -> cache : GET order:42
cache ..> svc : nil (miss)
loop up to 3 tries, 100ms backoff
  svc -> db : SELECT order 42
  db ..> svc : timeout / row
end
svc --> cache : SET order:42 EX 300
note svc : stale reads possible for 300s
svc ..> client : 200 order
`;

const parts = svg => [...svg.matchAll(/<g class="part([^"]*)"><(rect|path)[^>]*>[\s\S]*?<text x="([\d.]+)"[^>]*>([^<]*)<\/text><\/g>/g)]
  .map(([, cls, shape, x, label]) => ({ cls: cls.trim(), shape, x: +x, label }));
const lifeX = svg => [...svg.matchAll(/<line class="life" x1="([\d.]+)"/g)].map(m => +m[1]);
const msgs = svg => [...svg.matchAll(/<g class="msg (\w+)" data-n="(\d+)"><path class="line" d="([^"]+)"\/>[\s\S]*?<\/g>/g)]
  .map(([whole, kind, n, d]) => ({ kind, n: +n, d, whole, pts: [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(p => [+p[1], +p[2]]) }));
const acts = svg => [...svg.matchAll(/<rect class="act" x="([\d.]+)" y="([\d.]+)" width="10" height="([\d.]+)"/g)]
  .map(([, x, y, h]) => ({ x: +x, y: +y, h: +h }));
const has = (problems, re) => assert.ok(problems.some(p => re.test(p)), `expected a problem matching ${re}, got ${JSON.stringify(problems)}`);

test('participants become header boxes in column order, each over its own lifeline', () => {
  const { svg, problems } = renderSequence(OAUTH, 'OAuth');
  assert.deepEqual(problems, []);
  const p = parts(svg);
  assert.deepEqual(p.map(x => x.label), ['Browser', 'Web app', 'Auth server', 'Resource API']);
  const xs = lifeX(svg);
  assert.equal(xs.length, 4);
  assert.ok(xs.every((x, i) => i === 0 || x > xs[i - 1]), 'lifelines run left to right');
  assert.match(parts(svg)[0].cls, /actor/);
  assert.match(parts(svg)[2].cls, /external/);
  assert.equal(parts(renderSequence(CACHE).svg)[2].shape, 'path', 'a store is a cylinder');
});

test('every message is numbered in order, and the svg is an image named by the caption', () => {
  const { svg } = renderSequence(OAUTH, 'The OAuth code exchange');
  assert.deepEqual(msgs(svg).map(m => m.n), Array.from({ length: 13 }, (_, i) => i + 1));
  assert.match(svg, /<svg [^>]*role="img" aria-label="The OAuth code exchange"/);
  for (const m of msgs(svg)) assert.match(m.whole, new RegExp(`<circle [^>]*/><text class="n"[^>]*>${m.n}</text>`));
});

test('the text alternative lists every message with its number, and frames as headed groups', () => {
  const { svg } = renderSequence(OAUTH);
  const alt = svg.match(/<details class="alt"><summary>As text<\/summary>([\s\S]*)<\/details>/)?.[1];
  assert.ok(alt, 'a details.alt follows the svg');
  assert.match(alt, /<li value="1">Browser → Web app: GET \/login<\/li>/);
  assert.match(alt, /<li value="2">Web app → Browser \(reply\): 302 to \/authorize<\/li>/);
  assert.match(alt, /<li class="frame"><b>alt \[verifier ok\]<\/b><ol><li value="8">/);
  assert.match(alt, /<b>else \[bad code\]<\/b><ol><li value="12">Auth server → Web app \(reply\): 400 invalid_grant/);
  assert.ok(svg.indexOf('<details') > svg.indexOf('</svg>'));
});

test('a call opens an activation on its target, the reply closes it, and both arrows end at the bar edge', () => {
  const { svg } = renderSequence(OAUTH);
  const [user, app] = lifeX(svg), m = msgs(svg);
  assert.deepEqual(m[0].pts, [[user, m[0].pts[0][1]], [app - 5, m[0].pts[0][1]]], 'the call ends at the left edge of the new bar');
  assert.deepEqual(m[1].pts.map(p => p[0]), [app - 5, user], 'the reply leaves the bar edge and ends at the bare lifeline');
  const bar = acts(svg).find(a => a.x === app - 5 && a.y === m[0].pts[0][1]);
  assert.ok(bar, 'a bar starts where the call arrives');
  assert.equal(bar.y + bar.h, m[1].pts[0][1], 'the bar ends where the reply leaves');
});

test('a call made while active starts from the bar edge, and a nested call stacks 5px to the right', () => {
  const { svg } = renderSequence(CACHE);
  const [, svc, cache] = lifeX(svg), m = msgs(svg);
  assert.equal(m[1].pts[0][0], svc + 5, 'svc calls Redis from the right edge of its bar');
  assert.equal(m[1].pts.at(-1)[0], cache - 5);
});

test('an else branch reopens the activations the alt started with', () => {
  const { svg, problems } = renderSequence(OAUTH);
  assert.deepEqual(problems, []);
  const [, , idp] = lifeX(svg), m = msgs(svg);
  assert.equal(m[11].pts[0][0], idp - 5, 'the 400 reply leaves the reopened bar on the auth server');
});

test('a call has a filled head, and an async message or a reply has an open one', () => {
  const m = msgs(renderSequence(CACHE).svg);
  assert.match(m[0].whole, /<path class="head" d=/);
  assert.equal(m[2].kind, 'reply');
  assert.match(m[2].whole, /<path class="head open" d=/);
  assert.equal(m[5].kind, 'async');
  assert.match(m[5].whole, /<path class="head open" d=/);
});

test('a reply with no open activation is a problem', () => {
  has(renderSequence('a = A\nb = B\nb ..> a : hi').problems, /reply .*has no open activation/);
});

test('a self-call loops out to the right and back into a short nested bar, with its label beside the loop', () => {
  const { svg } = renderSequence(OAUTH);
  const [, app, idp] = lifeX(svg), m = msgs(svg);
  const self = m[5];
  assert.ok(self.pts.length >= 4, 'the self-call is a loop');
  assert.equal(self.pts[0][0], app + 5, 'it leaves the right edge of the open bar');
  assert.equal(self.pts.at(-1)[0], app + 10, 'it returns to the right edge of a nested bar');
  assert.ok(self.pts.at(-1)[1] > self.pts[0][1]);
  assert.ok(acts(svg).some(a => a.x === app && a.y < self.pts.at(-1)[1] && a.y + a.h > self.pts.at(-1)[1]), 'the nested bar sits 5px right');
  const label = self.whole.match(/<text class="label self" x="([\d.]+)"/);
  assert.ok(label && +label[1] > Math.max(...self.pts.map(p => p[0])), 'the label sits right of the loop');
  assert.ok(idp - app >= 38 + 'check state'.length * 7.2 + 16, 'the gap leaves room for the label');
  assert.equal(m[10].pts[0][0], app - 5, 'the nested bar is closed again, so the later reply leaves the outer bar');
});

const frames = svg => [...svg.matchAll(/<g class="frame"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"\/>([\s\S]*?)<\/g>/g)]
  .map(([, x, y, w, h, body]) => ({ x: +x, y: +y, w: +w, h: +h, body }));

test('an alt frame encloses its messages, with a tabbed keyword, its condition and a dashed else divider', () => {
  const { svg } = renderSequence(OAUTH);
  const [, app, , api] = lifeX(svg), m = msgs(svg);
  const [f] = frames(svg);
  assert.ok(f, 'the alt is drawn');
  assert.ok(f.x <= app - 12 && f.x + f.w >= api + 12, 'it spans the lifelines its messages touch, padded');
  assert.ok(f.y < m[7].pts[0][1] && f.y + f.h > m[12].pts[0][1], 'it spans its messages top to bottom');
  assert.match(f.body, /<path class="tab" d="[^"]+"\/><text class="kw" [^>]*>alt<\/text><text class="cond" [^>]*>\[verifier ok\]<\/text>/);
  const div = f.body.match(/<line class="divider" x1="[\d.]+" y1="([\d.]+)"/);
  assert.ok(div && +div[1] > m[10].pts[0][1] && +div[1] < m[11].pts[0][1], 'the divider sits between the branches');
  assert.match(f.body, /<text class="cond" [^>]*>\[bad code\]<\/text>/);
});

test('a loop frame shows its condition, and an outer frame pads 8px wider than the one inside it', () => {
  assert.match(frames(renderSequence(CACHE).svg)[0].body, />loop<\/text><text class="cond" [^>]*>\[up to 3 tries, 100ms backoff\]</);
  const [outer, inner] = frames(renderSequence('a = A\nb = B\nopt cached\n  par\n    a -> b : m\n  and\n    a --> b : n\n  end\nend').svg);
  assert.equal(inner.x - outer.x, 8);
  assert.ok(inner.y > outer.y && inner.y + inner.h < outer.y + outer.h);
});

test('a frame with no end is a problem, and else outside an alt is one too', () => {
  const r = renderSequence('a = A\nb = B\nloop forever\na -> b : ping');
  has(r.problems, /"loop" on line 3 has no end/);
  assert.equal(frames(r.svg).length, 1, 'the frame is still drawn');
  has(renderSequence('a = A\nb = B\nopt x\nelse y\nend').problems, /"else" belongs inside alt/);
});

const notes = svg => [...svg.matchAll(/<g class="note"><path d="M([\d.]+),([\d.]+) h([\d.]+)[^"]*"\/><text [^>]*>([^<]*)<\/text><\/g>/g)]
  .map(([, x, y, w, text]) => ({ x: +x, y: +y, w: +w + 8, text }));

test('a note on one lifeline sits right of it, in time order, and clear of the next lifeline', () => {
  const { svg } = renderSequence(CACHE);
  const [, svc, cache] = lifeX(svg), m = msgs(svg);
  const [n] = notes(svg);
  assert.equal(n.text, 'stale reads possible for 300s');
  assert.ok(n.x > svc && n.x + n.w < cache - 5, 'the note sits between its lifeline and the next one');
  assert.ok(n.y > m[5].pts[0][1] && n.y < m[6].pts[0][1], 'the note sits between messages 6 and 7');
  assert.match(svg, /<li class="note">Note on Orders API: stale reads possible for 300s<\/li>/);
});

test('a note on two lifelines spans both, and a frame grows to hold its notes', () => {
  const { svg } = renderSequence('a = A\nb = B\nc = C\nopt\n  note a c : both ends retry with jitter\nend');
  const [a, , c] = lifeX(svg), [n] = notes(svg), [f] = frames(svg);
  assert.ok(n.x < a && n.x + n.w > c);
  assert.ok(f.x < n.x && f.x + f.w > n.x + n.w);
});

test('more than 6 participants or 30 messages is a problem, and the diagram is still drawn', () => {
  const seven = renderSequence('abcdefg'.split('').map(c => `${c} = ${c.toUpperCase()}`).join('\n'));
  has(seven.problems, /7 participants/);
  assert.ok(seven.svg);
  const many = renderSequence(`a = A\nb = B\n${'a --> b : ping\n'.repeat(31)}`);
  has(many.problems, /31 messages/);
  assert.ok(many.svg);
});

test('a label over 40 characters is a problem, and it wraps onto more lines instead of widening the gap', () => {
  const long = 'POST /v2/payments/intents/confirm with idempotency key';
  const { svg, problems } = renderSequence(`a = A\nb = B\na -> b : ${long}\nb ..> a : ok`);
  has(problems, new RegExp(`${long.length} characters`));
  const [m] = msgs(svg);
  assert.equal((m.whole.match(/<text class="label"/g) || []).length, 2);
  const [a, b] = lifeX(svg);
  assert.ok(b - a <= 40 * 7.2 + 56 + 1, 'the gap stops growing at 40 characters');
});

test('a message or note naming an unknown participant stops the drawing', () => {
  const r = renderSequence('a = A\na -> ghost : hi');
  assert.equal(r.svg, null);
  has(r.problems, /line 2: "ghost" is not a participant/);
  has(renderSequence('a = A\nnote a nobody : hi').problems, /"nobody" is not a participant/);
});

test('the build draws a text/sequence block inside figure.diagram and inlines the sequence component', () => {
  const problems = [];
  const html = build(doc(`<figure class="diagram"><script type="text/sequence">${CACHE}</script><figcaption>A cache miss retries the database.</figcaption></figure>
<figure class="diagram"><script type="text/sequence">a = A\na -> ghost : hi</script><figcaption>Broken.</figcaption></figure>`), { problems });
  assert.match(html, /<svg class="sequence" [^>]*role="img" aria-label="A cache miss retries the database\."/);
  assert.match(html, /<\/svg><\/div><div class="legend">[\s\S]*?<details class="alt">/);
  assert.match(html, /<style data-component="sequence">/);
  assert.match(html, /<script type="text\/sequence">a = A/, 'a sequence the build cannot draw stays as text');
  assert.deepEqual(problems, ['sequence: line 2: "ghost" is not a participant. Define it as ghost = Label']);
});

test('the legend names only the arrow and participant kinds the diagram uses', () => {
  const legend = svg => svg.match(/<div class="legend">([\s\S]*?)<\/div>/)[1];
  const cache = legend(renderSequence(CACHE).svg);
  for (const word of ['call', 'async', 'reply', 'data store']) assert.match(cache, new RegExp(word));
  assert.doesNotMatch(cache, /external|actor/);
  const oauth = legend(renderSequence(OAUTH).svg);
  assert.match(oauth, /external/);
  assert.match(oauth, /person/);
  assert.doesNotMatch(oauth, /async/);
});

test('an actor header carries a stick figure', () => {
  const [actor] = renderSequence(OAUTH).svg.match(/<g class="part actor">[\s\S]*?<\/text><\/g>/);
  assert.match(actor, /<circle /);
});

test('an @time prefix prints a time column and shifts the lifelines right', () => {
  const plain = renderSequence('a = A\nb = B\na -> b : INVITE');
  const timed = renderSequence('a = A\nb = B\n@0ms a -> b : INVITE\n@120ms b ..> a : 180 Ringing');
  assert.deepEqual(timed.problems, []);
  assert.match(timed.svg, /<text class="time" x="24" y="[\d.]+">120ms<\/text>/);
  assert.ok(lifeX(timed.svg)[0] > lifeX(plain.svg)[0]);
  assert.match(timed.svg, /<li value="2">\[120ms\] B → A \(reply\): 180 Ringing<\/li>/);
});

test('a header label sits inside its box', () => {
  const ys = [...renderSequence(OAUTH).svg.matchAll(/<g class="part[^"]*">(?:(?!<\/g>)[\s\S])*?<text x="[\d.]+" y="([^"]*)"/g)].map(m => m[1]);
  assert.equal(ys.length, 4);
  for (const y of ys) assert.ok(+y > 24 && +y < 60, `header text y="${y}" is outside the 24–60 box`);
});

test('a label the gap was widened for stays on one line', () => {
  const { svg } = renderSequence('alice = Alice phone [actor]\nproxy = SIP proxy\nbob = Bob phone [actor]\nalice -> proxy : x\nproxy -> bob : x\nbob ..> proxy : 180 Ringing');
  assert.equal((msgs(svg)[2].whole.match(/<text class="label"/g) || []).length, 1);
});

test('frame tabs draw over the activation bars, so a bar never hides the keyword', () => {
  const { svg } = renderSequence(OAUTH);
  assert.ok(svg.indexOf('<g class="frame">') > svg.lastIndexOf('<rect class="act"'));
});

test('a built page with sequence diagrams passes verify in both themes at both widths', async () => {
  const fx = fixture(doc(`<figure class="diagram"><script type="text/sequence">${OAUTH}</script><figcaption>OAuth.</figcaption></figure>
<figure class="diagram"><script type="text/sequence">${CACHE}</script><figcaption>Cache miss.</figcaption></figure>`));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});
