// Read a database's tables, keys and enums, and draw them as div.erd markup.
//
//   <script type="text/source" data-id="shop">
//   from    = schema sqlite data/shop.sqlite
//   tables  = customers, orders
//   columns = keys
//   </script>
//   <div class="erd" data-source="shop"></div>
//
// The source attaches the database as src, as every other source does, and runs two queries. The first lists
// the columns. The second lists keys, one row per column of each constraint, as
// { kind: PK | FK | UK | IX | ENUM, name, tbl, col, seq, ref_table, ref_col }.
import { esc } from './render.mjs';

const COLUMNS = `SELECT table_name AS tbl, column_name AS col, data_type AS type, is_nullable AS nullable
FROM duckdb_columns() WHERE database_name = 'src' AND table_name NOT LIKE 'sqlite_%' ORDER BY table_name, column_index;`;

// DuckDB's postgres and mysql scanners drop FKs from their catalogs, so those engines ask the server directly.
// shortcut: the postgres and mysql queries are untested against a live server. Test them when one is at hand.
const KEYS = {
  sqlite: `SELECT * FROM sqlite_query('src', $$
SELECT 'PK' AS kind, 'pk' AS name, m.name AS tbl, c.name AS col, c.pk AS seq, NULL AS ref_table, NULL AS ref_col
FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND c.pk > 0
UNION ALL SELECT 'FK', 'fk' || f.id, m.name, f."from", f.seq + 1, f."table", f."to"
FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table'
UNION ALL SELECT CASE WHEN il."unique" THEN 'UK' ELSE 'IX' END, il.name, m.name, ii.name, ii.seqno + 1, NULL, NULL
FROM sqlite_master m JOIN pragma_index_list(m.name) il JOIN pragma_index_info(il.name) ii WHERE m.type = 'table' AND il.origin <> 'pk' $$);`,
  duckdb: `SELECT CASE constraint_type WHEN 'PRIMARY KEY' THEN 'PK' WHEN 'FOREIGN KEY' THEN 'FK' ELSE 'UK' END AS kind, constraint_name AS name,
  table_name AS tbl, unnest(constraint_column_names) AS col, generate_subscripts(constraint_column_names, 1) AS seq,
  referenced_table AS ref_table, unnest(referenced_column_names) AS ref_col
FROM duckdb_constraints() WHERE database_name = 'src' AND constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')
UNION ALL SELECT CASE WHEN is_unique THEN 'UK' ELSE 'IX' END, index_name, table_name, unnest(string_split(trim(expressions, '[]'), ', ')), NULL, NULL, NULL
FROM duckdb_indexes() WHERE database_name = 'src';`,
  postgres: `SELECT * FROM postgres_query('src', $$
SELECT CASE con.contype WHEN 'p' THEN 'PK' WHEN 'f' THEN 'FK' ELSE 'UK' END AS kind, con.conname AS name, cl.relname AS tbl,
  a.attname AS col, k.ord AS seq, rcl.relname AS ref_table, ra.attname AS ref_col
FROM pg_constraint con JOIN pg_class cl ON cl.oid = con.conrelid
CROSS JOIN LATERAL unnest(con.conkey, coalesce(con.confkey, con.conkey)) WITH ORDINALITY k(att, ratt, ord)
JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.att
LEFT JOIN pg_class rcl ON rcl.oid = con.confrelid
LEFT JOIN pg_attribute ra ON ra.attrelid = con.confrelid AND ra.attnum = k.ratt
WHERE con.contype IN ('p', 'f', 'u') AND cl.relnamespace = 'public'::regnamespace
UNION ALL SELECT 'IX', ic.relname, cl.relname, a.attname, k.ord, NULL, NULL
FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_class cl ON cl.oid = i.indrelid
CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY k(att, ord)
JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.att
WHERE NOT i.indisunique AND cl.relnamespace = 'public'::regnamespace $$);`,
  mysql: `SELECT * FROM mysql_query('src', 'SELECT CASE WHEN k.CONSTRAINT_NAME = ''PRIMARY'' THEN ''PK'' WHEN k.REFERENCED_TABLE_NAME IS NOT NULL THEN ''FK'' ELSE ''UK'' END AS kind,
  k.CONSTRAINT_NAME AS name, k.TABLE_NAME AS tbl, k.COLUMN_NAME AS col, k.ORDINAL_POSITION AS seq, k.REFERENCED_TABLE_NAME AS ref_table, k.REFERENCED_COLUMN_NAME AS ref_col
FROM information_schema.KEY_COLUMN_USAGE k WHERE k.TABLE_SCHEMA = DATABASE()
UNION ALL SELECT ''IX'', s.INDEX_NAME, s.TABLE_NAME, s.COLUMN_NAME, s.SEQ_IN_INDEX, NULL, NULL
FROM information_schema.STATISTICS s WHERE s.TABLE_SCHEMA = DATABASE() AND s.NON_UNIQUE = 1
UNION ALL SELECT ''ENUM'', NULL, c.TABLE_NAME, c.COLUMN_NAME, c.ORDINAL_POSITION, NULL, c.COLUMN_TYPE
FROM information_schema.COLUMNS c WHERE c.TABLE_SCHEMA = DATABASE() AND c.DATA_TYPE = ''enum''');`,
};

export const ENGINES = Object.keys(KEYS);
export const schemaSql = engine => `${COLUMNS}\n${KEYS[engine]}`;

