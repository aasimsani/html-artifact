import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SKILL = new URL('../skills/html-artifact/', import.meta.url).pathname;
const REF = join(SKILL, 'references');
const DICT = join(REF, 'visualizations.md');

// The docs a component must appear in before the dictionary may recommend it without a planned tag.
const docs = () => [join(REF, 'components.md'),
  ...['types', 'rules'].flatMap(d => readdirSync(join(REF, d)).map(f => join(REF, d, f)))]
  .map(f => readFileSync(f, 'utf8')).join('\n');

// Each table row of the dictionary, split into cells. Header and separator rows are skipped.
const rows = () => readFileSync(DICT, 'utf8').split('\n')
  .filter(l => l.startsWith('|') && !/^\|\s*-/.test(l))
  .map(l => l.slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim()))
  .filter(c => !['Scenario', 'The reader asks…', 'Shape'].includes(c[0]));

// The selector, block type and data attributes a backticked token names.
const names = token => [
  token.match(/^[a-z]+(\.[a-z-]+)?/)?.[0],
  token.match(/text\/[a-z]+/)?.[0],
  ...(token.match(/data-[a-z-]+/g) || []),
].filter(Boolean);

// A planned row carries "· planned P<n>", which keeps data-status="planned" from counting.
const PLANNED = /· planned P\d/;

// components.md writes most components as markup, so `ol.stepper` also counts when it shows up as class="stepper".
const documented = (corpus, name) => {
  if (corpus.includes(name)) return true;
  const [, tag, cls] = name.match(/^([a-z]+)\.([a-z-]+)$/) || [];
  return !!cls && new RegExp(`<${tag}[^>]*class="[^"]*\\b${cls}\\b`).test(corpus);
};

const ticks = text => [...text.matchAll(/`([^`]+)`/g)].map(m => m[1]);

test('the dictionary exists and is large', () => {
  assert.ok(existsSync(DICT), 'references/visualizations.md is missing');
  assert.ok(rows().length >= 250, `expected at least 250 scenarios, got ${rows().length}`);
});

test('every row has a scenario, a component and a reason', () => {
  for (const r of rows()) {
    assert.ok(r.length >= 3, `row has fewer than 3 cells: ${r.join(' | ')}`);
    assert.ok(r.every(c => c.length), `row has an empty cell: ${r.join(' | ')}`);
  }
});

test('a component the dictionary recommends today is documented', () => {
  const corpus = docs();
  const missing = [];
  for (const [scenario, use] of rows()) {
    // In a planned row, only the fallback after "today" must exist already.
    const now = PLANNED.test(use) ? use.split(/\btoday\b/)[1] ?? '' : use;
    for (const token of ticks(now)) for (const n of names(token)) if (!documented(corpus, n)) missing.push(`${scenario}: ${n}`);
  }
  assert.deepEqual(missing, []);
});

test('every planned row names its PR and a fallback for today', () => {
  for (const [scenario, use] of rows().filter(r => PLANNED.test(r[1]))) {
    assert.match(use, /· planned P[1-8]\b/, `${scenario}: planned rows name P1–P8`);
    assert.ok(ticks(use.split(/\btoday\b/)[1] ?? '').length, `${scenario}: planned rows name a component to use today`);
  }
});

test('SKILL.md points at the dictionary from the router and the references table', () => {
  const skill = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
  assert.ok((skill.match(/references\/visualizations\.md/g) || []).length >= 2);
});
