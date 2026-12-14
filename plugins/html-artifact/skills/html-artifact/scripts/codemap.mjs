// Draw code maps from tools' output at build time, so the page never holds a hand-copied call graph.
//
//   <figure class="calls" data-symbol="build" data-file="scripts/build.mjs" data-depth="2">   CodeGraph call graph
//   <figure class="lineage" data-src="target/manifest.json" data-focus="model.shop.orders">    dbt lineage
//   <figure class="atlas" data-src="atlas/atlas.html" data-depth="2" data-changed="git:main..HEAD">   one level of an /atlas map
//
// Each renderer turns its input into nodes and edges and draws them with graph.mjs, so a code map looks
// like a text/graph. A renderer returns { svg, problems }, and the svg is null when nothing can be drawn.
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve as absolute } from 'node:path';
import { esc } from './diagram.mjs';
import { drawGraph } from './graph.mjs';
import { SECRET_FILE, outside } from './lint.mjs';

const MAX_CALLS = 25;
const node = (id, label, sub, kinds = [], detail = '') => ({ id, label, sub, kinds, detail });
// A box shows file:line, and the full path goes to the detail, because a path wraps a box into three lines.
const fnNode = (c, kinds) => node(c.id, c.name, `${c.filePath.split('/').pop()}:${c.startLine}`, kinds, `${c.filePath}:${c.startLine}`);
// A legend of [swatch class, words] pairs. Only the styles a figure uses get a row.
const key = items => (items.length ? `<p class="legend">${items.map(([c, w]) => `<span><i class="sw ${c}"></i>${esc(w)}</span>`).join('')}</p>` : '');

// A `run` for renderCalls that answers from saved `codegraph callees|callers -j` output instead of the CLI.
// The recording is { commit, date, responses: [...] }, and a response matches on its symbol, its mode and
// the file the definition sits in.
export const recorded = rec => args => {
  const [mode, name] = args, file = args[args.indexOf('-f') + 1];
  const hit = rec.responses.find(r => r.symbol === name && r.definitions?.[0]?.[mode]
    && (!args.includes('-f') || r.targets.some(t => t.filePath === file || t.filePath.endsWith(`/${file}`))));
  if (!hit) throw new Error(`no recorded ${mode} of ${name}${args.includes('-f') ? ` in ${file}` : ''}`);
  return hit;
};

