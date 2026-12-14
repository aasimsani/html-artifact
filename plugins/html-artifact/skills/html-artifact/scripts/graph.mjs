// Draw a graph from text and let layout.mjs place every node, so the page needs no grid rows.
//
//   direction = LR
//   cluster edge = Edge tier { web gateway }
//   web     = Web app [external]
//   gateway = API gateway [hot] # Checks the session.
//   web -> gateway : HTTPS
//
// Nodes and edges use the text/diagram syntax, and the boxes, lines and labels look the same. Two lines
// are new. `direction = TB | LR` sets the flow, top to bottom by default. `cluster id = Label { a b }`
// draws a labelled box around its members. In a state machine, `[*] -> idle` marks the initial state and
// `done -> [*]` a final one, and an edge label reads `event [guard] / action`. The text alternative of a
// state machine is its transition table.
import { parse, esc, r1, nodeHeight, sizeProblems, nodeTag, edgePathTag, labelTag, labelWidth, outline, legend } from './diagram.mjs';
import { layered, edgePath } from './layout.mjs';

const START = '__start', END = '__end';
// A box is as wide as its longer line, between 96px and the 168px that text/diagram uses. A label that
// needs more than 168px wraps inside the box, and nodeHeight counts the wrapped lines.
const width = n => Math.min(168, Math.max(96, Math.ceil(Math.max(n.label.length * 8, n.sub.length * 7.2) + 28)));

// An edge label split into its event, guard and action, such as "pay [funds ok] / capture".
const transition = text => {
  const m = text.match(/^(.*?)\s*(?:\[([^\]]*)\])?\s*(?:\/\s*(.*))?$/);
  return [m[1], m[2] ?? '', m[3] ?? ''];
};

export function renderGraph(src, title = 'Diagram') {
  const problems = [], clusters = [], member = new Map();
  let direction = 'TB', machine = false;
  const rest = src.split('\n').map((raw, i) => {
    const line = raw.trim(), at = `line ${i + 1}`;
    let m;
    if ((m = line.match(/^direction\s*=\s*(\S+)$/))) {
      if (m[1] === 'TB' || m[1] === 'LR') direction = m[1];
      else problems.push(`${at}: direction ${m[1]} is not TB or LR`);
      return '';
    }
    if ((m = line.match(/^cluster\s+([\w-]+)\s*=\s*(.*?)\s*\{([^}]*)\}$/))) {
      clusters.push({ id: m[1], label: m[2], ids: m[3].split(/\s+/).filter(Boolean), at });
      return '';
    }
    if (line.startsWith('|')) {
      problems.push(`${at}: text/graph places nodes itself, so remove the grid row`);
      return '';
    }
    // [*] before an arrow is the initial state, and [*] after one is a final state.
    const named = raw.replace(/^(\s*)\[\*\](?=\s)/, `$1${START}`).replace(/(-->|\.\.>|->)(\s+)\[\*\]/, `$1$2${END}`);
    if (named !== raw) machine = true;
    return named;
  });
  // Blank lines stand in for the lines handled above, so parse still reports the right line numbers.
  const { nodes, edges } = parse(rest.join('\n'), problems);
  for (const e of edges) e.name = e.name.replace(START, '[*]').replace(END, '[*]');
  for (const [id, label] of [[START, 'start'], [END, 'end']]) {
    if (edges.some(e => e.from === id || e.to === id)) nodes.set(id, { id, label, sub: '', kinds: [], detail: '', pseudo: true });
  }
  if (!nodes.size) problems.push('the graph has no nodes');
  for (const e of edges) for (const id of [e.from, e.to]) if (!nodes.has(id)) problems.push(`edge ${e.name} names "${id}", which is not a node`);
  for (const c of clusters) for (const id of c.ids) {
    if (!nodes.has(id)) problems.push(`${c.at}: cluster "${c.id}" names "${id}", which is not a node`);
    else if (member.has(id)) problems.push(`${c.at}: node "${id}" is already in cluster "${member.get(id)}"`);
    else member.set(id, c.id);
  }
  if (problems.length) return { svg: null, problems };

  const count = [...nodes.values()].filter(n => !n.pseudo).length;
  if (count > 40) problems.push(`${count} nodes is too many to read. Keep a graph to 40, and split the rest into a second one`);
  problems.push(...sizeProblems(nodes, edges, 36));

  const name = id => esc(nodes.get(id).label);
  const alt = machine
    ? `<details class="alt"><summary>As text</summary><table><thead><tr><th>From</th><th>Event</th><th>Guard</th><th>Action</th><th>To</th></tr></thead><tbody>${edges
      .map(e => `<tr><td>${name(e.from)}</td>${transition(e.label).map(c => `<td>${esc(c)}</td>`).join('')}<td>${name(e.to)}</td></tr>`).join('')}</tbody></table></details>`
    : outline(nodes, edges);
  const states = [[START, 'start', 'initial state'], [END, 'end', 'final state']].filter(([id]) => nodes.has(id)).map(([, c, w]) => [c, w]);
  // A state is a rounded box, so a state machine's boxes get rounder corners.
  const svg = drawGraph({ nodes, edges, clusters, member, direction }, title, { rx: machine ? 14 : 6, legend: legend(nodes, edges, states), alt });
  return { svg, problems };
}

