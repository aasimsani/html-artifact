import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { renderDiagram } from '../skills/html-artifact/scripts/diagram.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

// A three-tier app across two availability zones, with the VPC and subnets as nested zones.
export const AWS = `
users = Users / browsers [external]
alb   = ALB / public subnets a+b
web-a = Web / ASG, :8080
web-b = Web / ASG, :8080
app-a = App / :9000
app-b = App / :9000
db-a  = Aurora writer / :5432 [store]
db-b  = Aurora reader / :5432 [store]

zone vpc    = VPC us-east-1 / 10.0.0.0/16 [boundary] { alb az-a az-b }
zone az-a   = AZ us-east-1a { priv-a data-a }
zone az-b   = AZ us-east-1b { priv-b data-b }
zone priv-a = App / 10.0.11.0/24 { web-a app-a }
zone priv-b = App / 10.0.12.0/24 { web-b app-b }
zone data-a = Data / 10.0.21.0/24 { db-a }
zone data-b = Data / 10.0.22.0/24 { db-b }

| .     | users | .     |
| .     | alb   | .     |
| web-a | .     | web-b |
| app-a | .     | app-b |
| db-a  | .     | db-b  |

users -> alb : HTTPS 443
alb -> web-a : HTTP 8080
alb -> web-b : HTTP 8080
web-a -> app-a : gRPC 9000
web-b -> app-b : gRPC 9000
app-a -> db-a : SQL 5432
app-b -> db-a : writes 5432
db-a --> db-b : replication
`;

// A namespace inside a cluster, with the managed database outside both.
export const K8S = `
client = Client / mobile, web [external]
lb     = Cloud LB / TCP 443
ing    = Ingress shop / TLS, host shop.example.com
svc    = Service api / ClusterIP :80
deploy = Deployment api / 3 pods :8080
db     = Postgres / managed, 10.20.5.4:5432 [store]

zone cloud   = Cloud account [external] { lb cluster }
zone cluster = EKS prod / 10.1.0.0/16 [boundary] { ns }
zone ns      = Namespace shop { ing svc deploy }

| client | .  |
| lb     | .  |
| ing    | .  |
| svc    | .  |
| deploy | db |

client -> lb : HTTPS
lb -> ing : HTTPS 443
ing -> svc : HTTP /api
svc -> deploy : port 8080
deploy -> db : SQL 5432, TLS
`;

const has = (problems, re) => assert.ok(problems.some(p => re.test(p)), `expected a problem matching ${re}, got ${JSON.stringify(problems)}`);
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (k, z) => k.x >= z.x && k.y >= z.y && k.x + k.w <= z.x + z.w && k.y + k.h <= z.y + z.h;
// Each zone frame in paint order, read back from the svg.
const frames = svg => [...svg.matchAll(/<g class="zone([^"]*)" data-zone="([^"]+)"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*\/><rect class="tag"[^>]*\/><text[^>]*>([^<]*)<\/text><\/g>/g)]
  .map(([, cls, id, x, y, w, h, text]) => ({ cls: cls.trim(), id, x: +x, y: +y, w: +w, h: +h, text }));

test('a zone line draws a labelled frame, and a CIDR survives in the sublabel', () => {
  const { svg, problems } = renderDiagram(AWS);
  assert.deepEqual(problems, []);
  const z = Object.fromEntries(frames(svg).map(f => [f.id, f]));
  assert.equal(Object.keys(z).length, 7);
  assert.equal(z.vpc.text, 'VPC us-east-1 · 10.0.0.0/16');
  assert.equal(z['priv-a'].text, 'App · 10.0.11.0/24');
  assert.equal(z.vpc.cls, 'boundary');
  assert.equal(z['az-a'].cls, '');
  assert.match(renderDiagram(K8S).svg, /managed, 10\.20\.5\.4:5432/);
  assert.match(renderDiagram('a = Host / 10.0.0.0/16\nb = B\na -> b').svg, /<small>10\.0\.0\.0\/16<\/small>/);
});

