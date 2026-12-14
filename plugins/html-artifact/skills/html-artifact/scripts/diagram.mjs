// Draw a diagram from text, so nobody computes SVG coordinates by hand.
//
//   limiter = Rate limiter / token bucket [hot]   # Holds one bucket per API key.
//   redis   = Redis [store]
//   | limiter | redis |
//   limiter --> redis : INCR
//
// A node is `id = Label / sublabel [kinds] # detail`. A `| a | b | . |` row places nodes on a grid, and
// `.` leaves a cell empty. An edge is `a -> b : label`, where `->` is a call, `-->` is asynchronous and
// `..>` is a fallback. `[hot]` or `[problem]` after an edge colours it. A zone is
// `zone id = Label / sublabel [boundary|external] { ids }`, a frame around the nodes and zones it lists.
//
// renderDiagram returns the markup figure.diagram already styles, plus one line per problem. The svg
// is null when the text can't be laid out at all. A legend and an outline of every node and edge follow
// the picture, so a screen reader gets the same facts. graph.mjs draws text/graph with the helpers below.
// ponytail: every edge is one straight line between two boxes. Add orthogonal routing if readers
// need edges that go around a box, because today the fix is to move the nodes in the grid.

const NODE_W = 168, ROW_GAP = 64, PAD = 24, CHARS = 18;
// A zone frame pads its children by ZP, and its top band of ZL holds the label.
const ZP = 12, ZL = 22;
const ZKINDS = new Set(['boundary', 'external']);
const KINDS = new Set(['hot', 'problem', 'external', 'store', 'queue']);
const ARROWS = { '->': '', '-->': ' async', '..>': ' fallback' };
export const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const r1 = n => Math.round(n * 10) / 10;

// The number of lines a label takes at CHARS characters a line. The estimate runs a little high,
// so the box is never too short for its text.
const lines = s => {
  let count = 1, used = 0;
  for (const word of s.split(/\s+/)) {
    if (used && used + 1 + word.length > CHARS) { count++; used = 0; }
    count += Math.ceil(word.length / CHARS) - 1;
    used = (used ? used + 1 : 0) + (word.length % CHARS || CHARS);
  }
  return count;
};

export function parse(src, problems) {
  const nodes = new Map(), edges = [], grid = [], zones = new Map();
  src.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const at = `line ${i + 1}`;
    let m;
    if (!line || line.startsWith('#')) return;
    if ((m = line.match(/^zone\s+([\w-]+)\s*=\s*(.+?)\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}$/))) {
      const [label, sub = ''] = m[2].split(/\s+\/\s+/).map(s => s.trim());
      const kinds = (m[3] || '').split(/\s+/).filter(Boolean);
      for (const k of kinds) if (!ZKINDS.has(k)) problems.push(`${at}: [${k}] is not a zone kind. Use ${[...ZKINDS].join(', ')}`);
      if (zones.has(m[1])) problems.push(`${at}: zone "${m[1]}" is defined twice`);
      zones.set(m[1], { id: m[1], label, sub, kinds, members: m[4].trim().split(/\s+/).filter(Boolean) });
    } else if (line.startsWith('|')) {
      grid.push(line.replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
    } else if ((m = line.match(/^([\w-]+)\s+(-->|\.\.>|->)\s+([\w-]+)(?:\s*:\s*(.*?))?(?:\s*\[(hot|problem)\])?$/))) {
      edges.push({ from: m[1], to: m[3], cls: `edge${ARROWS[m[2]]}${m[5] ? ` ${m[5]}` : ''}`, label: (m[4] || '').trim(), name: `${m[1]} -> ${m[3]}` });
    } else if ((m = line.match(/^([\w-]+)\s*=\s*(.+)$/))) {
      let [rest, detail = ''] = m[2].split(/\s+#\s+(.*)/);
      const k = rest.match(/\s*\[([^\]]*)\]\s*$/);
      const kinds = k ? k[1].split(/\s+/).filter(Boolean) : [];
      if (k) rest = rest.slice(0, k.index);
      const bad = kinds.find(x => !KINDS.has(x));
      if (bad) problems.push(`${at}: [${bad}] is not a node kind. Use ${[...KINDS].join(', ')}`);
      if (nodes.has(m[1])) problems.push(`${at}: node "${m[1]}" is defined twice`);
      const [label, sub = ''] = rest.split(/\s+\/\s+/).map(s => s.trim());
      nodes.set(m[1], { id: m[1], label, sub, kinds, detail: detail.trim() });
    } else {
      problems.push(`${at}: "${line}" is not a node, an edge or a grid row`);
    }
  });
  return { nodes, edges, grid, zones };
}

