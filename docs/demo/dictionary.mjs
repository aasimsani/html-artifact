// Writes dictionary.src.html and data/dictionary.csv from the skill's scenario dictionary, so the demo page
// stays in step with references/visualizations.md. Run it from the repo root, then build the page:
//   node docs/demo/dictionary.mjs
//   node plugins/html-artifact/skills/html-artifact/scripts/build.mjs docs/demo/dictionary.src.html --root docs/demo --verify
import { readFileSync, writeFileSync } from 'node:fs';

const here = path => new URL(path, import.meta.url).pathname;
const md = readFileSync(here('../../plugins/html-artifact/skills/html-artifact/references/visualizations.md'), 'utf8');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
const part = name => md.split(/^## /m).find(p => p.startsWith(name));
const cells = line => line.slice(2, -2).split(' | ');
const body = name => part(name).split('\n').filter(l => l.startsWith('| ') && !/^\|[-| ]+\|$/.test(l)).slice(1);
const table = name => body(name).map(l => `<tr>${cells(l).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('\n');

// Every domain table becomes CSV rows with the domain as the first column, so the explorer can facet on it.
const SKIP = ['Scenario', 'How to read', 'Grokkable patterns', 'Ten rules', 'Common mistakes'];
const domains = md.split(/^## /m).slice(1).filter(p => !SKIP.some(s => p.startsWith(s)));
const rows = domains.flatMap(p => { const name = p.split('\n')[0]; return body(name).map(l => [name, ...cells(l).map(c => c.replace(/`/g, ''))]); });
const q = s => `"${s.replace(/"/g, '""')}"`;
writeFileSync(here('data/dictionary.csv'), `Domain,Scenario,Use,Why\n${rows.map(r => r.slice(0, 4).map(q).join(',')).join('\n')}\n`);

const rules = part('Ten rules').split('\n').filter(l => /^\d+\./.test(l)).map(l => `    <li>${inline(l.replace(/^\d+\.\s*/, ''))}</li>`).join('\n');
const total = (md.match(/^\| (?!-)/gm) || []).length - md.split(/^## /m).filter(p => /^\| /m.test(p)).length;
writeFileSync(here('dictionary.src.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="artifact-id" content="demo-dictionary">
<title>Scenario to visualization dictionary — demo</title>
</head>
<body>
<header class="masthead">
  <p class="eyebrow">Demo · references/visualizations.md</p>
  <h1>${total} scenarios each map to one component and one reason.</h1>
  <p class="lede">The skill reads this dictionary when the router has no row for the information. Every component a row recommends is documented, and a test fails when one isn't.</p>
</header>
<div class="page"><nav class="toc"></nav><main>
<script type="text/source" data-id="dict">
from  = file data/dictionary.csv
query = select * from src
</script>
<section id="patterns">
  <p class="eyebrow">01 · Grokkable patterns</p>
  <h2>Most scenarios reduce to ${body('Grokkable patterns').length} questions, and the form follows the question.</h2>
  <p>The reader's question picks the picture, never the data's source. A comparison wants bars on a shared baseline, a change over time wants a line, and a path through a system wants a diagram.</p>
  <table data-sortable><thead><tr><th>The reader asks…</th><th>Use</th><th>Why</th></tr></thead><tbody>
${table('Grokkable patterns')}
  </tbody></table>
</section>
<section id="rules">
  <p class="eyebrow">02 · Ten rules</p>
  <h2>Ten rules make any visual grokkable.</h2>
  <ol>
${rules}
  </ol>
</section>
<section id="domains">
  <p class="eyebrow">03 · Every domain</p>
  <h2>${domains.length} domain tables cover data, infrastructure, code, incidents, product and strategy.</h2>
  <div class="explorer" data-source="dict" data-facets="Domain"></div>
</section>
<section id="mistakes">
  <p class="eyebrow">04 · Common mistakes</p>
  <h2>The common mistakes table names the better form for each one.</h2>
  <table><thead><tr><th>Mistake</th><th>Use instead</th><th>Why</th></tr></thead><tbody>
${table('Common mistakes')}
  </tbody></table>
</section>
</main></div>
</body>
</html>
`);
console.log(`${rows.length} domain rows from ${domains.length} domains, ${total} rows in all`);