test('every zone holds its members, keeps out other nodes, and nests inside its parent', () => {
  for (const src of [AWS, K8S]) {
    const { problems, layout } = renderDiagram(src);
    assert.deepEqual(problems, []);
    const { zones, nodes } = layout;
    const parent = new Map(zones.flatMap(z => z.members.map(m => [m, z.id])));
    const isAnc = (a, b) => { for (let p = parent.get(b); p; p = parent.get(p)) if (p === a) return true; return false; };
    for (const z of zones) {
      for (const n of nodes) {
        if (z.nodes.includes(n)) assert.ok(inside(n, z), `${n.id} sits outside ${z.id}`);
        else assert.ok(!overlap(n, z), `${n.id} overlaps ${z.id}`);
      }
      for (const y of zones) {
        if (isAnc(z.id, y.id)) assert.ok(inside(y, z), `${y.id} escapes ${z.id}`);
        else if (z.id !== y.id && !isAnc(y.id, z.id)) assert.ok(!overlap(z, y), `${z.id} overlaps ${y.id}`);
      }
    }
  }
});

test('outer zones paint first, and zones paint over edges but under nodes', () => {
  const svg = renderDiagram(AWS).svg.split('</svg>')[0];
  const ids = frames(svg).map(f => f.id);
  assert.ok(ids.indexOf('vpc') < ids.indexOf('az-a') && ids.indexOf('az-a') < ids.indexOf('priv-a'));
  assert.ok(svg.lastIndexOf('class="edge') < svg.indexOf('class="zone'), 'a zone label sits on top of an edge that enters the zone');
  assert.ok(svg.lastIndexOf('class="zone') < svg.indexOf('class="node'));
});

test('reports zones it cannot draw', () => {
  const base = 'a = A\nb = B\nc = C\nd = D\n';
  has(renderDiagram(`${base}zone z = Z { a x }\n| a | b |\n| c | d |`).problems, /zone "z" lists "x", which is not a node or a zone/);
  has(renderDiagram(`${base}zone y = Y { a }\nzone z = Z { a }\n| a | b |\n| c | d |`).problems, /"a" is in both zone "y" and zone "z"/);
  has(renderDiagram(`${base}zone y = Y { z }\nzone z = Z { y }\n| a | b |\n| c | d |`).problems, /contains itself/);
  has(renderDiagram(`${base}zone y = Y { }\n| a | b |\n| c | d |`).problems, /zone "y" holds no node/);
  has(renderDiagram(`${base}zone y = Y [vpc] { a }\n| a | b |\n| c | d |`).problems, /line 5: \[vpc\] is not a zone kind/);
  has(renderDiagram(`${base}zone y = Y { a }\nzone y = Y { b }\n| a | b |\n| c | d |`).problems, /line 6: zone "y" is defined twice/);
  assert.equal(renderDiagram(`${base}zone z = Z { a x }\n| a | b |`).svg, null);
});

test('reports a zone whose block of cells takes in a node it does not list', () => {
  const { svg, problems } = renderDiagram('a = A\nb = B\nc = C\nzone z = Zone { a c }\n| a | b | c |');
  has(problems, /zone "z" spans rows 1-1 and columns 1-3, which takes in "b"/);
  assert.equal(svg, null);
});

test('reports two zones that overlap without nesting', () => {
  has(renderDiagram('a = A\nb = B\nc = C\nd = D\nzone y = Y { a c }\nzone z = Z { b d }\n| a | b |\n| d | c |').problems, /zones "y" and "z" overlap in the grid/);
});

test('reports nesting deeper than three levels', () => {
  const src = 'a = A\nb = B\nzone z1 = One { z2 }\nzone z2 = Two { z3 }\nzone z3 = Three { z4 }\nzone z4 = Four { a }\n| a | b |\na -> b';
  has(renderDiagram(src).problems, /zone "z4" is nested 4 levels deep/);
  assert.deepEqual(renderDiagram('a = A\nb = B\nzone z1 = One { z2 }\nzone z2 = Two { z3 }\nzone z3 = Three { a }\n| a | b |\na -> b').problems, []);
});

