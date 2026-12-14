// Lay out a directed graph in layers (the Sugiyama method), so a renderer only has to draw it.
//
//   layered({ nodes: [{ id, w, h, cluster }], edges: [{ from, to, label: { w, h } }], clusters: [{ id, label }], direction: 'TB' | 'LR' })
//   → { nodes: [{ id, cluster, x, y, w, h, cx, cy }], edges: [{ from, to, points, reversed, loop, label: { x, y, w, h } }],
//       clusters: [{ id, label, x, y, w, h }], width, height }
//
// A depth-first search reverses every back edge, so the graph has no cycle. Each node goes one layer below
// its deepest predecessor, and an edge that spans several layers gets a dummy node in each layer between.
// Barycenter sweeps then order every layer to cut crossings and keep a cluster's nodes next to each other.
// A node's position along its layer is the weighted mean of its neighbours', and pooling adjacent
// violators (PAV) keeps the order and the gaps. Clusters then settle so no box overlaps another.
// Boxes are top-left based, points are { x, y }, and edgePath turns an edge's points into an SVG path.
// shortcut: a cluster can't hold another cluster. Add nesting when a page needs zones inside zones.

export function layered({ nodes, edges, clusters = [], direction = 'TB' }, o = {}) {
  const { rankSep = 56, nodeSep = 18, pad = 14, sweeps = 12 } = o;
  const lr = direction === 'LR';
  // The a axis runs across the layers and the b axis along them, so LR only swaps x and y at the end.
  //
  // A self-loop arcs over the top of its node, and each further loop on the same node arcs 30px higher.
  // `need` is the room the arcs and their labels take above the node.
  const loops = new Map();
  edges.forEach((e, i) => { if (e.from === e.to) (loops.get(e.from) || loops.set(e.from, []).get(e.from)).push(i); });
  const arc = k => 36 + 30 * k;
  const need = id => {
    const is = loops.get(id);
    return is ? 0.75 * arc(is.length - 1) + 8 + Math.max(0, ...is.map(i => edges[i].label?.h ?? 0)) : 0;
  };
  // In LR the top of a node faces its neighbour in the same layer, so `top` widens the gap before it.
  const N = new Map(nodes.map(n => [n.id, { id: n.id, cl: n.cluster ?? null, la: lr ? n.w : n.h, lb: lr ? n.h : n.w, top: lr ? need(n.id) : 0, dummy: false, up: [], down: [] }]));

  // 1. Cycle breaking reverses every back edge that a depth-first search meets.
  const out = new Map(nodes.map(n => [n.id, []]));
  edges.forEach((e, i) => { if (e.from !== e.to) out.get(e.from).push(i); });
  const state = new Map(), back = new Set();
  const dfs = u => {
    state.set(u, 1);
    for (const i of out.get(u)) {
      const v = edges[i].to, s = state.get(v);
      if (s === 1) back.add(i); else if (!s) dfs(v);
    }
    state.set(u, 2);
  };
  nodes.forEach(n => state.get(n.id) || dfs(n.id));
  const dag = [];
  edges.forEach((e, i) => { if (e.from !== e.to) dag.push({ i, u: back.has(i) ? e.to : e.from, v: back.has(i) ? e.from : e.to }); });

  // 2. Longest-path layering. A source then moves down to sit just above its nearest successor.
  const preds = new Map(nodes.map(n => [n.id, []])), succs = new Map(nodes.map(n => [n.id, []]));
  dag.forEach(({ u, v }) => { preds.get(v).push(u); succs.get(u).push(v); });
  const rank = new Map();
  const rk = id => {
    if (!rank.has(id)) rank.set(id, preds.get(id).reduce((m, p) => Math.max(m, rk(p) + 1), 0));
    return rank.get(id);
  };
  nodes.forEach(n => rk(n.id));
  nodes.forEach(n => { const s = succs.get(n.id); if (!preds.get(n.id).length && s.length) rank.set(n.id, Math.min(...s.map(v => rank.get(v))) - 1); });
  const min = Math.min(...rank.values());
  rank.forEach((r, id) => rank.set(id, r - min));

  // 3. Dummy nodes break every edge that spans more than one layer.
  const layers = [];
  const put = (n, r) => { n.r = r; (layers[r] ||= []).push(n); };
  nodes.forEach(n => put(N.get(n.id), rank.get(n.id)));
  const chains = new Map();
  let dn = 0;
  dag.forEach(({ i, u, v }) => {
    const a = N.get(u), b = N.get(v), chain = [a];
    for (let r = a.r + 1; r < b.r; r++) {
      const d = { id: `~${dn++}`, dummy: true, cl: a.cl === b.cl ? a.cl : null, la: 0, lb: 1, top: 0, up: [], down: [] };
      put(d, r); chain.push(d);
    }
    chain.push(b);
    chain.slice(1).forEach((n, k) => { chain[k].down.push(n); n.up.push(chain[k]); });
    chains.set(i, chain);
  });
  const L = Array.from(layers, l => l || []);

  // 4. Crossing reduction by barycenter sweeps, where the nodes of one cluster stay contiguous.
  const index = () => L.forEach(l => l.forEach((n, k) => { n.pos = k; }));
  const crossings = () => {
    let c = 0;
    for (const l of L) {
      const es = l.flatMap(n => n.down.map(m => [n.pos, m.pos]));
      for (let x = 0; x < es.length; x++) for (let y = x + 1; y < es.length; y++) {
        if ((es[x][0] - es[y][0]) * (es[x][1] - es[y][1]) < 0) c++;
      }
    }
    return c;
  };
  const reorder = (l, nbrs) => {
    const key = n => { const ns = nbrs(n); return ns.length ? ns.reduce((s, m) => s + m.pos, 0) / ns.length : n.pos; };
    const groups = new Map();
    l.forEach(n => { const g = n.cl ?? n.id; (groups.get(g) || groups.set(g, []).get(g)).push(n); });
    const gk = [...groups.values()].map(g => ({ g, k: g.reduce((s, n) => s + key(n), 0) / g.length }));
    gk.sort((p, q) => p.k - q.k);
    gk.forEach(x => x.g.sort((p, q) => key(p) - key(q) || p.pos - q.pos));
    l.splice(0, l.length, ...gk.flatMap(x => x.g));
    l.forEach((n, k) => { n.pos = k; });
  };
  index();
  let best = L.map(l => [...l]), bestC = crossings();
  for (let s = 0; s < sweeps && bestC > 0; s++) {
    if (s % 2 === 0) for (let r = 1; r < L.length; r++) reorder(L[r], n => n.up);
    else for (let r = L.length - 2; r >= 0; r--) reorder(L[r], n => n.down);
    const c = crossings();
    if (c < bestC) { bestC = c; best = L.map(l => [...l]); }
  }
  best.forEach((l, r) => L[r].splice(0, L[r].length, ...l));
  index();

  // A cluster draws as one box across all its layers, so every layer must hold the clusters in the same
  // order. Each cluster's rank is its members' mean relative position, and the cluster slots in each layer
  // are refilled in rank order. A node outside every cluster keeps its slot.
  const members = new Map();
  L.flat().forEach(n => { if (n.cl) (members.get(n.cl) || members.set(n.cl, []).get(n.cl)).push(n); });
  const rankOf = new Map([...members].map(([c, ms]) => [c, ms.reduce((s, n) => s + (n.pos + 0.5) / L[n.r].length, 0) / ms.length]));
  L.forEach(l => {
    const groups = new Map();
    l.forEach(n => { const g = n.cl ?? n.id; (groups.get(g) || groups.set(g, []).get(g)).push(n); });
    const ranked = [...groups.values()].filter(g => g[0].cl).sort((p, q) => rankOf.get(p[0].cl) - rankOf.get(q[0].cl));
    let i = 0;
    l.splice(0, l.length, ...[...groups.values()].flatMap(g => (g[0].cl ? ranked[i++] : g)));
  });
  index();

  // 5. Positions along each layer. Every node moves toward its neighbours' mean, and pooling keeps order and gaps.
  const gap = (p, q) => (p.lb + q.lb) / 2 + q.top + nodeSep + (p.cl !== q.cl ? 2 * pad : 0);
  const pool = (t, off) => {
    const B = [];
    t.forEach((x, i) => {
      B.push({ s: x - off[i], n: 1 });
      while (B.length > 1 && B.at(-2).s / B.at(-2).n > B.at(-1).s / B.at(-1).n) { const b = B.pop(); B.at(-1).s += b.s; B.at(-1).n += b.n; }
    });
    return B.flatMap(b => Array(b.n).fill(b.s / b.n)).map((q, i) => q + off[i]);
  };
  const weight = (n, m) => (n.dummy && m.dummy ? 8 : n.dummy || m.dummy ? 2 : 1);
  L.forEach(l => { let x = 0; l.forEach((n, k) => { n.b = k ? x += gap(l[k - 1], n) : 0; }); });
  for (let it = 0; it < 24; it++) {
    for (const r of it % 2 ? [...L.keys()].reverse() : L.keys()) {
      const l = L[r];
      if (!l.length) continue;
      const off = [0];
      for (let k = 1; k < l.length; k++) off.push(off[k - 1] + gap(l[k - 1], l[k]));
      const want = l.map(n => {
        const ns = [...n.up, ...n.down];
        if (!ns.length) return n.b;
        return ns.reduce((s, m) => s + weight(n, m) * m.b, 0) / ns.reduce((s, m) => s + weight(n, m), 0);
      });
      pool(want, off).forEach((b, k) => { l[k].b = b; });
    }
  }

  // 5b. A cluster box may not overlap an earlier box or hold a node from outside the cluster. Clusters
  // settle one by one in rank order, and each fix pushes nodes toward the end of their layer, so a
  // cluster that has settled never moves again.
  const head = 18;
  const lo = n => n.b - n.lb / 2 - n.top, hi = n => n.b + n.lb / 2;
  const span = c => {
    const real = members.get(c).filter(n => !n.dummy);
    return {
      r0: Math.min(...real.map(n => n.r)), r1: Math.max(...real.map(n => n.r)),
      lo: Math.min(...real.map(lo)) - pad - (lr ? head : 0), hi: Math.max(...real.map(hi)) + pad,
    };
  };
  // The index where a cluster's slot starts in a layer. A layer with no member splits at the box centre.
  const split = (l, c, B) => { const k = l.findIndex(n => n.cl === c); return k >= 0 ? k : l.filter(n => n.b < (B.lo + B.hi) / 2).length; };
  const shift = (l, k, d) => l.slice(k).forEach(n => { n.b += d; });
  const settled = [];
  for (const c of [...members.keys()].sort((p, q) => rankOf.get(p) - rankOf.get(q))) {
    if (!members.get(c).some(n => !n.dummy)) continue;
    for (let guard = 0; guard < 500; guard++) {
      const B = span(c);
      let push = 0, after = null;
      for (const d of settled) {
        const D = span(d);
        if (D.r0 <= B.r1 && B.r0 <= D.r1) push = Math.max(push, D.hi + nodeSep - B.lo);
      }
      for (let r = B.r0; r <= B.r1; r++) {
        const l = L[r], s = split(l, c, B);
        l.forEach((n, k) => {
          if (n.dummy || n.cl === c) return;
          if (k < s) push = Math.max(push, hi(n) + nodeSep - B.lo);
          else if (!after && lo(n) < B.hi + nodeSep) after = () => shift(l, k, B.hi + nodeSep - lo(n));
        });
      }
      if (push > 0.01) for (let r = B.r0; r <= B.r1; r++) shift(L[r], split(L[r], c, B), push);
      else if (after) after();
      else break;
    }
    settled.push(c);
  }

  // Edges between the same two nodes spread apart along the layer, so each keeps its own line. The step
  // fits their labels side by side, and is 16px at least. An end stays on its node's face, so the lines
  // fan out between the node and the label.
  const eA = t => (lr ? t.w : t.h), eB = t => (lr ? t.h : t.w);
  const pairs = new Map(), off = new Map();
  dag.forEach(({ i, u, v }) => { const k = `${u}\n${v}`; (pairs.get(k) || pairs.set(k, []).get(k)).push(i); });
  pairs.forEach(is => {
    const step = Math.max(16, ...is.map(i => (edges[i].label ? eB(edges[i].label) + 6 : 0)));
    is.forEach((i, j) => off.set(i, (j - (is.length - 1) / 2) * step));
  });

  // An edge label sits halfway along one segment of its edge, in the gap between two layers. A long edge
  // picks the gap that holds the fewest labels so far. Labels that would overlap along the layer take
  // separate rows, and a gap grows to fit its rows.
  const tags = [], rows = L.map(() => []), crowd = L.map(() => 0);
  dag.forEach(({ i }) => {
    const c = chains.get(i), lab = edges[i].label;
    if (!lab) return;
    let k = (c.length - 2) >> 1;
    for (let j = 0; j + 1 < c.length; j++) if (crowd[c[j].r] < crowd[c[k].r]) k = j;
    crowd[c[k].r]++;
    tags.push({ i, k, r: c[k].r, b: (c[k].b + c[k + 1].b) / 2 + off.get(i), w: lab.w, h: lab.h });
  });
  for (const t of tags.sort((p, q) => p.b - q.b)) {
    const rs = rows[t.r];
    t.row = rs.findIndex(x => x.end + 6 <= t.b - eB(t) / 2 + 0.01);
    if (t.row < 0) t.row = rs.push({ end: 0, size: 0 }) - 1;
    rs[t.row].end = t.b + eB(t) / 2;
    rs[t.row].size = Math.max(rs[t.row].size, eA(t));
  }
  const block = rs => rs.reduce((s, x) => s + x.size + 6, -6);

  // 6. Positions across the layers. Each layer is as thick as its thickest node.
  // In TB the top of a node faces the gap above its layer, so `above` widens that gap. A cluster box
  // that starts in the layer also takes its title and padding from that gap.
  const tops = new Set(settled.map(c => span(c).r0));
  const above = r => (lr || !L[r] ? 0 : Math.max(0, ...L[r].map(n => (n.dummy ? 0 : need(n.id)))) + (tops.has(r) ? head + pad : 0));
  let a = above(0);
  const band = L.map((l, r) => {
    const th = Math.max(0, ...l.map(n => n.la));
    l.forEach(n => { n.a = a + th / 2; });
    const span = [a, a + th];
    a += th + Math.max(rankSep, block(rows[r]) + 24 + above(r + 1));
    return span;
  });
  const xy = (aa, bb) => (lr ? { x: aa, y: bb } : { x: bb, y: aa });

  // 7. Edge points leave the source, run straight through each dummy's layer, and reach the target.
  // A reversed edge flips back, so its arrow ends at the real target.
  const res = { nodes: [], edges: [], clusters: [] };
  const where = new Map(tags.map(t => [t.i, t]));
  for (const [i, e] of edges.entries()) {
    const chain = chains.get(i);
    const out = { from: e.from, to: e.to, reversed: back.has(i), lr };
    if (!chain) {
      const n = N.get(e.from), k = loops.get(e.from).indexOf(i), H = arc(k), c = xy(n.a, n.b);
      const [w, h] = lr ? [n.la, n.lb] : [n.lb, n.la];
      // The arc sits over the right part of the top edge, where the edges arriving at the centre don't reach.
      const top = c.y - h / 2, mid = c.x + w / 4, x0 = mid - 12 - 8 * k, x1 = mid + 12 + 8 * k;
      out.points = [{ x: x0, y: top }, { x: x0, y: top - H }, { x: x1, y: top - H }, { x: x1, y: top }];
      out.loop = true;
      if (e.label) out.label = { x: mid - e.label.w / 2, y: top - 0.75 * H - 2 - e.label.h, w: e.label.w, h: e.label.h };
      res.edges.push(out);
      continue;
    }
    const d = off.get(i), t = where.get(i);
    const face = (n, k) => n.b + Math.max(8 - n.lb / 2, Math.min(n.lb / 2 - 8, k));
    const points = [xy(chain[0].a + chain[0].la / 2, face(chain[0], d))];
    for (let k = 0; k + 1 < chain.length; k++) {
      const n = chain[k + 1], last = k + 2 === chain.length;
      if (t?.k === k) {
        // The edge passes through its label's centre, so the label sits on the line wherever its row puts it.
        const rs = rows[t.r];
        const at = (band[t.r][1] + band[t.r + 1][0] - above(t.r + 1) - block(rs)) / 2 + rs.slice(0, t.row).reduce((s, x) => s + x.size + 6, 0) + rs[t.row].size / 2;
        const c = xy(at, t.b);
        points.push(c);
        out.label = { x: c.x - t.w / 2, y: c.y - t.h / 2, w: t.w, h: t.h };
      }
      points.push(xy(last ? n.a - n.la / 2 : band[n.r][0], last ? face(n, d) : n.b + d));
      if (!last) points.push(xy(band[n.r][1], n.b + d));
    }
    out.points = back.has(i) ? points.reverse() : points;
    res.edges.push(out);
  }
  for (const n of nodes) {
    const m = N.get(n.id), c = xy(m.a, m.b);
    res.nodes.push({ id: n.id, cluster: m.cl, x: c.x - n.w / 2, y: c.y - n.h / 2, w: n.w, h: n.h });
  }
  for (const c of clusters) {
    const ms = res.nodes.filter(n => n.cluster === c.id);
    if (!ms.length) continue;
    const x0 = Math.min(...ms.map(n => n.x)), y0 = Math.min(...ms.map(n => n.y));
    const x1 = Math.max(...ms.map(n => n.x + n.w)), y1 = Math.max(...ms.map(n => n.y + n.h));
    res.clusters.push({ id: c.id, label: c.label, x: x0 - pad, y: y0 - pad - head, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad + head });
  }

  // Everything shifts so the drawing starts `pad` from the top-left corner.
  const pts = res.edges.flatMap(e => e.points);
  const boxes = [...res.nodes, ...res.clusters, ...res.edges.map(e => e.label).filter(Boolean)];
  const dx = pad - Math.min(...boxes.map(r => r.x), ...pts.map(p => p.x));
  const dy = pad - Math.min(...boxes.map(r => r.y), ...pts.map(p => p.y));
  for (const r of boxes) { r.x += dx; r.y += dy; }
  for (const p of pts) { p.x += dx; p.y += dy; }
  for (const n of res.nodes) Object.assign(n, { cx: n.x + n.w / 2, cy: n.y + n.h / 2 });
  res.width = Math.max(...boxes.map(r => r.x + r.w), ...pts.map(p => p.x)) + pad;
  res.height = Math.max(...boxes.map(r => r.y + r.h), ...pts.map(p => p.y)) + pad;
  return res;
}