// Lay out parsed nodes and edges and draw them, so a renderer that builds its graph from data (code maps,
// lineage) draws the same boxes as text/graph. A node's kinds become classes on its box, a cluster is
// { id, label } and `member` maps a node id to its cluster. The legend and the text alternative default to
// the ones text/graph uses.
export function drawGraph({ nodes, edges, clusters = [], member = new Map(), direction = 'TB' }, title, { rx = 6, legend: lg = legend(nodes, edges), alt = outline(nodes, edges) } = {}) {
  const res = layered({
    nodes: [...nodes.values()].map(n => (n.pseudo ? { id: n.id, w: 20, h: 20 } : { id: n.id, w: width(n), h: nodeHeight(n), cluster: member.get(n.id) })),
    edges: edges.map(e => ({ from: e.from, to: e.to, label: e.label ? { w: labelWidth(e.label), h: 18 } : undefined })),
    clusters: clusters.map(c => ({ id: c.id, label: c.label })),
    direction,
  });
  const box = new Map(res.nodes.map(b => [b.id, b]));
  const groups = res.clusters.map(c => `<g class="cluster"><rect x="${r1(c.x)}" y="${r1(c.y)}" width="${r1(c.w)}" height="${r1(c.h)}" rx="8"/><text x="${r1(c.x + 10)}" y="${r1(c.y + 13)}">${esc(c.label)}</text></g>`);
  const paths = res.edges.map((p, i) => edgePathTag(edges[i], edgePath(p)));
  const labels = res.edges.map((p, i) => (p.label ? labelTag(edges[i], p.label.x + p.label.w / 2, p.label.y + p.label.h / 2) : '')).filter(Boolean);
  const boxes = [...nodes.values()].map(n => {
    const b = box.get(n.id), [cx, cy] = [r1(b.cx), r1(b.cy)];
    if (n.id === START) return `<g class="node start" data-id="${START}"><circle cx="${cx}" cy="${cy}" r="7"/></g>`;
    if (n.id === END) return `<g class="node end" data-id="${END}"><circle cx="${cx}" cy="${cy}" r="9"/><circle cx="${cx}" cy="${cy}" r="5"/></g>`;
    return nodeTag({ ...n, x: r1(b.x), y: r1(b.y), w: b.w, h: b.h }, rx);
  });
  const W = Math.ceil(res.width), H = Math.ceil(res.height);
  return `<div class="scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">\n`
    + `${[...groups, ...paths, ...boxes, ...labels].join('\n')}\n</svg></div>${lg}${alt}`;
}