test('reports a zone label wider than its frame', () => {
  has(renderDiagram('a = A\nb = B\nzone z = A label far too long to fit across one box { a }\n| a | b |').problems, /the label of zone "z" is wider than the zone/);
});

test('reports an edge that crosses a zone holding neither end', () => {
  const { problems } = renderDiagram('a = A\nb = B\nc = C\nzone z = Zone { b }\n| a | b | c |\na -> c : passes');
  has(problems, /edge a -> c crosses zone "z", which holds neither end/);
});

test('gaps widen for every zone border they carry', () => {
  const plain = renderDiagram('a = A\nb = B\n| a | b |\na -> b').layout.nodes;
  const zoned = renderDiagram('a = A\nb = B\nzone y = Y { a }\nzone z = Z { b }\n| a | b |\na -> b').layout.nodes;
  const gap = ns => ns[1].x - (ns[0].x + ns[0].w);
  assert.ok(gap(zoned) >= gap(plain), 'two borders fit in the column gap');
  assert.ok(zoned[0].y > plain[0].y, 'a zone label band pushes the first row down');
});

test('zones side by side share one label band and one border width', () => {
  const y = src => renderDiagram(src).layout.nodes[0].y;
  const one = 'a = A\nb = B\nc = C\nzone x = X { a }\n| a | b | c |';
  const three = 'a = A\nb = B\nc = C\nzone x = X { a }\nzone y = Y { b }\nzone z = Z { c }\n| a | b | c |';
  const nested = 'a = A\nb = B\nc = C\nzone x = X { w }\nzone w = W { a }\n| a | b | c |';
  assert.equal(y(three), y(one));
  assert.ok(y(nested) > y(one), 'a nested zone adds its own band');
  const xs = src => renderDiagram(src).layout.nodes.map(n => n.x);
  const stacked = 'a = A\nb = B\nc = C\nd = D\nzone x = X { a }\nzone y = Y { c }\n| a | b |\n| c | d |';
  assert.deepEqual(xs(stacked), xs('a = A\nb = B\nc = C\nd = D\nzone x = X { a }\n| a | b |\n| c | d |'), 'two zones in one column need one border of room');
});

