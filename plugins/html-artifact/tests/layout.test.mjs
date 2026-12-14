import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layered, edgePath, countCrossings } from '../skills/html-artifact/scripts/layout.mjs';
import { g12, g40, g25 } from './fixtures/layout-graphs.mjs';

const GRAPHS = { g12, g40, g25 };
const overlap = (a, b, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
const byId = res => Object.fromEntries(res.nodes.map(n => [n.id, n]));
const clusters = g => [...new Set(g.nodes.map(n => n.cluster).filter(Boolean))].map(id => ({ id, label: id }));
const run = (g, direction = 'TB', extra = {}) => layered({ nodes: g.nodes, edges: g.edges, clusters: clusters(g), direction, ...extra });

test('every node gets a box, and no two boxes overlap, in both directions', () => {
  for (const [name, g] of Object.entries(GRAPHS)) for (const dir of ['TB', 'LR']) {
    const res = run(g, dir);
    assert.equal(res.nodes.length, g.nodes.length);
    for (const [i, a] of res.nodes.entries()) for (const b of res.nodes.slice(i + 1)) {
      assert.ok(!overlap(a, b), `${name} ${dir}: ${a.id} overlaps ${b.id}`);
    }
    for (const n of res.nodes) assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.w <= res.width && n.y + n.h <= res.height, `${name} ${dir}: ${n.id} is outside the canvas`);
  }
});

test('edges point down the layers in TB and right in LR, and a cycle edge is flagged reversed', () => {
  for (const dir of ['TB', 'LR']) {
    const res = run(g25, dir), n = byId(res);
    const axis = dir === 'TB' ? 'cy' : 'cx';
    const back = res.edges.filter(e => e.reversed);
    assert.equal(back.length, 1, 'retry -> queue closes the one cycle');
    for (const e of res.edges.filter(e => !e.reversed)) assert.ok(n[e.from][axis] < n[e.to][axis], `${dir}: ${e.from} -> ${e.to}`);
    // A reversed edge still ends at its real target.
    const [b] = back, end = b.points.at(-1), t = n[b.to];
    assert.ok(Math.abs(end.x - t.cx) <= t.w / 2 + 1 && Math.abs(end.y - t.cy) <= t.h / 2 + 1, JSON.stringify({ end, t }));
  }
});

test('crossing counts stay at or below the research benchmark', () => {
  // Research measured ours against dagre: 1 vs 2, 46 vs 95 and 3 vs 4 crossings. The 40-node graph reads 47 here,
  // because each dummy now draws a straight run through its layer instead of a single point.
  assert.ok(countCrossings(run(g12).edges) <= 1);
  assert.ok(countCrossings(run(g40, 'LR').edges) <= 47);
  assert.ok(countCrossings(run(g25).edges) <= 4);
});

test('edgePath draws a spline through every point', () => {
  const [e] = run(g12).edges;
  assert.match(edgePath(e), /^M[\d.]+,[\d.]+(C[\d.]+,[\d.]+ [\d.]+,[\d.]+ [\d.]+,[\d.]+)+$/);
});

test('cluster boxes never overlap each other or hold a node from outside the cluster', () => {
  for (const dir of ['TB', 'LR']) {
    const res = run(g25, dir);
    assert.deepEqual(res.clusters.map(c => c.id).sort(), ['data', 'edge', 'jobs']);
    for (const [i, a] of res.clusters.entries()) {
      for (const b of res.clusters.slice(i + 1)) assert.ok(!overlap(a, b), `${dir}: cluster ${a.id} overlaps ${b.id}`);
      for (const n of res.nodes) {
        if (n.cluster === a.id) assert.ok(n.x >= a.x && n.y >= a.y && n.x + n.w <= a.x + a.w && n.y + n.h <= a.y + a.h, `${dir}: ${n.id} sticks out of ${a.id}`);
        else assert.ok(!overlap(n, a), `${dir}: ${n.id} sits inside cluster ${a.id}`);
      }
    }
  }
});

test('edge labels sit between their two ends and clear every node and every other label', () => {
  const g = { nodes: g12.nodes, edges: g12.edges.map((e, i) => ({ ...e, label: { w: 40 + (i % 4) * 30, h: 18 } })) };
  for (const dir of ['TB', 'LR']) {
    const res = run(g, dir), n = byId(res);
    const labels = res.edges.map(e => e.label);
    assert.ok(labels.every(Boolean), `${dir}: every labelled edge gets a label box`);
    for (const [i, l] of labels.entries()) {
      const e = res.edges[i], [p, q] = [n[e.from], n[e.to]];
      for (const m of res.nodes) assert.ok(!overlap(l, m), `${dir}: the label of ${e.from} -> ${e.to} covers ${m.id}`);
      for (const o of labels.slice(i + 1)) assert.ok(!overlap(l, o), `${dir}: two labels overlap at ${l.x},${l.y}`);
      const [c, s, t] = dir === 'TB' ? [l.y + l.h / 2, p.cy, q.cy] : [l.x + l.w / 2, p.cx, q.cx];
      assert.ok(c > Math.min(s, t) && c < Math.max(s, t), `${dir}: the label of ${e.from} -> ${e.to} is not between its ends`);
    }
  }
});

