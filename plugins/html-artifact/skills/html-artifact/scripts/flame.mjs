// Draw a flame graph from a profile, so nobody computes frame rectangles by hand.
//
//   renderFlame('main;parse;lex 50\nmain;eval 30', { caption, orient: 'up', focus: 'parse' })
//
// The text is folded stacks (one `root;child;leaf count` a line) or speedscope JSON. The result is
// { html, problems }, where html holds the SVG, a legend and a text table of the top frames.

import { esc } from './render.mjs';

const W = 920, ROW = 18, CHAR = 7.2, MAX_ROWS = 40, COLOURS = 6;
const r2 = n => Math.round(n * 100) / 100;
const num = v => v.toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = (v, total) => `${num(Math.round(v / total * 1000) / 10)}%`;

const node = (name, file) => ({ name, file, v: 0, self: 0, kids: new Map() });

// Add one stack, root first, with its weight.
const add = (root, stack, w) => {
  let n = root;
  n.v += w;
  for (const f of stack) {
    const name = typeof f === 'string' ? f : f.name;
    n = n.kids.get(name) ?? n.kids.set(name, node(name, f.file)).get(name);
    n.v += w;
  }
  n.self += w;
};

// Folded stacks are `root;child;leaf 12`, one stack a line.
function folded(text, root, problems) {
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = line.match(/^(.*\S)\s+(\d+(?:\.\d+)?)$/);
    if (!m) return problems.push(`line ${i + 1}: "${line.slice(0, 40)}" should be frames joined by ; then a count`);
    add(root, m[1].split(';'), +m[2]);
  });
  return 'samples';
}

// A speedscope file holds shared frames and one or more sampled or evented profiles, which all merge
// into one tree. pprof needs a protobuf decoder, so the build doesn't read it.
function speedscope(json, root, problems) {
  const frames = json?.shared?.frames;
  if (!Array.isArray(frames) || !Array.isArray(json.profiles)) {
    problems.push('the JSON is not a speedscope file, which needs shared.frames and profiles. Export the profile as speedscope JSON or folded stacks');
    return 'samples';
  }
  for (const p of json.profiles) {
    if (p.type === 'sampled') {
      // The format doesn't say which end of a sample is the root. The root end repeats across
      // samples, so the end with fewer distinct frames is the root.
      const ends = i => new Set(p.samples.filter(s => s.length).map(s => s.at(i))).size;
      const leafFirst = ends(-1) < ends(0);
      p.samples.forEach((s, i) => add(root, (leafFirst ? [...s].reverse() : s).map(f => frames[f]), p.weights?.[i] ?? 1));
    } else if (p.type === 'evented') {
      const stack = [];
      let last = p.startValue ?? p.events[0]?.at ?? 0;
      for (const e of p.events) {
        if (stack.length && e.at > last) add(root, stack.map(f => frames[f]), e.at - last);
        last = e.at;
        if (e.type === 'O') stack.push(e.frame);
        else stack.splice(stack.lastIndexOf(e.frame), 1);
      }
    } else problems.push(`profile type "${p.type}" is unknown. Use sampled or evented`);
  }
  return json.profiles[0]?.unit && json.profiles[0].unit !== 'none' ? json.profiles[0].unit : 'samples';
}

// Read folded stacks, or speedscope JSON when the text starts with {.
export function parseProfile(text) {
  const problems = [];
  const root = node('all');
  let unit = 'samples';
  if (text.trimStart().startsWith('{')) {
    let json;
    try { json = JSON.parse(text); } catch (e) { problems.push(`the profile is not valid JSON: ${e.message}`); }
    try { if (json) unit = speedscope(json, root, problems); } catch (e) { problems.push(`the speedscope file could not be read: ${e.message}`); }
  } else unit = folded(text, root, problems);
  return { root, unit, problems };
}

// Frames from one module share a colour. The module is the frame's file, or its name up to the last
// separator, and a string hash picks one of the theme's categorical colours.
const module = n => n.file || n.name.match(/^(.*?)(?:\.|::|:|\/)[^.:/]*$/)?.[1] || n.name;
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
const colour = s => hash(s) % COLOURS;
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// Place each frame at its parent's x plus the width of its earlier siblings. Children too thin to
// see merge into one "other" block at the end of their parent, so a row's widths still add up.
function layout(root) {
  const out = [];
  const walk = (n, depth, x) => {
    out.push({ n, depth, x, w: n.v / root.v * W });
    if (depth + 1 >= MAX_ROWS) return;
    let other = 0;
    for (const k of [...n.kids.values()].sort(byName)) {
      if (k.v / root.v * W < 0.1) { other += k.v; continue; }
      walk(k, depth + 1, x);
      x += k.v / root.v * W;
    }
    if (other) out.push({ n: { name: 'other', v: other, other: true }, depth: depth + 1, x, w: other / root.v * W });
  };
  walk(root, 0, 0);
  return out;
}

