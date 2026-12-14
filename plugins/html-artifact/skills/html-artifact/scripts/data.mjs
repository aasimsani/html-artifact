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
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve as absolute } from 'node:path';
import { SECRET_FILE, outside } from './lint.mjs';
import { renderChart } from './chart.mjs';
import { esc, format, parseFormats, pick, renderTable, renderStats, rowObjects, note } from './render.mjs';
import { ENGINES, schemaSql, schemaRows, renderErd } from './schema.mjs';

// A param from a number input arrives as a number, and an unset chart selection as null.
const lit = s => (s === null ? 'NULL' : typeof s === 'number' ? String(s) : `'${String(s).replace(/'/g, "''")}'`);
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
  // The page re-reads a connector through the viewer's claude.ai account. The build has no such account,
  // so it renders a payload the author saved from the same tool.
  connector: (arg, root, tmp, spec) => {
    if (!spec.server || !spec.tool) throw new Error('a connector source needs server = <connector name> and tool = <tool name>');
    try { JSON.parse(spec.input || 'null'); } catch { throw new Error(`input must be JSON, such as {"team": "ENG"}, not ${spec.input}`); }
    if (!spec.sample) throw new Error("a connector source needs sample = <file>, a payload saved from the same tool, which the build renders until the viewer's connector answers");
    const rows = pick(JSON.parse(readFileSync(local(root, spec.sample), 'utf8')), spec.rows);
    if (!Array.isArray(rows)) throw new Error(`rows = ${spec.rows || '(empty)'} does not lead to a list in ${spec.sample}. Name the path to the records, such as rows = issues`);
    const file = join(tmp, `connector-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(file, JSON.stringify(rows));
    return view(file);
  },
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
function duckdb(sql, results = 2) {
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
  return JSON.parse(`[${out.trim().replace(/\]\s*\n\[/g, '],[')}]`).slice(-results);
}

// DuckDB prints DECIMAL and the wide integers as strings, so their columns turn back into numbers.
const NUMERIC = /^(DECIMAL|HUGEINT|UHUGEINT|UBIGINT)/;

// A snapshot lives inside the page, so a source that returns more rows than this fails until it aggregates.
const MAX_ROWS = 10000;

// `earlier` maps each source already run to the Parquet file that holds its result, so a query can name it.
// `vars` holds the param values, which DuckDB reads with getvariable(), so a value never becomes SQL.
export function runSource(spec, root, { tmp = mkdtempSync(join(tmpdir(), 'ha-src-')), earlier = {}, save, vars = {} } = {}) {
  const [kind, ...rest] = (spec.from || '').split(/\s+/);
  const max = Number(spec.max_rows) || MAX_ROWS;
  if (kind === 'schema') return readSchema(rest, root, tmp, spec);
  if (kind && !FROM[kind]) throw new Error(`from = ${kind} is not a source kind. Use ${Object.keys(FROM).join(', ')}`);
  const setup = kind ? FROM[kind](rest.join(' '), root, tmp, spec) : '';
  const views = Object.entries(earlier).map(([id, file]) => `CREATE TEMP VIEW ${id} AS SELECT * FROM ${lit(file)};`).join('\n');
  const sets = Object.entries(vars).map(([k, v]) => `SET VARIABLE ${k} = ${lit(v)};`).join('\n');
  const query = (spec.query || 'SELECT * FROM src').replace(PARAM, (_, k) => `getvariable('${k}')`);
  const copy = save ? `COPY __q TO ${lit(save)} (FORMAT parquet);` : '';
  // An expect line is a boolean over the result, usually an aggregate such as count(*) > 25.
  const expect = spec.expect ? `SELECT (${spec.expect.replace(PARAM, (_, k) => `getvariable('${k}')`)})::BOOLEAN AS ok FROM __q;` : '';
  const out = duckdb(`${sets}\n${setup}\n${views}\nCREATE TEMP VIEW __q AS ${query};\n${copy}\n${expect}\nSELECT column_name, column_type FROM (DESCRIBE __q);\nSELECT * FROM __q LIMIT ${max + 1};`, expect ? 3 : 2);
  const [described, rows] = out.slice(-2);
  const failed = expect && !out[0].every(r => r.ok === true);
  if (rows.length > max) throw new Error(`the query returned more than ${max} rows, which is too many to embed. Aggregate in the query, or raise the cap with max_rows = N`);
  const columns = described.map(d => ({ name: d.column_name, type: d.column_type }));
  const fix = columns.map(c => NUMERIC.test(c.type));
  return { failed, columns, rows: rows.map(r => columns.map((c, i) => (fix[i] && r[c.name] !== null ? Number(r[c.name]) : r[c.name]))) };
}

// from = schema <engine> <file or env:NAME> reads the database's tables and keys, one row per column, so a
// div.erd can draw them. A later query can't read this source, because the build saves no rows for it.
function readSchema([engine, ...arg], root, tmp, spec) {
  if (!ENGINES.includes(engine)) throw new Error(`from = schema ${engine ?? ''} names no engine. Use ${ENGINES.join(', ')}`);
  const [columns, keys] = duckdb(`${FROM[engine](arg.join(' '), root, tmp, spec)}\n${schemaSql(engine)}`);
  return { failed: false, ...schemaRows(columns, keys, spec) };
}

// DuckDB's first error line names the problem. A missing community extension gets the fallback that works.
export const explain = (e, spec) => {
  const line = String(e.stderr || e.message).split('\n').find(l => l.trim()) || String(e);
  if (/^mongo\b/.test(spec.from || '') && /extension/i.test(line)) {
    return 'this DuckDB has no mongo extension. Read the collection with from = run and a script that prints JSON';
  }
  return line.trim();
};

// Each binder returns the block's new inner HTML from its snapshot.
const BIND = {
  table: (snap, fmt) => renderTable(snap, fmt),
  dl: (snap, fmt) => renderStats(snap, fmt),
  // A figure.chart gets its SVG ahead of the caption, and the caption names the picture.
  // data-events names a second source, whose rows become event markers.
  figure: (snap, fmt, body, open, problems, snaps) => {
    const a = name => open.match(new RegExp(`\\sdata-${name}="([^"]*)"`))?.[1];
    const caption = body.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/)?.[1].replace(/<[^>]+>/g, '').trim();
    const events = a('events') && snaps[a('events')];
    if (a('events') && !events) problems.push(`data-events="${a('events')}" names no source. Declare <script type="text/source" data-id="${a('events')}"> before it`);
    const drawn = renderChart(snap, { mark: a('mark'), x: a('x'), y: a('y'), series: a('series'), formats: fmt, caption,
      refs: a('refs'), bands: a('bands'), dashed: a('dashed'), value: a('value'), events });
    problems.push(...drawn.problems);
    return (drawn.svg || '') + body;
  },
  // A div.erd gets one table.entity per table of a from = schema source.
  div: (snap, fmt, body, open, problems) => /class="[^"]*\berd\b/.test(open) ? renderErd(snap, problems) + body : `<script type="application/json">${JSON.stringify(rowObjects(snap)).replace(/</g, '\\u003c')}</script>${body}`,
};
const formats = open => parseFormats(open.match(/\sdata-format="([^"]*)"/)?.[1]);