// The box a zone's label text covers, from its x, y and anchor, at 7.2px a character.
const textBox = svg => [...svg.matchAll(/<g class="zone[^"]*" data-zone="([^"]+)"><rect[^>]*\/><rect class="tag"[^>]*\/><text x="([\d.]+)" y="([\d.]+)"( text-anchor="end")?>([^<]*)<\/text>/g)]
  .map(([, id, x, y, end, text]) => { const w = text.length * 7.2; return { id, x: end ? +x - w : +x, y: +y - 8, w, h: 16 }; });
const segments = svg => [...svg.matchAll(/<path class="edge[^"]*" d="M([\d.]+),([\d.]+) L([\d.]+),([\d.]+)"/g)].map(m => m.slice(1).map(Number));
const crosses = ([x1, y1, x2, y2], b) => Array.from({ length: 101 }, (_, i) => [x1 + (x2 - x1) * i / 100, y1 + (y2 - y1) * i / 100])
  .some(([x, y]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);

test('a zone label moves right to clear an edge, and no edge label covers it', () => {
  for (const src of [AWS, K8S]) {
    const { svg } = renderDiagram(src);
    const tags = [...svg.matchAll(/<g class="label"><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
    for (const box of textBox(svg)) for (const t of tags) assert.ok(!overlap(t, box), `an edge label covers the label of ${box.id}`);
    for (const z of frames(svg)) for (const t of tags) assert.ok(!overlap(t, { x: z.x, y: z.y + z.h - 4, w: z.w, h: 8 }), `an edge label touches the bottom border of ${z.id}`);
  }
  // The ALB edge to web-b runs through the top-left corner of the right-hand subnet.
  const { svg } = renderDiagram(AWS);
  const priv = textBox(svg).find(b => b.id === 'priv-b');
  assert.ok(segments(svg).every(s => !crosses(s, priv)), 'the subnet label clears the ALB edge');
  assert.match(svg, /data-zone="priv-b"><rect[^>]*\/><rect class="tag"[^>]*\/><text[^>]*text-anchor="end"/);
});

test('a legend explains the zone styles when a boundary or external zone is present', () => {
  const legend = svg => svg.match(/<div class="legend"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
  const aws = legend(renderDiagram(AWS).svg);
  assert.match(aws, /<g class="zone boundary">[\s\S]*Trust boundary/);
  assert.match(aws, /<g class="zone">[\s\S]*Zone/);
  assert.doesNotMatch(aws, /External/);
  assert.match(legend(renderDiagram(K8S).svg), /<g class="zone external">[\s\S]*External/);
  assert.equal(legend(renderDiagram('a = A\nb = B\nzone z = Z { a }\n| a | b |').svg), '');
});

test('the text alternative outlines nodes by zone, then lists the flows', () => {
  const alt = renderDiagram(K8S).svg.match(/<details class="alt"><summary>As text<\/summary>([\s\S]*?)<\/details>/)?.[1];
  assert.ok(alt, 'a details.alt block follows the svg');
  const flat = alt.replace(/\s+/g, ' ');
  assert.match(flat, /<li>Client · mobile, web<\/li><li>Cloud account \(external\)<ul><li>Cloud LB · TCP 443<\/li><li>EKS prod · 10\.1\.0\.0\/16 \(trust boundary\)<ul><li>Namespace shop<ul><li>Ingress shop/);
  assert.match(flat, /<li>Postgres · managed, 10\.20\.5\.4:5432<\/li><\/ul>/);
  assert.match(flat, /<li>Deployment api → Postgres: SQL 5432, TLS<\/li>/);
  const aws = renderDiagram(AWS).svg;
  assert.match(aws, /<li>ALB → Web \(web-a\): HTTP 8080<\/li>/, 'nodes that share a label get their id');
});

const PAGE = () => doc(`
<figure class="diagram"><script type="text/diagram">${AWS}</script><figcaption>Each AZ runs its own web and app tier.</figcaption></figure>
<figure class="diagram"><script type="text/diagram">${K8S}</script><figcaption>The database sits outside the cluster.</figcaption></figure>`);

let browser, fx;
before(async () => { fx = fixture(PAGE()); browser = await launch(); });
after(() => browser.close());

test('a zoned diagram passes verify in both themes at both widths', async () => {
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

test('a boundary is dashed in the crit tone, an external zone is dashed neutral, and a plain zone is solid', async () => {
  const p = await browser.open(fx.url);
  const style = await p.eval(`(() => {
    const crit = getComputedStyle(document.body).getPropertyValue('--sev-crit').trim();
    const probe = document.createElement('i'); probe.style.color = crit; document.body.append(probe);
    const critRgb = getComputedStyle(probe).color;
    const of = sel => { const cs = getComputedStyle(document.querySelector(sel)); return { dash: cs.strokeDasharray, stroke: cs.stroke, fill: cs.fill }; };
    const label = getComputedStyle(document.querySelector('.diagram .zone text'));
    const tag = getComputedStyle(document.querySelector('.diagram .zone rect.tag'));
    return { critRgb, boundary: of('.diagram svg [data-zone="vpc"] rect'), external: of('.diagram svg [data-zone="cloud"] rect'), plain: of('.diagram svg [data-zone="az-a"] rect'),
      swatch: of('.diagram .legend .zone.boundary rect'), anchor: label.textAnchor,
      tag: [tag.fill, tag.stroke], bg: getComputedStyle(document.body).backgroundColor };
  })()`);
  await p.close();
  assert.notEqual(style.boundary.dash, 'none');
  assert.equal(style.boundary.stroke, style.critRgb);
  assert.equal(style.boundary.fill, 'none');
  assert.notEqual(style.external.dash, 'none');
  assert.notEqual(style.external.stroke, style.critRgb);
  assert.equal(style.plain.dash, 'none');
  assert.deepEqual(style.swatch, style.boundary, 'the legend swatch matches the frame');
  assert.deepEqual(style.tag, [style.bg, 'none'], 'a zone label sits on the page colour, so a crossing edge passes under it');
  assert.equal(style.anchor, 'start');
});