const depthOf = n => 1 + Math.max(0, ...[...n.kids.values()].map(depthOf));

// Each frame's self and total value across the tree. A recursive frame counts once toward its total.
function tally(root) {
  const t = new Map();
  const walk = (n, path) => {
    const e = t.get(n.name) ?? t.set(n.name, { name: n.name, self: 0, total: 0 }).get(n.name);
    e.self += n.self;
    if (!path.has(n.name)) e.total += n.v;
    const next = new Set(path).add(n.name);
    for (const k of n.kids.values()) walk(k, next);
  };
  for (const k of root.kids.values()) walk(k, new Set());
  return [...t.values()];
}

export function renderFlame(text, { caption = 'Flame graph', orient, focus } = {}) {
  const { root, unit, problems } = parseProfile(text);
  if (!root.v) {
    problems.push('the profile holds no samples');
    return { html: null, problems };
  }
  const deep = depthOf(root) - 1;
  if (deep >= MAX_ROWS) problems.push(`the profile is ${deep} frames deep, so only the top ${MAX_ROWS} rows are drawn. Trim the stacks to the part that matters`);
  const placed = layout(root);
  const rows = Math.max(...placed.map(p => p.depth)) + 1;
  const H = rows * ROW;
  // The hatch pattern's id comes from the profile, so two different flame graphs on one page never share an id.
  const hatch = `ha-hatch-${hash(text).toString(36)}`;
  const rects = placed.map(({ n, depth, x, w }) => {
    const y = (orient === 'up' ? rows - 1 - depth : depth) * ROW;
    const cls = ['f', n.other ? 'other' : `c${colour(module(n))}`, focus && !n.other && n.name.includes(focus) ? 'focus' : ''].filter(Boolean).join(' ');
    const fit = Math.floor((w - 6) / CHAR);
    const label = fit < 3 ? '' : n.name.length <= fit ? n.name : `${n.name.slice(0, fit - 2)}..`;
    return `<g class="${cls}"><title>${esc(n.name)} · ${num(n.v)} ${esc(unit)} · ${pct(n.v, root.v)}</title>`
      + `<rect x="${r2(x)}" y="${y}" width="${r2(w)}" height="${ROW - 1}"${n.other ? ` fill="url(#${hatch})"` : ''}/>`
      + `${label ? `<text x="${r2(x + 3)}" y="${y + ROW / 2}">${esc(label)}</text>` : ''}</g>`;
  });

  const frames = tally(root);
  const table = key => `<table><thead><tr><th>Frame</th><th>Self</th><th>Self %</th><th>Total</th><th>Total %</th></tr></thead><tbody>`
    + [...frames].sort((a, b) => b[key] - a[key]).slice(0, 10)
      .map(f => `<tr><td>${esc(f.name)}</td><td>${num(f.self)}</td><td>${pct(f.self, root.v)}</td><td>${num(f.total)}</td><td>${pct(f.total, root.v)}</td></tr>`).join('')
    + '</tbody></table>';
  const keys = [`<span>Width is a frame's share of ${num(root.v)} ${esc(unit)}. Hover a frame for its value.</span>`];
  if (placed.some(p => p.n.other)) keys.push('<span><i class="swatch other"></i>other: frames too thin to draw, merged</span>');
  if (focus) keys.push(`<span><i class="swatch focus"></i>frames matching "${esc(focus)}"</span>`);
  const html = `<div class="scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(caption)}">`
    + (placed.some(p => p.n.other) ? `<defs><pattern id="${hatch}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6"/></pattern></defs>` : '') + '\n'
    + `${rects.join('\n')}\n</svg></div>\n<p class="legend">${keys.join('')}</p>\n`
    + `<details class="alt"><summary>As text</summary><p>Top frames by self ${esc(unit)}</p>${table('self')}<p>Top frames by total ${esc(unit)}</p>${table('total')}</details>`;
  return { html, problems };
}