function bindBlocks(html, snaps, problems) {
  return html.replace(/(<(table|dl|div|figure)\b[^>]*\sdata-source="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g, (whole, open, tag, id, body, close) => {
    const snap = snaps[id];
    if (!snap) { problems.push(`data-source="${id}" names no source. Declare <script type="text/source" data-id="${id}"> before it`); return whole; }
    return `${open}${BIND[tag](snap, formats(open), body, open, problems, snaps)}${close}\n${note(snap, snap.default)}`;
  });
}

// <data data-bind="kpis.Revenue" data-format="$,.0f"></data> shows one value from the source's first row.
function bindValues(html, snaps, problems) {
  return html.replace(/<data\b([^>]*)\sdata-bind="([^".]+)\.([^"]+)"([^>]*)>[\s\S]*?<\/data>/g, (whole, pre, id, col, post) => {
    const snap = snaps[id];
    if (!snap) { problems.push(`data-bind="${id}.${col}" names no source. Declare <script type="text/source" data-id="${id}"> before it`); return whole; }
    const i = snap.columns.findIndex(c => c.name === col);
    if (i < 0) { problems.push(`data-bind="${id}.${col}": the source "${id}" has no column "${col}"`); return whole; }
    const open = `<data${pre} data-bind="${id}.${col}"${post.replace(/\svalue="[^"]*"/, '')}`;
    const v = snap.rows[0]?.[i];
    return `${open} value="${esc(v)}">${esc(format(v, open.match(/\sdata-format="([^"]*)"/)?.[1]))}</data>`;
  });
}