// Walk CodeGraph's callees (or callers) breadth first to `depth`, one CLI call per function. Siblings keep
// the order of their call sites, and the walk stops adding boxes at 25.
export function renderCalls({ symbol, file, depth = 2, direction = 'callees' }, title, { run, stamp, changed } = {}) {
  const problems = [];
  if (!/^[\w$.:]+$/.test(symbol ?? '')) return { svg: null, problems: [`data-symbol="${symbol ?? ''}" is not a symbol name`] };
  if (direction !== 'callees' && direction !== 'callers') return { svg: null, problems: [`data-direction="${direction}" is not callees or callers`] };
  depth = Math.min(4, Math.max(1, +depth || 2));
  const ask = (name, path) => {
    try { return run([direction, name, ...(path ? ['-f', path] : []), '-l', '200']); } catch (e) { problems.push(`codegraph ${direction} ${name}: ${e.message}`); return null; }
  };
  const first = ask(symbol, file);
  if (!first) return { svg: null, problems };
  if (first.aggregation === 'union' || first.ambiguous) {
    return { svg: null, problems: [`data-symbol="${symbol}" matches ${first.targets.length} definitions. Add data-file to pick one`] };
  }
  const root = first.definitions[0].definition;
  const nodes = new Map([[root.id, { ...fnNode(root, ['focus']), level: 0 }]]);
  const edges = [], seen = new Set(), dropped = new Set();
  const queue = [[root, 0, first]];
  while (queue.length) {
    const [fn, level, res = ask(fn.name, fn.filePath)] = queue.shift();
    if (!res) continue;
    const def = res.definitions[0];
    const confidence = new Map(def.edges.map(e => [direction === 'callees' ? e.target : e.source, e.metadata?.confidence ?? 1]));
    const items = def[direction].filter(c => c.relationships.includes('calls') && /function|method/.test(c.kind))
      .sort((a, b) => (a.lines?.[0] ?? 0) - (b.lines?.[0] ?? 0));
    for (const c of items) {
      const known = nodes.get(c.id);
      if (!known) {
        if (nodes.size >= MAX_CALLS) { dropped.add(c.id); continue; }
        nodes.set(c.id, { ...fnNode(c), level: level + 1 });
        if (level + 1 < depth) queue.push([c, level + 1]);
      }
      const [from, to] = direction === 'callees' ? [fn.id, c.id] : [c.id, fn.id];
      if (seen.has(`${from} ${to}`)) continue;
      seen.add(`${from} ${to}`);
      // An edge back to a box at the same level or above is a cycle or recursion.
      const back = c.recursive || (known && known.level <= level);
      const faint = (confidence.get(c.id) ?? 1) < 0.9;
      edges.push({ from, to, label: '', name: `${fn.name} -> ${c.name}`, cls: `edge${back ? ' back' : ''}${faint ? ' faint' : ''}` });
    }
  }
  const used = new Set(edges.flatMap(e => e.cls.split(' ')));
  const legend = key([['box focus', `the mapped ${direction === 'callees' ? 'caller' : 'callee'}`], ['line', 'call'],
    ...(used.has('back') ? [['line back', 'recursive or back call']] : []), ...(used.has('faint') ? [['line faint', 'name match only']] : [])]);
  const stale = changed && stamp?.date && new Date(changed) > new Date(stamp.date);
  const facts = [`codegraph ${direction} of ${symbol}, depth ${depth}`,
    ...(stamp?.commit ? [`index at ${stamp.commit.slice(0, 7)}, ${stamp.date.slice(0, 10)}`] : []),
    ...(dropped.size ? [`+${dropped.size} more not shown`] : []),
    ...(stale ? [`stale: ${file ?? root.filePath} changed after the index, on ${changed.slice(0, 10)}`] : [])];
  // A call tree reads left to right, because one level often holds ten siblings and a column fits them.
  const svg = drawGraph({ nodes, edges, direction: 'LR' }, title, { legend })
    + `<p class="provenance${stale ? ' stale' : ''}">${esc(facts.join(' · '))}</p>`;
  return { svg, problems };
}

