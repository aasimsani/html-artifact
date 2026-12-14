import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { schemaSql } from '../skills/html-artifact/scripts/schema.mjs';
import { doc } from './helpers.mjs';

// The research shop schema: a NOT NULL FK, a unique column, a composite PK and FK, a nullable FK and an index.
const SHOP = `CREATE TABLE organizations(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE customers(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES organizations(id), email TEXT UNIQUE, nickname TEXT);
CREATE TABLE products(sku TEXT, region TEXT, price REAL CHECK(price>0), PRIMARY KEY(sku,region));
CREATE TABLE order_items(order_id INTEGER, line INTEGER, sku TEXT, region TEXT, qty INTEGER DEFAULT 1, customer_id INTEGER REFERENCES customers(id), PRIMARY KEY(order_id,line), FOREIGN KEY(sku,region) REFERENCES products(sku,region));
CREATE INDEX ix_items_cust ON order_items(customer_id);`;

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ha-schema-'));
  const lite = new DatabaseSync(join(dir, 'shop.sqlite'));
  lite.exec(SHOP);
  lite.close();
  return dir;
};
const page = (spec, div = '<div class="erd" data-source="shop"></div>') =>
  doc(`<script type="text/source" data-id="shop">\n${spec}\n</script>\n${div}`);
const run = (spec, dir = repo()) => {
  const problems = [];
  const html = build(page(spec), { root: dir, problems });
  return { html, problems };
};
// The opening tag of one table.entity, or of one of its rows.
const table = (html, name) => html.match(new RegExp(`<table class="entity" data-name="${name}"[^>]*>[\\s\\S]*?</table>`))?.[0];
const row = (html, name, col) => table(html, name)?.match(new RegExp(`<tr data-col="${col}"[^>]*>`))?.[0];

test('from = schema sqlite fills div.erd with an entity per table', () => {
  const { html, problems } = run('from = schema sqlite shop.sqlite');
  assert.deepEqual(problems, []);
  for (const t of ['organizations', 'customers', 'products', 'order_items']) assert.ok(table(html, t), `${t} is drawn`);
  assert.match(row(html, 'organizations', 'id'), /\sdata-pk\b/);
  assert.match(row(html, 'customers', 'org_id'), /data-ref="organizations\.id"/);
  assert.doesNotMatch(row(html, 'customers', 'org_id'), /data-null/);
  assert.match(row(html, 'customers', 'email'), /data-uk\b.*data-null|data-null.*data-uk\b/);
  assert.match(row(html, 'order_items', 'customer_id'), /data-ix\b/);
  assert.match(row(html, 'order_items', 'customer_id'), /data-null/);
});

test('a composite FK puts the ref on its first column and data-ref-part on the rest', () => {
  const { html } = run('from = schema sqlite shop.sqlite');
  assert.match(row(html, 'order_items', 'sku'), /data-ref="products\.sku,region"/);
  assert.match(row(html, 'order_items', 'region'), /data-ref-part/);
  assert.match(row(html, 'products', 'sku'), /data-pk/);
  assert.match(row(html, 'products', 'region'), /data-pk/);
});

test('by default only keys and constrained columns show, and columns = all shows every column', () => {
  const keys = run('from = schema sqlite shop.sqlite').html;
  assert.ok(row(keys, 'organizations', 'name'), 'a unique column shows');
  assert.equal(row(keys, 'customers', 'nickname'), undefined);
  assert.equal(row(keys, 'order_items', 'qty'), undefined);
  const all = run('from = schema sqlite shop.sqlite\ncolumns = all').html;
  assert.ok(row(all, 'customers', 'nickname'));
  assert.ok(row(all, 'order_items', 'qty'));
  const named = run('from = schema sqlite shop.sqlite\ncolumns = keys, nickname').html;
  assert.ok(row(named, 'customers', 'nickname'), 'columns = keys, name adds that column');
  assert.equal(row(named, 'organizations', 'name'), undefined, 'columns = keys drops the unique column');
});

test('tables = limits the diagram to the tables it names', () => {
  const { html } = run('from = schema sqlite shop.sqlite\ntables = customers, organizations');
  assert.ok(table(html, 'customers'));
  assert.equal(table(html, 'products'), undefined);
});

test('from = schema duckdb reads native constraints and enums', () => {
  const dir = repo();
  execFileSync('duckdb', [join(dir, 'shop.duckdb'), '-c', `CREATE TYPE status AS ENUM ('active', 'churned');
    CREATE TYPE tier AS ENUM ('free', 'pro', 'team', 'enterprise');
    CREATE TABLE organizations(id INTEGER PRIMARY KEY, name VARCHAR NOT NULL UNIQUE);
    CREATE TABLE customers(id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES organizations(id), st status, plan tier NOT NULL);`],
  { env: { ...process.env, AI_AGENT: '', CLAUDECODE: '' } });
  const { html, problems } = run('from = schema duckdb shop.duckdb\ncolumns = all', dir);
  assert.deepEqual(problems, []);
  assert.match(row(html, 'customers', 'org_id'), /data-ref="organizations\.id"/);
  const st = table(html, 'customers').match(/<tr data-col="st"[\s\S]*?<\/tr>/)[0];
  assert.match(st, /<td data-enum="active,churned">active \| churned<\/td>/);
  const plan = table(html, 'customers').match(/<tr data-col="plan"[\s\S]*?<\/tr>/)[0];
  assert.match(plan, /<td data-enum="free,pro,team,enterprise" title="free, pro, team, enterprise">tier<\/td>|<td data-enum="free,pro,team,enterprise" title="free, pro, team, enterprise">enum<\/td>/);
});

test('more than 12 tables is a problem that suggests tables =', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ha-schema-'));
  const lite = new DatabaseSync(join(dir, 'shop.sqlite'));
  for (let i = 0; i < 13; i++) lite.exec(`CREATE TABLE t${i}(id INTEGER PRIMARY KEY)`);
  lite.close();
  const { html, problems } = run('from = schema sqlite shop.sqlite', dir);
  assert.ok(table(html, 't12'), 'the diagram still renders');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /13 tables.*tables =/);
});

test('postgres and mysql read their FKs through a pass-through query', () => {
  const pg = schemaSql('postgres');
  assert.match(pg, /postgres_query\('src'/);
  assert.match(pg, /pg_constraint/);
  assert.match(pg, /duckdb_columns\(\)/);
  const my = schemaSql('mysql');
  assert.match(my, /mysql_query\('src'/);
  assert.match(my, /KEY_COLUMN_USAGE/);
  assert.match(schemaSql('sqlite'), /pragma_foreign_key_list/);
  assert.match(schemaSql('duckdb'), /duckdb_constraints\(\)/);
});