test('two edges between the same pair of nodes take separate paths', () => {
  const nodes = [{ id: 'a', w: 100, h: 40 }, { id: 'b', w: 100, h: 40 }];
  const res = layered({ nodes, edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] });
  const [one, two] = res.edges.map(e => e.points.map(p => p.x));
  assert.ok(one.every(x => !two.includes(x)), JSON.stringify([one, two]));
});

test('a self-loop arcs over the top of its node and its label clears the other nodes', () => {
  const nodes = ['a', 'b', 'c', 'd'].map(id => ({ id, w: 120, h: 40 }));
  const edges = [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'c', to: 'd' },
    { from: 'a', to: 'a', label: { w: 60, h: 18 } }, { from: 'c', to: 'c', label: { w: 90, h: 18 } }];
  for (const direction of ['TB', 'LR']) {
    const res = layered({ nodes, edges, direction }), n = byId(res);
    assert.equal(res.edges.length, edges.length, 'every edge comes back, loops included');
    for (const e of res.edges.filter(e => e.from === e.to)) {
      const box = n[e.from];
      assert.ok(e.loop, `${direction}: ${e.from} -> ${e.from} is a loop`);
      assert.match(edgePath(e), /^M[\d.]+,[\d.]+C[\d.]+,[\d.]+ [\d.]+,[\d.]+ [\d.]+,[\d.]+$/);
      assert.ok(e.points.every(p => p.x >= box.x && p.x <= box.x + box.w && p.y <= box.y), `${direction}: the loop sits on top of ${e.from}`);
      const ys = e.points.map(p => p.y), hull = { x: Math.min(...e.points.map(p => p.x)), y: Math.min(...ys), w: 24, h: box.y - Math.min(...ys) };
      for (const m of res.nodes.filter(m => m !== box)) {
        assert.ok(!overlap(e.label, m) && !overlap(hull, m), `${direction}: the loop on ${e.from} covers ${m.id}`);
      }
      assert.ok(e.label.y >= 0 && e.label.y + e.label.h <= box.y, `${direction}: the label of the loop on ${e.from} sits above it`);
    }
  }
});

test('two labelled edges between the same pair spread apart, so their labels sit side by side', () => {
  const nodes = [{ id: 'a', w: 168, h: 40 }, { id: 'b', w: 168, h: 40 }];
  const edges = [{ from: 'a', to: 'b', label: { w: 80, h: 18 } }, { from: 'b', to: 'a', label: { w: 90, h: 18 } }];
  for (const direction of ['TB', 'LR']) {
    const [p, q] = layered({ nodes, edges, direction }).edges.map(e => e.label);
    const across = direction === 'TB' ? [p.y + p.h / 2, q.y + q.h / 2] : [p.x + p.w / 2, q.x + q.w / 2];
    assert.equal(across[0], across[1], `${direction}: both labels sit in one row`);
    assert.ok(!overlap(p, q), `${direction}: the labels overlap`);
  }
});

test('a long edge puts its label in its least crowded gap', () => {
  const nodes = ['a', 'b', 'c', 'd'].map(id => ({ id, w: 120, h: 40 }));
  const lab = { w: 100, h: 18 };
  const edges = [{ from: 'a', to: 'b', label: lab }, { from: 'a', to: 'c', label: lab }, { from: 'b', to: 'd' }, { from: 'a', to: 'd', label: lab }];
  const res = layered({ nodes, edges }), n = byId(res);
  assert.ok(res.edges[3].label.y > n.b.y + n.b.h, 'the a -> d label sits in the second gap, below b');
});

test('in TB a label above a cluster stays clear of the cluster box and its title', () => {
  const nodes = [{ id: 'a', w: 120, h: 40 }, { id: 'b', w: 120, h: 40, cluster: 'c' }, { id: 'd', w: 120, h: 40, cluster: 'c' }];
  const edges = [{ from: 'a', to: 'b', label: { w: 80, h: 18 } }, { from: 'a', to: 'd', label: { w: 80, h: 18 } }];
  const res = layered({ nodes, edges, clusters: [{ id: 'c', label: 'C' }] });
  for (const e of res.edges) assert.ok(!overlap(e.label, res.clusters[0]), JSON.stringify([e.label, res.clusters[0]]));
});
