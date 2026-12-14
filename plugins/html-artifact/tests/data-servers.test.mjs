// Source kinds that need a database server. Postgres runs as a throwaway local cluster, and MySQL and
// MongoDB run in Docker. Each test skips, with the reason, when its server can't start on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { build } from '../skills/html-artifact/scripts/build.mjs';
import { doc } from './helpers.mjs';

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const can = (cmd, args) => { try { sh(cmd, args); return true; } catch { return false; } };
const source = (id, lines) => `<script type="text/source" data-id="${id}">\n${lines}\n</script>`;
const snapshot = (html, id) => JSON.parse(html.match(new RegExp(`data-snapshot="${id}"[^>]*>([\\s\\S]*?)</script>`))[1]);
const run = (body, files = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'ha-srv-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  const problems = [];
  return { html: build(doc(body), { root, problems }), problems };
};

const PG = ['/opt/homebrew/opt/postgresql@16/bin', '/usr/lib/postgresql/16/bin'].find(d => existsSync(join(d, 'initdb')));
const DOCKER = can('docker', ['info']);
const pg = { dir: null, port: 54329 + Math.floor(Math.random() * 500) };
const containers = [];
const container = (image, env, port) => {
  const id = sh('docker', ['run', '-d', '--rm', ...env.flatMap(e => ['-e', e]), '-p', `127.0.0.1::${port}`, image]).trim();
  containers.push(id);
  return { id, port: sh('docker', ['port', id, String(port)]).trim().split(':').pop() };
};
const waitFor = (check, seconds) => {
  for (let i = 0; i < seconds * 2; i++) { if (can(...check)) return true; execFileSync('sleep', ['0.5']); }
  return false;
};

before(() => {
  if (!PG) return;
  pg.dir = mkdtempSync(join(tmpdir(), 'ha-pg-'));
  sh(join(PG, 'initdb'), ['-D', join(pg.dir, 'data'), '-A', 'trust', '-U', userInfo().username]);
  // The server inherits pg_ctl's output, so a pipe here would never close and the call would hang.
  sh(join(PG, 'pg_ctl'), ['-D', join(pg.dir, 'data'), '-l', join(pg.dir, 'log'), '-o', `-p ${pg.port} -k ${pg.dir} -c listen_addresses=''`, '-w', 'start'], { stdio: 'ignore' });
  sh(join(PG, 'psql'), ['-h', pg.dir, '-p', String(pg.port), '-d', 'postgres', '-c', "create table orders (region text, revenue numeric(10,2)); insert into orders values ('EU', 10.50), ('US', 20.25), ('EU', 4.25)"]);
});
after(() => {
  if (pg.dir) sh(join(PG, 'pg_ctl'), ['-D', join(pg.dir, 'data'), '-m', 'immediate', 'stop']);
  for (const id of containers) can('docker', ['rm', '-f', id]);
});

test('a postgres source attaches read-only through an env var and returns typed rows', { skip: !PG && 'Postgres 16 binaries are not installed' }, () => {
  process.env.HA_TEST_PG = `host=${pg.dir} port=${pg.port} dbname=postgres user=${userInfo().username}`;
  const { html, problems } = run(source('pg', 'from  = postgres env:HA_TEST_PG\nquery = select region, sum(revenue) as revenue from orders group by 1 order by 1'));
  assert.deepEqual(problems, []);
  assert.deepEqual(snapshot(html, 'pg').rows, [['EU', 14.75], ['US', 20.25]]);
  assert.doesNotMatch(html, new RegExp(pg.dir), 'the snapshot must not hold the connection string');
});

test('a mysql source attaches read-only through an env var', { skip: !DOCKER && 'Docker is not running', timeout: 120000 }, () => {
  const db = container('mysql:8.4', ['MYSQL_ROOT_PASSWORD=pw', 'MYSQL_DATABASE=shop'], 3306);
  assert.ok(waitFor(['docker', ['exec', db.id, 'mysql', '-uroot', '-ppw', '-e', 'select 1', 'shop']], 90), 'mysql did not start');
  sh('docker', ['exec', db.id, 'mysql', '-uroot', '-ppw', 'shop', '-e', "create table users (name varchar(20)); insert into users values ('ana'), ('bo')"]);
  process.env.HA_TEST_MYSQL = `host=127.0.0.1 port=${db.port} user=root password=pw database=shop`;
  const { html, problems } = run(source('my', 'from  = mysql env:HA_TEST_MYSQL\nquery = select count(*) as n from users'));
  assert.deepEqual(problems, []);
  assert.deepEqual(snapshot(html, 'my').rows, [[2]]);
});

test('mongodb rows arrive through a run script, and from = mongo explains the fallback when DuckDB lacks the extension', { skip: !DOCKER && 'Docker is not running', timeout: 120000 }, () => {
  const db = container('mongo:7', [], 27017);
  assert.ok(waitFor(['docker', ['exec', db.id, 'mongosh', '--quiet', '--eval', 'db.runCommand({ ping: 1 })']], 60), 'mongo did not start');
  sh('docker', ['exec', db.id, 'mongosh', 'shop', '--quiet', '--eval', 'db.orders.insertMany([{ sku: "a", qty: 2 }, { sku: "b", qty: 5 }])']);
  const script = `docker exec ${db.id} mongosh shop --quiet --eval 'print(JSON.stringify(db.orders.find({}, { _id: 0 }).toArray()))'\n`;
  const viaRun = run(source('orders', 'from  = run orders.sh\nquery = select sum(qty) as qty from src'), { 'orders.sh': script });
  assert.deepEqual(viaRun.problems, []);
  assert.deepEqual(snapshot(viaRun.html, 'orders').rows, [[7]]);

  process.env.HA_TEST_MONGO = `mongodb://127.0.0.1:${db.port}`;
  const direct = run(source('m', 'from  = mongo env:HA_TEST_MONGO shop.orders\nquery = select sum(qty) as qty from src'));
  if (direct.problems.length) assert.match(direct.problems.join('\n'), /mongo.*from = run/);
  else assert.deepEqual(snapshot(direct.html, 'm').rows, [[7]]);
});