// dbt lineage from a manifest (v12): sources, seeds, models, snapshots and exposures, upstream on the left.
// Tests are not boxes. Each model counts the tests that depend on it, and run results split the count into
// passes and failures. With a focus, nodes more than `hops` away are dimmed, or dropped past 40 boxes.
const MAX_LINEAGE = 40;
const DRAWN = ['source', 'seed', 'model', 'snapshot', 'exposure'];
export function renderLineage(manifest, { focus, hops = 2 }, title, { results } = {}) {
  hops = Math.max(1, +hops || 2);
  const all = { ...manifest.nodes, ...manifest.sources, ...manifest.exposures };
  const parents = manifest.parent_map ?? Object.fromEntries(Object.values(all).map(n => [n.unique_id, n.depends_on?.nodes ?? []]));
  if (focus && !all[focus]) return { svg: null, problems: [`data-focus="${focus}" is not in the manifest. Use a unique_id such as model.<package>.<name>`] };
  const children = {};
  for (const [c, ps] of Object.entries(parents)) for (const p of ps) (children[p] ??= []).push(c);

  const status = new Map((results?.results ?? []).map(r => [r.unique_id, r.status]));
  const tests = {};
  for (const t of Object.values(manifest.nodes).filter(n => n.resource_type === 'test')) {
    const failed = ['fail', 'error'].includes(status.get(t.unique_id));
    for (const p of parents[t.unique_id] ?? []) { const c = (tests[p] ??= { n: 0, fail: 0 }); c.n++; c.fail += failed; }
  }
  // Hops count along the lineage only, upstream through parents and downstream through children.
  const near = new Set(focus ? [focus] : []);
  for (const next of [parents, children]) {
    let ring = [focus];
    for (let i = 0; focus && i < hops; i++) ring = ring.flatMap(id => next[id] ?? []).filter(id => !near.has(id) && near.add(id));
  }
  let shown = Object.values(all).filter(n => DRAWN.includes(n.resource_type));
  let dropped = 0;
  if (shown.length > MAX_LINEAGE && focus) {
    const kept = shown.filter(n => near.has(n.unique_id));
    [dropped, shown] = [shown.length - kept.length, kept];
  }
  if (shown.length > MAX_LINEAGE) return { svg: null, problems: [`${shown.length} nodes is too many to read. Set data-focus and data-hops to draw one model's neighbourhood`] };

  const nodes = new Map(), member = new Map(), bands = new Map();
  for (const n of shown) {
    const type = n.resource_type, id = n.unique_id, t = tests[id], far = focus && !near.has(id);
    const chip = t ? (results ? `✓${t.n - t.fail}${t.fail ? ` ✗${t.fail}` : ''}` : `${t.n} test${t.n === 1 ? '' : 's'}`) : '';
    const what = type === 'model' ? n.config?.materialized ?? 'model' : type === 'exposure' ? n.type ?? 'exposure' : type;
    const kinds = [type, ...(type === 'source' ? ['store'] : type === 'exposure' ? ['queue'] : []),
      ...(results && t?.fail ? ['problem'] : []), ...(id === focus ? ['focus'] : []), ...(far ? ['far'] : [])];
    const label = type === 'source' ? `${n.source_name}.${n.name}` : type === 'exposure' ? n.label ?? n.name : n.name;
    nodes.set(id, node(id, label, [what, chip].filter(Boolean).join(' · '), kinds, id));
    const band = type === 'exposure' ? null : n.group ?? n.schema;
    if (band) { bands.set(band, { id: `band-${band}`, label: band }); member.set(id, `band-${band}`); }
  }
  const edges = shown.flatMap(n => (parents[n.unique_id] ?? []).filter(p => nodes.has(p)).map(p => ({
    from: p, to: n.unique_id, label: '', name: `${nodes.get(p).label} -> ${nodes.get(n.unique_id).label}`,
    cls: `edge${nodes.get(p).kinds.includes('far') || nodes.get(n.unique_id).kinds.includes('far') ? ' far' : ''}`,
  })));
  const types = new Set(shown.map(n => n.resource_type));
  const kinds = new Set([...nodes.values()].flatMap(n => n.kinds));
  const legend = key([
    ...[['box store source', 'source'], ['box seed', 'seed'], ['box', 'model'], ['box snapshot', 'snapshot'], ['box queue exposure', 'exposure']]
      .filter(([, w]) => types.has(w)),
    ...(kinds.has('problem') ? [['box problem', 'failing tests']] : []),
    ...(focus ? [['box focus', 'focus']] : []),
    ...(kinds.has('far') ? [['box far', `more than ${hops} hop${hops === 1 ? '' : 's'} away`]] : []),
  ]);
  const note = dropped ? `<p class="provenance">+${dropped} more than ${hops} hops away not shown</p>` : '';
  return { svg: drawGraph({ nodes, edges, clusters: [...bands.values()], member, direction: 'LR' }, title, { legend }) + note, problems: [] };
}

// The DATA object an /atlas build writes into atlas.html as `<script>const DATA={...}</script>`.
export function atlasData(html) {
  const start = html.indexOf('const DATA=');
  if (start < 0) throw new Error('the file has no `const DATA=` line, so it is not an atlas.html');
  return JSON.parse(html.slice(start + 'const DATA='.length, html.indexOf('</script>', start)));
}