// The point where the line from a box's centre toward (tx, ty) leaves the box.
const leave = (b, tx, ty) => {
  const dx = tx - b.cx, dy = ty - b.cy;
  const t = Math.min(dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity);
  return [b.cx + dx * t, b.cy + dy * t];
};

// The part [t0, t1] of the segment p→q that lies inside box b, or null when the segment misses it.
const clip = (p, q, b) => {
  let t0 = 0, t1 = 1;
  for (const [s, d, lo, hi] of [[p[0], q[0] - p[0], b.x, b.x + b.w], [p[1], q[1] - p[1], b.y, b.y + b.h]]) {
    if (d === 0) { if (s <= lo || s >= hi) return null; continue; }
    const a = (lo - s) / d, c = (hi - s) / d;
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 < t1 ? [t0, t1] : null;
};
const through = (p, q, b) => !!clip(p, q, b);

// A box's height fits its label and sublabel at CHARS characters a line.
export const nodeHeight = n => 16 + lines(n.label) * 17 + (n.sub ? 2 + lines(n.sub) * 16 : 0) + (n.kinds.includes('store') ? 12 : 0);

export function sizeProblems(nodes, edges, edgeMax) {
  const problems = [];
  for (const n of nodes.values()) if (n.label.length > 32) problems.push(`the label of "${n.id}" is ${n.label.length} characters. Shorten it to 32, and move the rest to the sublabel or the detail`);
  for (const e of edges) if (e.label.length > edgeMax) problems.push(`the label on ${e.name} is ${e.label.length} characters. An arrow carries a few words, so shorten it to ${edgeMax}`);
  return problems;
}

// An edge, and the label on its line. Both carry the ids of their two ends, so highlighting can find them.
const ends = e => `data-from="${esc(e.from)}" data-to="${esc(e.to)}"`;
export const edgePathTag = (e, d) => `<path class="${e.cls}" d="${d}" ${ends(e)}/>`;
export const labelWidth = text => Math.ceil(text.length * 7.2 + 12);
export const labelTag = (e, x, y) => `<g ${ends(e)}><g class="label"><rect x="${r1(x - labelWidth(e.label) / 2)}" y="${r1(y - 9)}" width="${labelWidth(e.label)}" height="18" rx="3"/><text x="${r1(x)}" y="${r1(y)}">${esc(e.label)}</text></g></g>`;

// A node's box: a cylinder for a store, a pill for a queue, and a rounded rectangle for the rest.
export function nodeTag(n, rx = 6) {
  const store = n.kinds.includes('store');
  const shape = store
    ? `<path d="M${n.x},${n.y + 7} a${n.w / 2},7 0 0 1 ${n.w},0 v${n.h - 14} a${n.w / 2},7 0 0 1 ${-n.w},0 z M${n.x},${n.y + 7} a${n.w / 2},7 0 0 0 ${n.w},0"/>`
    : `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${n.kinds.includes('queue') ? n.h / 2 : rx}"/>`;
  const cls = ['node', ...n.kinds.filter(k => k !== 'queue')].join(' ');
  const [fy, fh] = store ? [n.y + 12, n.h - 12] : [n.y, n.h];
  return `<g class="${cls}" data-id="${esc(n.id)}"${n.detail ? ` data-detail="${esc(n.detail)}"` : ''}>${shape}`
    + `<foreignObject x="${n.x}" y="${fy}" width="${n.w}" height="${fh}"><div class="fo" xmlns="http://www.w3.org/1999/xhtml">${esc(n.label)}${n.sub ? `<small>${esc(n.sub)}</small>` : ''}</div></foreignObject></g>`;
}

// The words an edge's class stands for, such as "async" for a dashed line.
const styles = e => e.cls.split(' ').slice(1);

// The text alternative: each node, with every edge that leaves it written out as a sentence-sized line.
export function outline(nodes, edges) {
  const items = [...nodes.values()].map(n => {
    const out = edges.filter(e => e.from === n.id).map(e => {
      const note = [e.label, ...styles(e)].filter(Boolean).join(', ');
      return `<li>${esc(n.label)} → ${esc(nodes.get(e.to).label)}${note ? ` (${esc(note)})` : ''}</li>`;
    });
    return `<li>${esc(n.label)}${n.sub ? ` (${esc(n.sub)})` : ''}${n.detail ? `. ${esc(n.detail)}` : ''}${out.length ? `<ul>${out.join('')}</ul>` : ''}</li>`;
  });
  return `<details class="alt"><summary>As text</summary><ul>${items.join('')}</ul></details>`;
}

// A legend for every line style, colour and shape that carries meaning. A diagram of plain boxes and
// solid arrows needs none, so it gets an empty string. `extra` adds [swatch class, words] pairs.
const LINES = [['async', 'async'], ['fallback', 'fallback'], ['hot', 'hot path'], ['problem', 'problem path']];
const KIND_WORDS = [['hot', 'changed'], ['problem', 'broken'], ['external', 'third party'], ['store', 'data store'], ['queue', 'queue']];
export function legend(nodes, edges, extra = []) {
  const used = new Set(edges.flatMap(styles)), kinds = new Set([...nodes.values()].flatMap(n => n.kinds));
  const items = [
    ...(used.has('async') || used.has('fallback') ? [['line', 'call']] : []),
    ...LINES.filter(([c]) => used.has(c)).map(([c, w]) => [`line ${c}`, w]),
    ...KIND_WORDS.filter(([k]) => kinds.has(k)).map(([k, w]) => [`box ${k}`, w]),
    ...extra,
  ];
  return items.length ? `<p class="legend">${items.map(([c, w]) => `<span><i class="sw ${c}"></i>${w}</span>`).join('')}</p>` : '';
}

export function renderDiagram(src, title = 'Diagram') {
  const problems = [];
  const { nodes, edges, grid, zones } = parse(src, problems);
  if (!nodes.size) problems.push('the diagram has no nodes');

  const gridless = !grid.length;
  if (gridless) grid.push([...nodes.keys()]);
  grid.forEach((row, r) => row.forEach((id, c) => {
    if (!id || id === '.') return;
    const n = nodes.get(id);
    if (!n) problems.push(`grid names "${id}", which is not a node`);
    else if (n.row !== undefined) problems.push(`node "${id}" is placed twice in the grid rows`);
    else Object.assign(n, { row: r, col: c });
  }));
  for (const n of nodes.values()) if (n.row === undefined) problems.push(`node "${n.id}" is missing from the grid rows`);
  for (const e of edges) for (const id of [e.from, e.to]) if (!nodes.has(id)) problems.push(`edge ${e.name} names "${id}", which is not a node`);
  if (problems.length) return { svg: null, problems };
  const zs = placeZones(nodes, zones, problems);
  if (problems.length) return { svg: null, problems };

  const cols = Math.max(...grid.map(row => row.length));
  if (gridless && nodes.size > 4) problems.push(`${nodes.size} nodes need grid rows. Place them with | a | b | rows, four columns at most`);
  else if (cols > 4) problems.push(`the grid has ${cols} columns. Use four at most and add rows, because a phone scrolls a wide diagram sideways`);
  if (nodes.size > 12) problems.push(`${nodes.size} nodes is too many to read. Keep a diagram to 12, and split the rest into a second one`);
  problems.push(...sizeProblems(nodes, edges, 28));
  for (const z of zs) if (z.depth >= 3) problems.push(`zone "${z.id}" is nested ${z.depth + 1} levels deep. Nest three at most, and draw the inner zones as a second diagram`);

  // Rows are as tall as their tallest label. Two neighbouring columns sit far enough apart for the
  // longest label between them, with 22px of arrow showing on each side of it.
  const rowH = grid.map(() => 48);
  for (const n of nodes.values()) {
    const h = nodeHeight(n);
    rowH[n.row] = Math.max(rowH[n.row], h + (h % 2));
  }
  const gaps = Array.from({ length: cols - 1 }, () => 72);
  for (const e of edges) {
    const [i, j] = [nodes.get(e.from).col, nodes.get(e.to).col].sort((x, y) => x - y);
    if (j - i === 1) gaps[i] = Math.max(gaps[i], Math.ceil(e.label.length * 7.2 + 56));
  }
  // A gap holds one border per frame nested on each side of it. Every border needs ZP of room, and
  // every top border needs ZP + ZL for its label. Frames side by side share one border width.
  const stack = (z, side) => 1 + Math.max(0, ...z.members.map(id => zones.get(id)).filter(k => k && k[side] === z[side]).map(k => stack(k, side)));
  const borders = (side, at) => Math.max(0, ...zs.filter(z => z[side] === at).map(z => stack(z, side)));
  gaps.forEach((g, c) => { gaps[c] = Math.max(g, 40 + ZP * (borders('c1', c) + borders('c0', c + 1))); });
  const rowGaps = rowH.slice(1).map((_, r) => Math.max(ROW_GAP, 32 + ZP * borders('r1', r) + (ZP + ZL) * borders('r0', r + 1)));
  const left = PAD + ZP * borders('c0', 0);
  const colX = c => left + c * NODE_W + gaps.slice(0, c).reduce((a, b) => a + b, 0);
  const top = PAD + (ZP + ZL) * borders('r0', 0) + (edges.some(e => e.from === e.to && nodes.get(e.from).row === 0) ? 32 : 0);
  const rowY = rowH.map((_, r) => top + rowH.slice(0, r).reduce((a, b) => a + b, 0) + rowGaps.slice(0, r).reduce((a, b) => a + b, 0));
  for (const n of nodes.values()) {
    Object.assign(n, { x: colX(n.col), y: rowY[n.row], w: NODE_W, h: rowH[n.row] });
    Object.assign(n, { cx: n.x + n.w / 2, cy: n.y + n.h / 2 });
  }
  const W = colX(cols - 1) + NODE_W + PAD + ZP * borders('c1', cols - 1);
  const H = rowY.at(-1) + rowH.at(-1) + PAD + ZP * borders('r1', rowH.length - 1);
  // A zone's frame is the bounding box of its children plus padding, so the deepest zones are sized first.
  for (const z of [...zs].sort((a, b) => b.depth - a.depth)) {
    const kids = z.members.map(id => nodes.get(id) || zones.get(id));
    const x0 = Math.min(...kids.map(k => k.x)) - ZP, y0 = Math.min(...kids.map(k => k.y)) - ZP - ZL;
    const x1 = Math.max(...kids.map(k => k.x + k.w)) + ZP, y1 = Math.max(...kids.map(k => k.y + k.h)) + ZP;
    Object.assign(z, { x: x0, y: y0, w: x1 - x0, h: y1 - y0, text: z.sub ? `${z.label} · ${z.sub}` : z.label });
    if (z.text.length * 7.2 + 2 * ZP > z.w) problems.push(`the label of zone "${z.id}" is wider than the zone. Shorten it`);
  }

  const paths = [], labels = [], segs = [];
  const label = (e, x, y) => { if (e.label) labels.push(labelTag(e, x, y)); };
  for (const e of edges) {
    const a = nodes.get(e.from), b = nodes.get(e.to);
    if (a === b) {
      // A loop back to the same node arcs over the top of its box.
      paths.push(edgePathTag(e, `M${a.cx - 14},${a.y} C${a.cx - 14},${a.y - 36} ${a.cx + 14},${a.y - 36} ${a.cx + 14},${a.y}`));
      label(e, a.cx, a.y - 30);
      continue;
    }
    let p = leave(a, b.cx, b.cy), q = leave(b, a.cx, a.cy);
    // Two edges between the same pair would share one line, so each moves to its own side.
    // Its label moves further out the same way, so the two labels sit outside the pair.
    const paired = edges.some(o => o.from === e.to && o.to === e.from);
    let out = [0, 0];
    if (paired) {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const nx = -(q[1] - p[1]) / len, ny = (q[0] - p[0]) / len;
      p = [p[0] + nx * 8, p[1] + ny * 8];
      q = [q[0] + nx * 8, q[1] + ny * 8];
      const reach = (Math.abs(nx) * (e.label.length * 7.2 + 12) + Math.abs(ny) * 18) / 2 + 4;
      out = [nx * reach, ny * reach];
    }
    const blocker = [...nodes.values()].find(n => n !== a && n !== b && through(p, q, n));
    if (blocker) problems.push(`edge ${e.name} runs through "${blocker.id}". Move the nodes in the grid rows so the two ends have a clear line`);
    const crossed = zs.find(z => !z.nodes.includes(a) && !z.nodes.includes(b) && through(p, q, z));
    if (crossed) problems.push(`edge ${e.name} crosses zone "${crossed.id}", which holds neither end. Move the nodes so the line goes around it`);
    paths.push(edgePathTag(e, `M${r1(p[0])},${r1(p[1])} L${r1(q[0])},${r1(q[1])}`));
    segs.push([p, q]);
    // The label sits in the middle of the longest stretch of the edge that keeps clear of every zone's
    // label band and bottom border.
    const cuts = zs.flatMap(z => [{ x: z.x, y: z.y, w: z.w, h: ZP + ZL }, { x: z.x, y: z.y + z.h - 14, w: z.w, h: 28 }])
      .map(box => clip(p, q, box)).filter(Boolean).sort((u, v) => u[0] - v[0]);
    let best = [0, 0], at = 0;
    for (const [c0, c1] of [...cuts, [1, 1]]) { if (c0 - at > best[1] - best[0]) best = [at, c0]; at = Math.max(at, c1); }
    const t = (best[0] + best[1]) / 2;
    label(e, p[0] + (q[0] - p[0]) * t + out[0], p[1] + (q[1] - p[1]) * t + out[1]);
  }

  const boxes = [...nodes.values()].map(n => nodeTag(n));

  // A zone label sits top-left, or top-right when an edge crosses the top-left spot. Zones paint over
  // the edges, and each label sits on a tag of page colour, so an edge that still crosses it passes under it.
  const frames = [...zs].sort((a, b) => a.depth - b.depth).map(z => {
    const w = z.text.length * 7.2, hit = x => segs.some(([p, q]) => clip(p, q, { x, y: z.y + 8, w, h: 16 }));
    const right = hit(z.x + ZP) && !hit(z.x + z.w - ZP - w);
    const tx = right ? z.x + z.w - ZP : z.x + ZP;
    return `<g class="${['zone', ...z.kinds].join(' ')}" data-zone="${z.id}"><rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="${z.kinds.includes('boundary') ? 10 : 4}"/>`
      + `<rect class="tag" x="${r1((right ? tx - w : tx) - 4)}" y="${z.y + 7}" width="${r1(w + 8)}" height="18"/>`
      + `<text x="${tx}" y="${z.y + 16}"${right ? ' text-anchor="end"' : ''}>${esc(z.text)}</text></g>`;
  });
  const svg = `<div class="scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">\n`
    + `${[...paths, ...frames, ...boxes, ...labels].join('\n')}\n</svg></div>${legend(nodes, edges)}${zs.length ? zoneText(nodes, zs, edges) : outline(nodes, edges)}`;
  return { svg, problems, layout: { nodes: [...nodes.values()], zones: zs } };
}

// Resolve the zone tree and give each zone the block of grid cells its nodes span, at any depth.
// Each node and zone sits in at most one zone, so the zones form a tree.
function placeZones(nodes, zones, problems) {
  const parent = new Map();
  for (const z of zones.values()) for (const id of z.members) {
    if (!nodes.has(id) && !zones.has(id)) problems.push(`zone "${z.id}" lists "${id}", which is not a node or a zone`);
    else if (parent.has(id)) problems.push(`"${id}" is in both zone "${parent.get(id)}" and zone "${z.id}". Put it in one, and nest the zones instead`);
    else parent.set(id, z.id);
  }
  const ancestors = id => {
    const out = [];
    for (let p = parent.get(id); p; p = parent.get(p)) {
      if (out.includes(p)) { problems.push(`zone "${p}" contains itself`); break; }
      out.push(p);
    }
    return out;
  };
  const zs = [...zones.values()];
  for (const z of zs) if (!problems.length) ancestors(z.id);
  if (problems.length) return zs;
  for (const z of zs) {
    z.nodes = [...nodes.values()].filter(n => ancestors(n.id).includes(z.id));
    if (!z.nodes.length) { problems.push(`zone "${z.id}" holds no node`); continue; }
    z.r0 = Math.min(...z.nodes.map(n => n.row)); z.r1 = Math.max(...z.nodes.map(n => n.row));
    z.c0 = Math.min(...z.nodes.map(n => n.col)); z.c1 = Math.max(...z.nodes.map(n => n.col));
    z.depth = ancestors(z.id).length;
  }
  if (problems.length) return zs;
  // A zone is the rectangle of grid cells its nodes span, so any other node in that rectangle would be drawn inside it.
  for (const z of zs) for (const n of nodes.values()) {
    if (n.row >= z.r0 && n.row <= z.r1 && n.col >= z.c0 && n.col <= z.c1 && !z.nodes.includes(n))
      problems.push(`zone "${z.id}" spans rows ${z.r0 + 1}-${z.r1 + 1} and columns ${z.c0 + 1}-${z.c1 + 1}, which takes in "${n.id}". Move "${n.id}" out of that block or add it to the zone`);
  }
  for (const a of zs) for (const b of zs) {
    if (a.id < b.id && !ancestors(a.id).includes(b.id) && !ancestors(b.id).includes(a.id)
      && a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1) problems.push(`zones "${a.id}" and "${b.id}" overlap in the grid. Give them separate rows or columns`);
  }
  return zs;
}

const ZONE_NAMES = { boundary: 'Trust boundary', external: 'External', '': 'Zone' };

// A zoned diagram ends with a legend for its frame styles, when any style beyond a plain zone carries
// meaning, and with a text alternative that outlines the nodes by zone and then lists the flows.
function zoneText(nodes, zs, edges) {
  if (!zs.length) return '';
  const styles = Object.keys(ZONE_NAMES).filter(k => zs.some(z => (z.kinds.find(x => ZONE_NAMES[x]) || '') === k));
  const legend = styles.some(Boolean) ? `<div class="legend">${styles.map(k => `<span><svg width="28" height="14" aria-hidden="true">`
    + `<g class="${k ? `zone ${k}` : 'zone'}"><rect x="1" y="1" width="26" height="12" rx="3"/></g></svg>${ZONE_NAMES[k]}</span>`).join('')}</div>` : '';
  const ns = [...nodes.values()];
  const name = n => esc(ns.some(o => o !== n && o.label === n.label) ? `${n.label} (${n.id})` : n.label);
  const zones = new Map(zs.map(z => [z.id, z]));
  const inZone = new Map(zs.flatMap(z => z.members.map(m => [m, z.id])));
  const item = id => {
    const z = zones.get(id), n = nodes.get(id);
    if (n) return `<li>${name(n)}${n.sub ? ` · ${esc(n.sub)}` : ''}</li>`;
    const kind = z.kinds.includes('boundary') ? ' (trust boundary)' : z.kinds.includes('external') ? ' (external)' : '';
    return `<li>${esc(z.text)}${kind}<ul>${z.members.map(item).join('')}</ul></li>`;
  };
  // Each node at the top level brings in its outermost zone the first time one of its members appears.
  const root = id => { while (inZone.has(id)) id = inZone.get(id); return id; };
  const tops = [...new Set(ns.map(n => root(n.id)))];
  const flows = edges.map(e => `<li>${name(nodes.get(e.from))} → ${name(nodes.get(e.to))}${e.label ? `: ${esc(e.label)}` : ''}</li>`).join('');
  return `${legend}<details class="alt"><summary>As text</summary><ul>${tops.map(item).join('')}</ul>${flows ? `<p>Flows</p><ul>${flows}</ul>` : ''}</details>`;
}
