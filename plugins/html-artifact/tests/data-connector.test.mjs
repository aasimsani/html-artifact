// from = connector: the build renders a saved payload, and a page published as a claude.ai artifact
// re-reads the tool through the viewer's own connector with claude.use("mcp"). The tests stub window.claude.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc } from './helpers.mjs';

const BUILD = new URL('../skills/html-artifact/scripts/build.mjs', import.meta.url).pathname;
const SAMPLE = { issues: [{ state: 'Todo', points: 3 }, { state: 'Todo', points: 2 }, { state: 'Done', points: 5 }] };
const FRESH = { issues: [{ state: 'Todo', points: 1 }, { state: 'Done', points: 8 }, { state: 'Done', points: 2 }, { state: 'Review', points: 4 }] };
const SOURCE = (extra = '') => `<script type="text/source" data-id="issues">
from   = connector
server = Linear
tool   = list_issues
input  = {"team": "ENG"}
rows   = issues
query  = select state, sum(points) as points from src group by 1 order by 1
${extra}</script>
<table data-source="issues"></table>`;

let root, browser;
before(async () => {
  root = mkdtempSync(join(tmpdir(), 'ha-conn-'));
  writeFileSync(join(root, 'issues.json'), JSON.stringify(SAMPLE));
  browser = await launch();
});
after(() => browser.close());

// The stub hands every watchTool call the event in window.__event, and records what the page asked for.
const stub = event => `<script>window.__event = ${JSON.stringify(event)};
window.claude = { use: async name => name !== 'mcp' ? null : { watchTool(server, tool, input, handler) {
  window.__watched = { server, tool, input }; setTimeout(() => handler(window.__event), 50); return () => {}; } } };</script>`;
const page = (head = '') => {
  const file = join(root, `p${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(file, build(doc(SOURCE('sample = issues.json\n'), head), { root }));
  return pathToFileURL(file).href;
};
const STATE = `(() => ({
  rows: [...document.querySelectorAll('table[data-source] tbody tr')].map(r => [...r.cells].map(c => c.textContent).join(' ')),
  note: document.querySelector('[data-note="issues"] summary').textContent,
  why: document.querySelector('[data-note="issues"] summary').title,
  watched: window.__watched ?? null,
}))()`;
const until = async (p, expr, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 200))) if (await p.eval(expr)) return;
  throw new Error(`timed out waiting for ${expr}`);
};

test('the build renders the saved sample and prints the capabilities the page must declare', () => {
  writeFileSync(join(root, 'report.src.html'), doc(SOURCE('sample = issues.json\n')));
  const out = execFileSync(process.execPath, [BUILD, 'report.src.html'], { cwd: root, encoding: 'utf8' });
  assert.match(out, /capabilities: \{"mcp":\{"servers":\[\{"server":"Linear","tools":\["list_issues"\]\}\]\}\}/);
  const html = build(doc(SOURCE('sample = issues.json\n')), { root });
  assert.match(html, /<td>Done<\/td><td class="num">5<\/td>/);
  assert.match(html, /data-snapshot="issues" data-live/);
});

test('a connector source needs a server, a tool and a sample, and its input must be JSON', () => {
  const problems = body => { const p = []; build(doc(body), { root, problems: p }); return p.join('\n'); };
  assert.match(problems(SOURCE()), /source "issues": a connector source needs sample = <file>/);
  assert.match(problems(SOURCE('sample = issues.json\n').replace('tool   = list_issues\n', '')), /needs server = <connector name> and tool = <tool name>/);
  assert.match(problems(SOURCE('sample = issues.json\n').replace('{"team": "ENG"}', '{team}')), /input must be JSON/);
  assert.match(problems(SOURCE('sample = issues.json\n').replace('rows   = issues', 'rows   = nope')), /rows = nope does not lead to a list/);
  const later = '<script type="text/source" data-id="todo">\nquery = select * from issues where state = \'Todo\'\n</script>';
  assert.match(problems(SOURCE('sample = issues.json\n') + later), /source "todo": it reads the connector source "issues".*refresh = page/);
  assert.doesNotMatch(problems(SOURCE('sample = issues.json\n') + later.replace('</script>', 'refresh = page\n</script>')), /todo/);
});

test('on a published page the viewer connector replaces the sample rows', async () => {
  const p = await browser.open(page(stub({ type: 'data', result: { payload: FRESH, cache: { storedAt: Date.parse('2026-12-01T09:30:00Z'), revalidating: false } } })));
  await until(p, `/· live/.test(document.querySelector('[data-note="issues"] summary').textContent)`);
  const s = await p.eval(STATE);
  await p.close();
  assert.deepEqual(s.watched, { server: 'Linear', tool: 'list_issues', input: { team: 'ENG' } });
  assert.deepEqual(s.rows, ['Done 10', 'Review 4', 'Todo 1']);
  assert.match(s.note, /issues · 3 rows · live · as of 2026-12-01 09:30 UTC/);
});

test('a connector that needs signing in again leaves the sample and says how to fix it', async () => {
  const p = await browser.open(page(stub({ type: 'error', error: { code: 'needs_reauth', server: 'Linear', message: 'expired' } })));
  await until(p, `/stale/.test(document.querySelector('[data-note="issues"] summary').textContent)`, 5000);
  const s = await p.eval(STATE);
  await p.close();
  assert.deepEqual(s.rows, ['Done 5', 'Todo 5']);
  assert.match(s.why, /Reconnect Linear in claude\.ai Settings → Connectors/);
});

test('opened outside Claude, the page keeps the sample and says where the live rows come from', async () => {
  const p = await browser.open(page());
  await until(p, `/stale/.test(document.querySelector('[data-note="issues"] summary').textContent)`, 5000);
  const s = await p.eval(STATE);
  await p.close();
  assert.match(s.why, /Open the published page in Claude/);
});

test('a connector page passes verify in both themes at both widths', async () => {
  const file = join(root, 'verify.html');
  writeFileSync(file, build(doc(SOURCE('sample = issues.json\n')), { root }));
  const [r] = await verify([file]);
  assert.deepEqual(r.problems, []);
});