// Run every source, then fill every block that names one.
export function bindData(html, root, problems, sources) {
  const snaps = {};
  html = runSources(html, root, problems, sources, snaps);
  return bindValues(bindBlocks(html, snaps, problems), snaps, problems);
}

// Every input a $param can read: a div.ask's options, a select's options, or a radio group. The default is
// the ask's data-default, the selected option or the checked radio, else the first value.
const DECODE = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decode = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => DECODE[e]);
const attr = (tag, name) => { const v = tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]; return v === undefined ? undefined : decode(v); };

export function paramDomains(html) {
  const out = {};
  for (const [, open, body] of html.matchAll(/(<div\b[^>]*class="[^"]*\bask\b[^"]*"[^>]*>)([\s\S]*?)<\/div>/g)) {
    const values = [...body.matchAll(/<input\b[^>]*type="?radio[^>]*>/g)].map(([t]) => attr(t, 'value'));
    out[attr(open, 'data-id')] = { values, def: attr(open, 'data-default') ?? values[0] };
  }
  for (const [, open, body] of html.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
    const opts = [...body.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g)].map(([, a, t]) => ({ v: attr(a, 'value') ?? decode(t.trim()), sel: /\sselected\b/.test(a) }));
    const name = attr(open, 'name');
    if (name && !out[name]) out[name] = { values: opts.map(o => o.v), def: (opts.find(o => o.sel) ?? opts[0])?.v };
  }
  const radios = {};
  for (const [t] of html.matchAll(/<input\b[^>]*type="radio"[^>]*>/g)) {
    const name = attr(t, 'name');
    if (!name || out[name]) continue;
    (radios[name] ??= []).push({ v: attr(t, 'value'), on: /\schecked\b/.test(t) });
  }
  for (const [name, rs] of Object.entries(radios)) out[name] = { values: rs.map(r => r.v), def: (rs.find(r => r.on) ?? rs[0]).v };
  // A number, range or text input, or a chart a reader clicks, has open values. Only a refresh = page
  // source can read one, because the build can't run every value.
  for (const [t] of html.matchAll(/<input\b(?![^>]*type="(?:radio|checkbox)")[^>]*>/g)) {
    const name = attr(t, 'name');
    if (!name || out[name]) continue;
    const v = attr(t, 'value') ?? '';
    out[name] = { open: true, def: /type="(?:number|range)"/.test(t) ? (v === '' ? null : Number(v)) : v };
  }
  for (const [, name] of html.matchAll(/<figure\b[^>]*\sdata-select="([^"]+)"/g)) out[name] ??= { open: true, def: null };
  return out;
}

const PARAM = /\$([A-Za-z_]\w*)/g;
const MAX_VARIANTS = 64;
// An unset value stays out of the key, so the provenance line shows only the answers that filter.
const keyOf = (params, combo) => params.filter(p => combo[p] !== null && combo[p] !== undefined).map(p => `${p}=${combo[p]}`).join('&');
// Every combination of the params' values, as objects.
const combos = (params, domains) => params.reduce((acc, p) => acc.flatMap(c => (domains[p].open ? [domains[p].def] : domains[p].values).map(v => ({ ...c, [p]: v }))), [{}]);

const SOURCE = /<script type="text\/source" data-id="([^"]+)"[^>]*>([\s\S]*?)<\/script>/g;