// ENUM('a', 'b') from DuckDB and enum('a','b') from MySQL both become ['a', 'b'].
const enumValues = type => (/^enum\s*\(/i.test(type || '') ? [...type.matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1].replace(/''/g, "'")) : null);

const COLS = ['table', 'column', 'type', 'nullable', 'pk', 'uk', 'ix', 'ref', 'ref_part', 'enum'];

// Merge the two query results into one row per column the diagram shows.
export function schemaRows(columns, keys, spec = {}) {
  const only = spec.tables ? new Set(spec.tables.split(/[\s,]+/).filter(Boolean)) : null;
  const pick = (spec.columns || '').split(/[\s,]+/).filter(Boolean);
  const k = (t, c) => `${t}.${c}`;
  const pk = new Set(), uk = new Set(), ix = new Set(), enums = new Map(), refs = new Map(), parts = new Set();
  const fks = new Map();
  for (const r of keys) {
    if (r.kind === 'PK') pk.add(k(r.tbl, r.col));
    else if (r.kind === 'IX') ix.add(k(r.tbl, r.col));
    else if (r.kind === 'ENUM') enums.set(k(r.tbl, r.col), enumValues(r.ref_col));
    else if (r.kind === 'FK') (fks.get(k(r.tbl, r.name)) || fks.set(k(r.tbl, r.name), []).get(k(r.tbl, r.name))).push(r);
  }
  // A unique constraint over several columns makes none of them unique alone, so its columns count as indexed.
  const uniques = new Map();
  for (const r of keys.filter(r => r.kind === 'UK')) (uniques.get(k(r.tbl, r.name)) || uniques.set(k(r.tbl, r.name), []).get(k(r.tbl, r.name))).push(r);
  for (const rs of uniques.values()) for (const r of rs) (rs.length === 1 ? uk : ix).add(k(r.tbl, r.col));
  // A composite FK puts its ref on its first column, and the other columns are parts of it. SQLite leaves the
  // referenced columns out when the FK points at the primary key.
  const pkOf = t => keys.filter(r => r.kind === 'PK' && r.tbl === t).sort((a, b) => a.seq - b.seq).map(r => r.col);
  for (const rs of fks.values()) {
    rs.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    const to = rs.every(r => r.ref_col) ? rs.map(r => r.ref_col) : pkOf(rs[0].ref_table);
    const first = k(rs[0].tbl, rs[0].col);
    if (!refs.has(first)) refs.set(first, `${rs[0].ref_table}.${to.join(',')}`);
    for (const r of rs.slice(1)) parts.add(k(r.tbl, r.col));
  }
  const keep = c => {
    const id = k(c.tbl, c.col);
    if (pk.has(id) || refs.has(id) || parts.has(id)) return true;
    if (pick[0] === 'all') return true;
    if (pick[0] === 'keys') return pick.includes(c.col) || pick.includes(id);
    return uk.has(id) || ix.has(id) || !!(enums.get(id) || enumValues(c.type));
  };
  const rows = columns.filter(c => !only || only.has(c.tbl)).filter(keep).map(c => {
    const id = k(c.tbl, c.col);
    const nullable = !pk.has(id) && (c.nullable === true || c.nullable === 'YES');
    const values = enums.get(id) || enumValues(c.type);
    return [c.tbl, c.col, values ? 'enum' : String(c.type).toLowerCase(), nullable, pk.has(id), uk.has(id), ix.has(id), refs.get(id) ?? null, parts.has(id), values ? values.join(',') : null];
  });
  return { columns: COLS.map(name => ({ name })), rows };
}

// An enum with three values or fewer shows them inline. A longer one shows its type, and its values on hover.
const typeCell = (type, values) => {
  if (!values) return `<td>${esc(type)}</td>`;
  const vs = values.split(',');
  return vs.length <= 3 ? `<td data-enum="${esc(values)}">${esc(vs.join(' | '))}</td>` : `<td data-enum="${esc(values)}" title="${esc(vs.join(', '))}">${esc(type)}</td>`;
};

// Over this many tables, the diagram gets too dense to read.
const MAX_TABLES = 12;

export function renderErd(snap, problems = []) {
  const at = Object.fromEntries(snap.columns.map((c, i) => [c.name, i]));
  const tables = new Map();
  for (const r of snap.rows) (tables.get(r[at.table]) || tables.set(r[at.table], []).get(r[at.table])).push(r);
  if (tables.size > MAX_TABLES) problems.push(`schema "${snap.id}": ${tables.size} tables make a dense diagram. Name the ones that matter with tables = a, b, c, or split them across several div.erd blocks`);
  return [...tables].map(([name, rows]) => `<table class="entity" data-name="${esc(name)}"><caption>${esc(name)}</caption>\n${rows.map(r => {
    const flags = [r[at.pk] && ' data-pk', r[at.ref] && ` data-ref="${esc(r[at.ref])}"`, r[at.ref_part] && ' data-ref-part',
      r[at.nullable] && ' data-null', r[at.uk] && ' data-uk', r[at.ix] && ' data-ix'].filter(Boolean).join('');
    return `  <tr data-col="${esc(r[at.column])}"${flags}><td>${esc(r[at.column])}</td>${typeCell(r[at.type], r[at.enum])}</tr>`;
  }).join('\n')}\n</table>`).join('\n');
}