// An atlas path glob as a RegExp. Copied from atlas build.mjs (MIT, Robi Moller).
const globRe = g => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*')}$`);
// A home directory names its owner, so /Users/<name>/ and /home/<name>/ become ~/ before any text reaches the page.
const scrub = s => String(s ?? '').replace(/(?:\/(?:Users|home)\/|[A-Z]:\\Users\\)[^/\\\s]+/g, '~');

// One level of an atlas map, the way its viewer draws it. Every node above `depth` is open, so an edge between
// two files lands on the closed boxes that hold them, and edges between the same two boxes add up. Edges that
// touch a quiet hub are hidden, and so are edges under 15% of the strongest edge inside the same parent box.
// Changed files mark their boxes hot. A changed box always shows, with all its edges.
const MAX_ATLAS = 25;
const ATLAS_KINDS = { external: 'external', outside: 'external', actor: 'external', datastore: 'store', table: 'store' };
export function renderAtlas(D, { depth = 2, href }, title, { changed, index = {}, model } = {}) {
  depth = Math.max(1, +depth || 2);
  const N = new Map(D.nodes.map(n => [n.id, n]));
  const kids = new Map();
  for (const n of D.nodes) if (n.parent) (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)).push(n.id);
  const chains = new Map();
  const chain = id => chains.get(id) ?? chains.set(id, (N.get(id)?.parent ? chain(N.get(id).parent) : []).concat(id)).get(id);
  const open = id => (N.get(id).depth ?? chain(id).length - 1) < depth && kids.has(id);
  const rep = id => chain(id).find(a => !open(a)) ?? id;

  // A changed file finds its box through its own node, then index.json, then the model's path globs.
  const rules = [];
  (function walk(n) { if (n.paths) rules.push({ id: n.id, res: n.paths.map(globRe) }); (n.children ?? []).forEach(walk); })(model?.root ?? {});
  const hot = new Set(), off = [];
  for (const f of changed ?? []) {
    const owner = N.has(`f:${f}`) ? `f:${f}` : N.has(index[f]) ? index[f] : rules.find(r => r.res.some(re => re.test(f)))?.id;
    if (owner && N.has(owner)) hot.add(rep(owner)); else off.push(f);
  }
  const quiet = id => !hot.has(id) && chain(id).some(a => N.get(a).quiet);

  const agg = new Map();
  for (const e of D.edges) {
    if (!N.has(e.s) || !N.has(e.t)) continue;
    const a = rep(e.s), b = rep(e.t);
    if (a === b || quiet(a) || quiet(b)) continue;
    const v = agg.get(`${a} ${b}`) ?? agg.set(`${a} ${b}`, { s: a, t: b, w: 0, l: new Map() }).get(`${a} ${b}`);
    v.w += e.w;
    for (const x of e.l ?? []) v.l.set(x, (v.l.get(x) ?? 0) + e.w);
  }
  const lca = (a, b) => { const A = chain(a), B = chain(b); let i = 0; while (A[i] === B[i]) i++; return A[i - 1]; };
  const all = [...agg.values()].map(v => ({ ...v, box: lca(v.s, v.t) }));
  const maxW = new Map();
  for (const e of all) maxW.set(e.box, Math.max(maxW.get(e.box) ?? 0, e.w));
  let edges = all.filter(e => e.box === D.root || hot.has(e.s) || hot.has(e.t) || e.w >= maxW.get(e.box) * 0.15);

  // Boxes beyond 25 go, hot ones last and lightest first.
  const boxes = D.nodes.filter(n => !open(n.id) && chain(n.id).slice(0, -1).every(open) && !quiet(n.id)).map(n => n.id);
  const weight = new Map(boxes.map(id => [id, 0]));
  for (const e of edges) for (const id of [e.s, e.t]) weight.set(id, weight.get(id) + e.w);
  const kept = new Set([...boxes].sort((a, b) => hot.has(b) - hot.has(a) || weight.get(b) - weight.get(a)).slice(0, MAX_ATLAS));
  edges = edges.filter(e => kept.has(e.s) && kept.has(e.t));

  const nodes = new Map(), member = new Map(), clusters = new Map();
  for (const id of boxes.filter(id => kept.has(id))) {
    const n = N.get(id), files = n.files ?? D.nodes.filter(f => f.kind === 'file' && chain(f.id).includes(id)).length;
    const kinds = [...(ATLAS_KINDS[n.kind] ? [ATLAS_KINDS[n.kind]] : []), ...(hot.has(id) ? ['hot'] : [])];
    nodes.set(id, node(id, scrub(n.name), files ? `${files} file${files === 1 ? '' : 's'}` : '', kinds, scrub(n.summary)));
    const parent = n.parent && n.parent !== D.root ? n.parent : null;
    if (parent) { clusters.set(parent, { id: parent, label: scrub(N.get(parent).name) }); member.set(id, parent); }
  }
  const drawn = edges.map(e => {
    const top = [...e.l].sort((x, y) => y[1] - x[1])[0]?.[0];
    return { from: e.s, to: e.t, label: `${top ? `${top} · ` : ''}${Math.round(e.w)}`, name: `${nodes.get(e.s).label} -> ${nodes.get(e.t).label}`, cls: 'edge' };
  });
  const kinds = new Set([...nodes.values()].flatMap(n => n.kinds));
  const legend = key([['line', 'imports or calls, with a count'], ...(kinds.has('hot') ? [['box hot', 'changed']] : []),
    ...(kinds.has('store') ? [['box store', 'data store']] : []), ...(kinds.has('external') ? [['box external', 'third party']] : [])]);
  const facts = [...(changed ? [`${hot.size} group${hot.size === 1 ? '' : 's'} changed`] : []), ...(off.length ? [`off the map: ${off.join(', ')}`] : []),
    ...(boxes.length > kept.size ? [`+${boxes.length - kept.size} more boxes not shown`] : [])];
  const link = href ? `${facts.length ? ' · ' : ''}<a href="${esc(href)}">Open the full map</a>` : '';
  const note = facts.length || link ? `<p class="provenance">${esc(facts.join(' · '))}${link}</p>` : '';
  return { svg: drawGraph({ nodes, edges: drawn, clusters: [...clusters.values()], member, direction: 'TB' }, title, { legend }) + note, problems: [] };
}

