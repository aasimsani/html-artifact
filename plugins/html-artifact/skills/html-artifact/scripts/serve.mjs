// html-artifact serve: build a page and serve it on 127.0.0.1, then re-run its refresh = serve sources
// on request, so the open page shows current rows instead of its build-time snapshot.
//
//   node serve.mjs page.src.html [--port N] [--root DIR]
//
// The server answers only requests that carry its random token and a local Host header, which keeps
// other sites and DNS-rebinding pages out. It runs only the sources the page marks refresh = serve, and
// only with param values that the page's inputs offer, so a forged request can't run other SQL.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';
import { explain, paramDomains, runSource, sourcesOf } from './data.mjs';

export async function serve(file, { root = process.cwd(), port = 0, problems = [] } = {}) {
  const html = readFileSync(file, 'utf8');
  const page = build(html, { root, problems });
  const sources = sourcesOf(html);
  const byId = new Map(sources.map(s => [s.id, s]));
  const domains = paramDomains(html);
  const token = randomBytes(24).toString('base64url');
  const tokenOk = t => typeof t === 'string' && t.length === token.length && timingSafeEqual(Buffer.from(t), Buffer.from(token));
  let hosts = new Set();

  // Run the source and every earlier source it reads, in page order, with one set of answers.
  const run = (target, vars) => {
    const need = new Set();
    const add = id => { if (need.has(id)) return; need.add(id); byId.get(id).upstream.forEach(add); };
    add(target.id);
    const tmp = mkdtempSync(join(tmpdir(), 'ha-serve-'));
    const earlier = {};
    let result;
    for (const s of sources.filter(s => need.has(s.id))) {
      earlier[s.id] = join(tmp, `${s.id}.parquet`);
      result = runSource(s.spec, root, { tmp, earlier: Object.fromEntries(s.upstream.map(u => [u, earlier[u]])), save: earlier[s.id], vars });
    }
    return result;
  };

  const server = createServer((req, res) => {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    const u = new URL(req.url, 'http://local');
    if (!hosts.has(req.headers.host) || !tokenOk(u.searchParams.get('token'))) return send(403, { error: 'This server needs its token and a 127.0.0.1 address.' });
    if (req.method !== 'GET') return send(405, { error: 'Use GET.' });
    if (u.pathname === '/') return send(200, page, 'text/html; charset=utf-8');
    const target = byId.get(u.pathname.match(/^\/q\/(\w+)$/)?.[1]);
    if (!target || target.spec.refresh !== 'serve') return send(404, { error: 'The page serves no query by that name. Mark the source refresh = serve.' });
    const vars = {};
    for (const p of target.params) {
      const v = u.searchParams.get(p) ?? domains[p].def;
      if (!domains[p].values.includes(v)) return send(400, { error: `$${p} can be ${domains[p].values.join(', ')}.` });
      vars[p] = v;
    }
    try {
      const { columns, rows } = run(target, vars);
      send(200, { id: target.id, columns, rows, asof: new Date().toISOString() });
    } catch (e) {
      send(500, { error: explain(e, target.spec) });
    }
  });

  await new Promise(done => server.listen(port, '127.0.0.1', done));
  const bound = server.address().port;
  hosts = new Set([`127.0.0.1:${bound}`, `localhost:${bound}`]);
  const origin = `http://127.0.0.1:${bound}`;
  return { origin, token, url: `${origin}/?token=${token}`, close: () => server.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = name => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const port = Number(option('--port') ?? 0);
  const root = option('--root');
  const [file] = args;
  if (!file) {
    console.error('usage: serve.mjs page.src.html [--port N] [--root DIR]');
    process.exit(2);
  }
  const problems = [];
  const s = await serve(file, { root, port, problems });
  for (const p of problems) console.log(`✗ ${p}`);
  console.log(`URL=${s.url}`);
  console.log('Open the URL to see live rows. Press Ctrl-C to stop.');
}