const r1 = n => Math.round(n * 10) / 10;

export function edgePath(e) {
  const p = e.points;
  if (e.loop) return `M${r1(p[0].x)},${r1(p[0].y)}C${p.slice(1).map(q => `${r1(q.x)},${r1(q.y)}`).join(' ')}`;
  let d = `M${r1(p[0].x)},${r1(p[0].y)}`;
  for (let k = 1; k < p.length; k++) {
    const { x: ax, y: ay } = p[k - 1], { x: bx, y: by } = p[k];
    const m = r1(e.lr ? (ax + bx) / 2 : (ay + by) / 2);
    d += e.lr ? `C${m},${r1(ay)} ${m},${r1(by)} ${r1(bx)},${r1(by)}` : `C${r1(ax)},${m} ${r1(bx)},${m} ${r1(bx)},${r1(by)}`;
  }
  return d;
}

// The number of proper crossings between edge polylines. Two edges that share an endpoint never count.
export function countCrossings(es) {
  const cross = (p, q, r, s) => {
    const o = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    return o(p, q, r) * o(p, q, s) < 0 && o(r, s, p) * o(r, s, q) < 0;
  };
  let c = 0;
  for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
    const A = es[i], B = es[j];
    if (A.from === B.from || A.to === B.to || A.from === B.to || A.to === B.from) continue;
    let hit = false;
    for (let a = 1; a < A.points.length && !hit; a++) for (let b = 1; b < B.points.length && !hit; b++) hit = cross(A.points[a - 1], A.points[a], B.points[b - 1], B.points[b]);
    if (hit) c++;
  }
  return c;
}
