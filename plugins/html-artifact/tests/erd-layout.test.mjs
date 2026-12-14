import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ends, place, hvh, orth } from '../skills/html-artifact/scripts/erd.mjs';

test('data-card names the parent end, then the child end', () => {
  assert.deepEqual(ends('1:0..*'), ['one', 'zero-many']);
  assert.deepEqual(ends('0..1:1..*'), ['zero-one', 'one-many']);
  assert.deepEqual(ends('1:1'), ['one', 'one']);
});

test('the legacy 1:n card still reads, with n as zero or many', () => {
  assert.deepEqual(ends('1:n'), ['one', 'zero-many']);
  assert.deepEqual(ends('n:1'), ['zero-many', 'one']);
});

test('without data-card the ends come from the FK row', () => {
  assert.deepEqual(ends(undefined, {}), ['one', 'zero-many']);
  assert.deepEqual(ends(undefined, { nullable: true }), ['zero-one', 'zero-many']);
  assert.deepEqual(ends(undefined, { unique: true }), ['one', 'zero-one']);
  assert.deepEqual(ends(undefined, { nullable: true, unique: true }), ['zero-one', 'zero-one']);
});

test('hvh runs horizontal, vertical, horizontal with 6px corners', () => {
  assert.equal(hvh(0, 0, 50, 100, 40), 'M0,0H44Q50,0 50,6V34Q50,40 56,40H100');
  assert.equal(hvh(100, 0, 50, 0, 40), 'M100,0H56Q50,0 50,6V34Q50,40 44,40H0');
  // Rows at the same height need no corners.
  assert.doesNotMatch(hvh(0, 10, 50, 100, 10), /Q/);
});

test('orth rounds every corner of a five-segment detour, and skips straight joins', () => {
  // A line that spans two columns drops into the gap between rows, so it never runs behind a table.
  assert.equal(orth([[300, 40], [280, 40], [280, 100], [120, 100], [120, 20], [100, 20]]),
    'M300,40H286Q280,40 280,46V94Q280,100 274,100H126Q120,100 120,94V26Q120,20 114,20H100');
  assert.equal(orth([[0, 10], [50, 10], [50, 10], [100, 10]]), 'M0,10H100');
});

// The research prototype's schema: 15 tables and 20 FKs as [child, parent], with a self-reference and a cycle.
const FKS = [['users', 'orgs'], ['projects', 'orgs'], ['memberships', 'users'], ['memberships', 'projects'], ['tasks', 'projects'],
  ['tasks', 'users'], ['comments', 'tasks'], ['comments', 'users'], ['attachments', 'comments'], ['invoices', 'orgs'],
  ['invoice_lines', 'invoices'], ['invoice_lines', 'products'], ['audit_log', 'users'], ['employees', 'employees'],
  ['employees', 'orgs'], ['tags', 'orgs'], ['task_tags', 'tasks'], ['task_tags', 'tags'], ['users', 'teams'], ['teams', 'users']];
const links = FKS.map(([child, parent]) => ({ parent, child }));
const tables = [...new Set(FKS.flat())].map(id => ({ id }));

// Crossings between FKs that join adjacent columns, counted from row order as the prototype did.
const crossings = (at, ls) => {
  const es = ls.filter(l => l.parent !== l.child && at[l.child].col - at[l.parent].col === 1);
  let n = 0;
  for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
    const [a, b] = [es[i], es[j]];
    if (at[a.parent].col === at[b.parent].col && (at[a.parent].row - at[b.parent].row) * (at[a.child].row - at[b.child].row) < 0) n++;
  }
  return n;
};

test('tables fall into columns by FK depth, with parents to the left', () => {
  const p = place(tables, links);
  assert.equal(p.cols, 5);
  assert.equal(p.at.orgs.col, 0);
  assert.equal(p.at.attachments.col, 4);
  for (const l of links.filter(l => l.parent !== l.child && !(l.parent === 'teams'))) {
    assert.ok(p.at[l.parent].col < p.at[l.child].col, `${l.parent} sits left of ${l.child}`);
  }
  assert.ok(crossings(p.at, links) <= 1, `crossings: ${crossings(p.at, links)}`);
  const cells = new Set(Object.values(p.at).map(c => `${c.col},${c.row}`));
  assert.equal(cells.size, tables.length, 'no two tables share a cell');
});

test('a layer of more than six tables splits into sub-columns', () => {
  const kids = Array.from({ length: 8 }, (_, i) => `t${i}`);
  const p = place([{ id: 'root' }, ...kids.map(id => ({ id }))], kids.map(child => ({ parent: 'root', child })));
  assert.equal(p.cols, 3);
  const perCol = [1, 2].map(c => kids.filter(k => p.at[k].col === c).length);
  assert.ok(perCol.every(n => n <= 6), JSON.stringify(perCol));
});

test('each group gets its own rows, under a header row', () => {
  const p = place([{ id: 'a', group: 'Billing' }, { id: 'b', group: 'Billing' }, { id: 'c', group: 'Identity' }, { id: 'd', group: 'Identity' }],
    [{ parent: 'a', child: 'b' }, { parent: 'c', child: 'd' }, { parent: 'c', child: 'a' }]);
  assert.deepEqual(p.groups.map(g => g.id), ['Billing', 'Identity']);
  const [billing, identity] = p.groups;
  assert.ok(billing.row1 < identity.row0, JSON.stringify(p.groups));
  for (const id of ['a', 'b']) assert.ok(p.at[id].row > billing.row0 && p.at[id].row <= billing.row1);
  for (const id of ['c', 'd']) assert.ok(p.at[id].row > identity.row0 && p.at[id].row <= identity.row1);
});
