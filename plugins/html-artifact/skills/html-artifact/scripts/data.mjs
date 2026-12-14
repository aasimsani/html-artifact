// Run a page's data sources at build time and embed each result as a JSON snapshot.
//
//   <script type="text/source" data-id="orders">
//   from  = file data/orders.csv
//   query = select region, sum(revenue) as revenue from src group by 1
//   </script>
//
// becomes <script type="application/json" data-snapshot="orders">{columns, rows, …}</script>.
// The DuckDB CLI runs every query, because the plugin ships no package.json and so can't
// depend on a native Node module.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve as absolute } from 'node:path';
import { SECRET_FILE, outside } from './lint.mjs';
import { renderChart } from './chart.mjs';

const lit = s => `'${String(s).replace(/'/g, "''")}'`;
const view = from => `CREATE VIEW src AS SELECT * FROM ${lit(from)};`;
const attach = (path, type) => `ATTACH ${lit(path)} AS src (${type ? `TYPE ${type}, ` : ''}READ_ONLY); USE src;`;
// A file or script must sit under the root, and a symlink inside the root can still point outside it.
function local(root, arg) {
  const file = absolute(root, arg);
  if (outside(root, file) || (existsSync(file) && outside(realpathSync(root), realpathSync(file)))) throw new Error(`${arg} is outside --root, so the build will not read it`);
  if (SECRET_FILE.test(arg)) throw new Error(`${arg} looks like a secrets file, so the build will not read it`);
  return file;
}
const RUNNER = { '.py': 'python3', '.js': process.execPath, '.mjs': process.execPath, '.sh': 'bash' };