// Every source in page order, with the earlier sources its query names and the params it reads,
// its own $params and those of the sources it reads.
export function sourcesOf(html) {
  const list = [];
  for (const [, id, text] of html.matchAll(SOURCE)) {
    const spec = parseSource(text);
    const upstream = list.filter(s => new RegExp(`\\b${s.id}\\b`).test(spec.query || ''));
    const params = [...new Set([...(spec.query || '').matchAll(PARAM)].map(m => m[1]).concat(upstream.flatMap(s => s.params)))];
    list.push({ id, spec, upstream: upstream.map(s => s.id), params });
  }
  return list;
}

export function runSources(html, root, problems, sources, snaps = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'ha-src-'));
  const domains = paramDomains(html);
  // earlier[id] = { params, files: { variantKey: parquetPath } }, so a later query reads the matching variant.
  const earlier = {};
  const info = sourcesOf(html);
  let n = 0;
  return html.replace(SOURCE, (whole, id) => {
    const fail = why => { problems.push(`source "${id}": ${why}`); return ''; };
    const { spec, params, upstream } = info[n++];
    // The id becomes a table name in later queries, so it must be a plain SQL identifier.
    if (!/^[A-Za-z_]\w*$/.test(id)) return fail('a data-id must be letters, digits and underscores, starting with a letter');
    const missing = params.find(p => !domains[p]);
    if (missing) return fail(`$${missing} has no input named ${missing}. Add a div.ask with data-id="${missing}", a select or a radio group`);
    const page = spec.refresh === 'page';
    const connector = spec.from === 'connector';
    if (connector && params.length) return fail("a connector source can't read $params. Filter in a later refresh = page source");
    const reads = info.find(s => s !== info[n - 1] && upstream.includes(s.id) && s.spec.from === 'connector');
    if (reads && !page) return fail(`it reads the connector source "${reads.id}", so it must re-run in the page when the connector answers. Mark it refresh = page`);
    if (page && spec.from) return fail("refresh = page reads only earlier sources, because a page can't reach files or databases. Read the data in an earlier source and drop the from line");
    const open = params.find(p => domains[p].open);
    if (open && !page) return fail(`$${open} comes from an input with open values, so the build can't run every answer. Mark the source refresh = page`);
    const all = combos(params, domains);
    if (all.length > MAX_VARIANTS) return fail(`its params make ${all.length} variants, more than ${MAX_VARIANTS}. Give the inputs fewer values`);

    const variants = {}, files = {};
    let result;
    for (const [i, combo] of all.entries()) {
      const key = keyOf(params, combo);
      // Only the sources this query names become views, and each takes the variant for these answers.
      const views = Object.fromEntries(upstream.filter(e => earlier[e]).map(e => [e, earlier[e].files[keyOf(earlier[e].params, combo)]]));
      files[key] = join(tmp, `${id}-${i}.parquet`);
      try { result = runSource(spec, root, { tmp, earlier: views, save: files[key], vars: combo }); } catch (e) {
        return fail(`${explain(e, spec)}${params.length ? ` (with ${key})` : ''}`);
      }
      // A failed expect keeps the snapshot, so the blocks still render and the reader sees what failed.
      if (result.failed) problems.push(`source "${id}": expect ${spec.expect} failed${params.length ? ` (with ${key})` : ''}`);
      variants[key] = result.rows;
    }
    earlier[id] = { params, files };
    const def = keyOf(params, Object.fromEntries(params.map(p => [p, domains[p].def])));
    const snap = { id, from: spec.from, query: spec.query, refresh: spec.refresh || 'build', asof: new Date().toISOString(), columns: result.columns, rows: variants[def] };
    if (params.length) Object.assign(snap, { params, default: def, variants });
    if (page) snap.reads = upstream;
    if (connector) snap.connector = { server: spec.server, tool: spec.tool, input: JSON.parse(spec.input || 'null'), rows: spec.rows || '' };
    sources.push({ id, rows: snap.rows.length, from: spec.from, ...(connector && { server: spec.server, tool: spec.tool }) });
    snaps[id] = snap;
    // A snapshot with variants or a server behind it needs the page runtime, which data-live tells the build to inline.
    const live = params.length || spec.refresh === 'serve' || page || connector;
    return `<script type="application/json" data-snapshot="${id}"${live ? ' data-live' : ''}>${JSON.stringify(snap).replace(/</g, '\\u003c')}</script>`;
  });
}