// A file a figure names, read under `root` with the same refusals as <pre data-src>, because the page that
// holds the drawing gets shared.
function readUnder(root, src) {
  const file = absolute(root, src);
  if (outside(root, file)) throw new Error(`${src} is outside --root, so the build will not read it`);
  if (SECRET_FILE.test(src)) throw new Error(`${src} looks like a secrets file, so the build will not read it`);
  if (!existsSync(file)) throw new Error(`no such file under ${root}: ${src}. Pass --root <repo>`);
  if (outside(realpathSync(root), realpathSync(file))) throw new Error(`${src} is outside --root, so the build will not read it`);
  return readFileSync(file, 'utf8');
}
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// The codegraph CLI as a `run`, on PATH or at CODEGRAPH_BIN. The figure keeps its fallback when the CLI or
// the index is missing, because indexing a repo is its owner's decision.
function cli(dir) {
  let up = dir;
  while (!existsSync(join(up, '.codegraph')) && dirname(up) !== up) up = dirname(up);
  if (!existsSync(join(up, '.codegraph'))) throw new Error(`${dir} has no .codegraph index. Pass data-json with recorded output, or index the repo with codegraph`);
  const bin = process.env.CODEGRAPH_BIN || 'codegraph';
  return args => {
    try {
      return JSON.parse(execFileSync(bin, [...args, '-p', dir, '-j'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }));
    } catch (e) {
      throw new Error(e.code === 'ENOENT' ? `${bin} is not installed. Put codegraph on PATH, set CODEGRAPH_BIN, or pass data-json` : e.message.split('\n')[0]);
    }
  };
}