// A script's stdout is JSON when it starts with [ or {, Parquet when it starts with PAR1, and CSV otherwise.
function runScript(path, root, tmp) {
  const runner = RUNNER[extname(path)];
  const out = execFileSync(runner || path, runner ? [path] : [], { cwd: root, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  const head = out.subarray(0, 4).toString().trimStart();
  const file = join(tmp, `run-${Date.now()}-${Math.random().toString(36).slice(2)}${head.startsWith('PAR1') ? '.parquet' : /^[[{]/.test(head) ? '.json' : '.csv'}`);
  writeFileSync(file, out);
  return file;
}

// A connection string comes only from the environment, so the page never holds credentials.
const conn = arg => {
  const name = arg.match(/^env:(\w+)$/)?.[1];
  if (!name) throw new Error(`write the connection as env:NAME, not "${arg}", so the page never holds credentials`);
  if (!process.env[name]) throw new Error(`the environment variable ${name} is not set`);
  return process.env[name];
};

// Each `from` kind becomes SQL that defines src: a view over a file, or an attached database.
const FROM = {
  postgres: arg => attach(conn(arg), 'postgres'),
  mysql: arg => attach(conn(arg), 'mysql'),
  mongo: arg => {
    const [c, ns = ''] = arg.split(/\s+/);
    const [db, coll] = ns.split('.');
    return `INSTALL mongo FROM community; LOAD mongo; CREATE VIEW src AS SELECT * FROM mongo_scan(${lit(conn(c))}, ${lit(db)}, ${lit(coll)});`;
  },
  file: (arg, root) => view(local(root, arg)),
  url: arg => {
    if (!/^https?:\/\//.test(arg)) throw new Error(`url sources must use http or https, not "${arg}"`);
    return view(arg);
  },
  run: (arg, root, tmp) => view(runScript(local(root, arg), root, tmp)),
  sqlite: (arg, root) => attach(local(root, arg), 'sqlite'),
  duckdb: (arg, root) => attach(local(root, arg)),
};

export function parseSource(text) {
  const spec = {};
  let key = null;
  for (const line of text.split('\n')) {
    const m = line.match(/^(\w+)\s*=\s*(.*)$/);
    if (m) { key = m[1]; spec[key] = m[2].trim(); } else if (key && line.trim()) spec[key] += `\n${line.trim()}`;
  }
  return spec;
}

// The CLI prints one JSON array per statement that returns rows, so the last two are DESCRIBE and the rows.
function duckdb(sql) {
  const env = { ...process.env };
  // DuckDB 2 switches to a different output format when either variable says an agent runs it.
  delete env.AI_AGENT;
  delete env.CLAUDECODE;
  let out;
  try {
    out = execFileSync(process.env.DUCKDB_BIN || 'duckdb', ['-json', '-c', sql], { env, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('the DuckDB CLI is not installed. Run brew install duckdb, or see duckdb.org/install, or set DUCKDB_BIN');
    throw e;
  }
  return JSON.parse(`[${out.trim().replace(/\]\s*\n\[/g, '],[')}]`).slice(-2);
}

// DuckDB prints DECIMAL and the wide integers as strings, so their columns turn back into numbers.
const NUMERIC = /^(DECIMAL|HUGEINT|UHUGEINT|UBIGINT)/;

// A snapshot lives inside the page, so a source that returns more rows than this fails until it aggregates.
const MAX_ROWS = 10000;

// `earlier` maps each source already run to the Parquet file that holds its result, so a query can name it.
export function runSource(spec, root, { tmp = mkdtempSync(join(tmpdir(), 'ha-src-')), earlier = {}, save } = {}) {
  const [kind, ...rest] = (spec.from || '').split(/\s+/);
  const max = Number(spec.max_rows) || MAX_ROWS;
  if (kind && !FROM[kind]) throw new Error(`from = ${kind} is not a source kind. Use ${Object.keys(FROM).join(', ')}`);
  const setup = kind ? FROM[kind](rest.join(' '), root, tmp) : '';
  const views = Object.entries(earlier).map(([id, file]) => `CREATE TEMP VIEW ${id} AS SELECT * FROM ${lit(file)};`).join('\n');
  const copy = save ? `COPY __q TO ${lit(save)} (FORMAT parquet);` : '';
  const [described, rows] = duckdb(`${setup}\n${views}\nCREATE TEMP VIEW __q AS ${spec.query || 'SELECT * FROM src'};\n${copy}\nSELECT column_name, column_type FROM (DESCRIBE __q);\nSELECT * FROM __q LIMIT ${max + 1};`);
  if (rows.length > max) throw new Error(`the query returned more than ${max} rows, which is too many to embed. Aggregate in the query, or raise the cap with max_rows = N`);
  const columns = described.map(d => ({ name: d.column_name, type: d.column_type }));
  const fix = columns.map(c => NUMERIC.test(c.type));
  return { columns, rows: rows.map(r => columns.map((c, i) => (fix[i] && r[c.name] !== null ? Number(r[c.name]) : r[c.name]))) };
}

// DuckDB's first error line names the problem. A missing community extension gets the fallback that works.
const explain = (e, spec) => {
  const line = String(e.stderr || e.message).split('\n').find(l => l.trim()) || String(e);
  if (/^mongo\b/.test(spec.from || '') && /extension/i.test(line)) {
    return 'this DuckDB has no mongo extension. Read the collection with from = run and a script that prints JSON';
  }
  return line.trim();
};

export const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NUMBER_TYPE = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|DOUBLE|REAL|DECIMAL|NUMERIC)/;

// A small d3-style number format: an optional prefix, "," for grouping, ".N" for decimals, "%" to
// multiply by 100, and an optional suffix. "$,.0f" gives $12,598 and ".1%" gives 12.5%.
export function format(v, fmt) {
  if (typeof v !== 'number' || !fmt) return v === null || v === undefined ? '' : String(v);
  const [, pre, group, digits, kind, post] = fmt.match(/^([^,.%\d]*)(,?)(?:\.(\d+))?([f%]?)(.*)$/);
  const n = (kind === '%' ? v * 100 : v).toLocaleString('en-US', {
    useGrouping: !!group, minimumFractionDigits: digits ? +digits : 0, maximumFractionDigits: digits ? +digits : 20,
  });
  return `${pre}${n}${kind === '%' ? '%' : ''}${post}`;
}

// data-format="revenue:$,.0f; share:.1%" maps column names to formats.
const formats = open => Object.fromEntries((open.match(/\sdata-format="([^"]*)"/)?.[1] || '').split(';')
  .map(f => f.split(/:(.*)/s).map(x => x.trim())).filter(([k, v]) => k && v));

// Each binder returns the block's new inner HTML from its snapshot.
const BIND = {
  table: (snap, fmt) => {
    const num = snap.columns.map(c => NUMBER_TYPE.test(c.type));
    const th = snap.columns.map((c, i) => `<th${num[i] ? ' class="num"' : ''}>${esc(c.name)}</th>`).join('');
    const tr = snap.rows.map(r => `<tr>${r.map((v, i) => `<td${num[i] ? ' class="num"' : ''}>${esc(format(v, fmt[snap.columns[i].name]))}</td>`).join('')}</tr>`).join('');
    return `<thead><tr>${th}</tr></thead><tbody>${tr}</tbody>`;
  },
  // A stats list shows the first row, one stat per column, so the query names each stat with its alias.
  dl: (snap, fmt) => snap.columns.map((c, i) => `<div><dt>${esc(c.name)}</dt><dd>${esc(format(snap.rows[0]?.[i], fmt[c.name]))}</dd></div>`).join(''),
  // A figure.chart gets its SVG ahead of the caption, and the caption names the picture.
  figure: (snap, fmt, body, open, problems) => {
    const a = name => open.match(new RegExp(`\\sdata-${name}="([^"]*)"`))?.[1];
    const caption = body.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/)?.[1].replace(/<[^>]+>/g, '').trim();
    const drawn = renderChart(snap, { mark: a('mark'), x: a('x'), y: a('y'), series: a('series'), formats: fmt, caption });
    problems.push(...drawn.problems);
    return (drawn.svg || '') + body;
  },
  div: (snap, fmt, body) => `<script type="application/json">${JSON.stringify(snap.rows.map(r => Object.fromEntries(snap.columns.map((c, i) => [c.name, r[i]])))).replace(/</g, '\\u003c')}</script>${body}`,
};

const asof = iso => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
const note = snap => `<details class="source-note"><summary>${esc(snap.id)} · ${snap.rows.length} rows · as of ${asof(snap.asof)}</summary>`
  + `<pre><code class="language-sql">${esc(snap.query || `select * from ${snap.id}`)}</code></pre></details>`;

function bindBlocks(html, snaps, problems) {
  return html.replace(/(<(table|dl|div|figure)\b[^>]*\sdata-source="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g, (whole, open, tag, id, body, close) => {
    const snap = snaps[id];
    if (!snap) { problems.push(`data-source="${id}" names no source. Declare <script type="text/source" data-id="${id}"> before it`); return whole; }
    return `${open}${BIND[tag](snap, formats(open), body, open, problems)}${close}\n${note(snap)}`;
  });
}

// Run every source, then fill every block that names one.
export function bindData(html, root, problems, sources) {
  const snaps = {};
  html = runSources(html, root, problems, sources, snaps);
  return bindBlocks(html, snaps, problems);
}

export function runSources(html, root, problems, sources, snaps = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'ha-src-'));
  const earlier = {};
  return html.replace(/<script type="text\/source" data-id="([^"]+)"[^>]*>([\s\S]*?)<\/script>/g, (whole, id, text) => {
    // The id becomes a table name in later queries, so it must be a plain SQL identifier.
    if (!/^[A-Za-z_]\w*$/.test(id)) { problems.push(`source "${id}": a data-id must be letters, digits and underscores, starting with a letter`); return ''; }
    const spec = parseSource(text);
    const save = join(tmp, `${id}.parquet`);
    let result;
    try { result = runSource(spec, root, { tmp, earlier, save }); } catch (e) {
      problems.push(`source "${id}": ${explain(e, spec)}`);
      return '';
    }
    earlier[id] = save;
    const snap = { id, from: spec.from, query: spec.query, refresh: spec.refresh || 'build', asof: new Date().toISOString(), ...result };
    sources.push({ id, rows: result.rows.length, from: spec.from });
    snaps[id] = snap;
    return `<script type="application/json" data-snapshot="${id}">${JSON.stringify(snap).replace(/</g, '\\u003c')}</script>`;
  });
}
