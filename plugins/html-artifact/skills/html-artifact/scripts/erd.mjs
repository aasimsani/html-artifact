// Pure ERD helpers that both the build and the erd component run (erd.js includes this file).
import { layered } from './layout.mjs';

// The four crow's-foot ends. A card value names one, and the legacy `n` (or `*`) means zero or many.
const END = { 1: 'one', '0..1': 'zero-one', '1..*': 'one-many', '0..*': 'zero-many', n: 'zero-many', m: 'zero-many', '*': 'zero-many' };

// Return [parent end, child end] for an FK row. `data-card="parent:child"` wins. Without it, a nullable FK
// makes the parent optional, and a unique FK lets each parent have one child at most. Only the author can say 1..*.
export function ends(card, { nullable = false, unique = false } = {}) {
  const [p, c] = (card || '').split(':').map(s => END[s.trim().toLowerCase()]);
  if (p && c) return [p, c];
  return [nullable ? 'zero-one' : 'one', unique ? 'zero-one' : 'zero-many'];
}

// Place tables on a grid by FK depth, so every parent sits left of its children. P1's layered() ranks and
// orders them, and each of its layers becomes a column, split into sub-columns of six tables at most.
// Each group gets its own rows, under a header row that holds its label.
//
//   place([{ id, group }], [{ parent, child }]) → { at: { id: { col, row } }, cols, rows, groups: [{ id, row0, row1 }] }
export function place(tables, links, perColumn = 6) {
  const byGroup = new Map();
  for (const t of tables) (byGroup.get(t.group ?? null) || byGroup.set(t.group ?? null, []).get(t.group ?? null)).push(t.id);
  const at = {}, groups = [];
  let row = 0, cols = 1;
  for (const [group, ids] of byGroup) {
    const mine = new Set(ids);
    const edges = links.filter(l => l.parent !== l.child && mine.has(l.parent) && mine.has(l.child)).map(l => ({ from: l.parent, to: l.child }));
    const { nodes } = layered({ nodes: ids.map(id => ({ id, w: 1, h: 1 })), edges, direction: 'LR' });
    const row0 = row;
    if (group !== null) row++;
    let col = 0, height = 0;
    for (const x of [...new Set(nodes.map(n => n.x))].sort((a, b) => a - b)) {
      const layer = nodes.filter(n => n.x === x).sort((a, b) => a.y - b.y);
      for (let k = 0; k < layer.length; k += perColumn, col++) {
        const part = layer.slice(k, k + perColumn);
        part.forEach((n, i) => { at[n.id] = { col, row: row + i }; });
        height = Math.max(height, part.length);
      }
    }
    cols = Math.max(cols, col);
    row += height;
    if (group !== null) groups.push({ id: group, row0, row1: row - 1 });
  }
  return { at, cols, rows: row, groups };
}

// An SVG path along horizontal and vertical segments through `pts` ([x, y] pairs), with each corner rounded
// to radius r. A corner never eats more than half of a segment it shares with another corner.
export function orth(pts, r = 6) {
  const p = pts.filter((q, i) => !i || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1])
    .filter((q, i, a) => i === 0 || i === a.length - 1 || (a[i - 1][0] - q[0]) * (a[i + 1][1] - q[1]) !== (a[i - 1][1] - q[1]) * (a[i + 1][0] - q[0]));
  const to = ([x, y], [px, py]) => (y === py ? `H${x}` : x === px ? `V${y}` : `L${x},${y}`);
  let d = `M${p[0][0]},${p[0][1]}`, at = p[0];
  for (let i = 1; i < p.length - 1; i++) {
    const [a, c, b] = [p[i - 1], p[i], p[i + 1]];
    const len = (u, v) => Math.hypot(v[0] - u[0], v[1] - u[1]);
    const k = Math.min(r, len(a, c) / (i === 1 ? 1 : 2), len(c, b) / (i === p.length - 2 ? 1 : 2));
    const ux = Math.sign(c[0] - a[0]), uy = Math.sign(c[1] - a[1]), vx = Math.sign(b[0] - c[0]), vy = Math.sign(b[1] - c[1]);
    const into = [c[0] - ux * k, c[1] - uy * k];
    d += `${to(into, at)}Q${c[0]},${c[1]} ${c[0] + vx * k},${c[1] + vy * k}`;
    at = [c[0] + vx * k, c[1] + vy * k];
  }
  return d + to(p.at(-1), at);
}

// An SVG path that runs horizontally to the lane at x = xl, along it, and horizontally on to (x2, y2).
export const hvh = (x1, y1, xl, x2, y2, r = 6) => orth([[x1, y1], [xl, y1], [xl, y2], [x2, y2]], r);