const attr = (open, name) => open.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]?.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const DRAW = {
  calls(open, title, root) {
    const dir = absolute(root, attr(open, 'data-project') ?? '.');
    const file = attr(open, 'data-file'), json = attr(open, 'data-json');
    const rec = json && JSON.parse(readUnder(root, json));
    // A recording carries the commit it was made at. A live run reads the index as of HEAD.
    let stamp = rec ? { commit: rec.commit, date: rec.date } : null, changed = null;
    try {
      if (!rec) { const [commit, date] = git(dir, 'log', '-1', '--format=%H %cI').split(' '); stamp = { commit, date }; }
      changed = file ? git(dir, 'log', '-1', '--format=%cI', '--', file) || null : null;
    } catch { /* Outside a git repo nothing can be stamped or stale. */ }
    return renderCalls({ symbol: attr(open, 'data-symbol'), file, depth: attr(open, 'data-depth'), direction: attr(open, 'data-direction') ?? 'callees' }, title,
      { run: rec ? recorded(rec) : cli(dir), stamp, changed });
  },
  lineage(open, title, root) {
    const results = attr(open, 'data-results');
    return renderLineage(JSON.parse(readUnder(root, attr(open, 'data-src') ?? 'target/manifest.json')), { focus: attr(open, 'data-focus'), hops: attr(open, 'data-hops') }, title,
      { results: results && JSON.parse(readUnder(root, results)) });
  },
  atlas(open, title, root) {
    const src = attr(open, 'data-src') ?? 'atlas/atlas.html', near = name => join(dirname(src), name);
    const D = atlasData(readUnder(root, src));
    const spec = attr(open, 'data-changed');
    let changed;
    if (spec?.startsWith('git:')) {
      const range = spec.slice(4);
      if (!/^[\w./~^@{}-]+$/.test(range) || range.startsWith('-')) throw new Error(`data-changed="${spec}" needs a git range such as git:main..HEAD`);
      changed = git(root, 'diff', '--name-only', range).split('\n').filter(Boolean);
    } else if (spec !== undefined) changed = spec.split(/[\s,]+/).filter(Boolean);
    const optional = name => (existsSync(absolute(root, near(name))) ? JSON.parse(readUnder(root, near(name))) : undefined);
    return renderAtlas(D, { depth: attr(open, 'data-depth'), href: attr(open, 'data-href') ?? src }, title, { changed, index: optional('index.json'), model: optional('model.json') });
  },
};

// Every figure.calls, figure.lineage and figure.atlas becomes a drawn figure.diagram, keeping its caption.
// A figure that can't be drawn keeps its fallback content, and the build prints why.
export function drawCodeMaps(html, root, problems) {
  return html.replace(/(<figure\b[^>]*class="([^"]*)"[^>]*>)([\s\S]*?)<\/figure>/g, (whole, open, cls, body) => {
    const kind = cls.match(/(?<![\w-])(calls|lineage|atlas)(?![\w-])/)?.[1];
    if (!kind) return whole;
    const caption = body.match(/<figcaption\b[^>]*>[\s\S]*?<\/figcaption>/)?.[0] ?? '';
    const title = caption.replace(/<[^>]+>/g, '').trim() || 'Code map';
    let drawn;
    try { drawn = DRAW[kind](open, title, root); } catch (e) { drawn = { svg: null, problems: [e.message] }; }
    problems.push(...drawn.problems.map(p => `${kind}: ${p}`));
    if (!drawn.svg) return whole;
    const tag = /(?<![\w-])diagram(?![\w-])/.test(cls) ? open : open.replace(/class="([^"]*)"/, 'class="$1 diagram"');
    return `${tag}${drawn.svg}${caption}</figure>`;
  });
}
