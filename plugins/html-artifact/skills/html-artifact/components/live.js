// requires: shell
// enhances: [data-live]
// Re-renders every block bound to a source when the reader changes an input that the source's query reads.
// A build-time source swaps to the variant the build embedded for that answer. A refresh = serve source
// asks serve.mjs for fresh rows, and a refresh = page source re-runs its query here in DuckDB-WASM over
// the rows of the sources it reads. A from = connector source reads the viewer's claude.ai connector when
// the page is a published artifact. Rendering uses the build's own code, which the include line inlines.
(() => {
  // @include render.mjs chart.mjs
  const DUCKDB = 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.32.0/+esm';
  // A bar in a figure.chart[data-select] is an input too: clicking it picks its category, and clicking it again clears it.
  const selected = new Map([...document.querySelectorAll('figure.chart[data-select]')].map(f => [f.dataset.select, null]));
  const value = p => {
    if (selected.has(p)) return selected.get(p);
    const picked = document.querySelector(`.ask[data-id="${p}"] input:checked, input[type=radio][name="${p}"]:checked, select[name="${p}"]`);
    if (picked) return picked.value;
    const open = document.querySelector(`input[name="${p}"]:not([type=radio]):not([type=checkbox])`);
    if (!open) return null;
    return /^(number|range)$/.test(open.type) ? (open.value === '' ? null : Number(open.value)) : open.value;
  };
  // An unset value stays out of the key, the same way the build leaves it out.
  const keyOf = snap => snap.params.map(p => [p, value(p)]).filter(([, v]) => v !== null && v !== undefined).map(([p, v]) => `${p}=${v}`).join('&');

  // A page that serve.mjs serves carries its token in the URL, and sends it back with each query.
  const token = new URLSearchParams(location.search).get('token');
  const served = location.protocol.startsWith('http') && token;
  const snaps = [...document.querySelectorAll('script[data-snapshot]')].map(s => {
    const snap = JSON.parse(s.textContent);
    return { params: [], variants: { '': snap.rows }, default: '', reads: [], live: s.hasAttribute('data-live'), ...snap };
  });
  // The rows each source shows now, which a refresh = page query reads as its tables.
  const current = new Map(snaps.map(s => [s.id, { columns: s.columns, rows: s.rows }]));
  // A served source has drawn nothing live yet, so its first update always runs.
  const shown = new Map(snaps.filter(s => s.refresh !== 'serve').map(s => [s.id, s.default]));
  const WHY = {
    serve: 'The server did not answer, so these are the rows from when the page was built.',
    page: 'DuckDB-WASM did not load, so these are the rows from when the page was built.',
  };
  // A connector error code says what the viewer can do about it. These are the codes the mcp capability documents.
  const ADVICE = {
    needs_reauth: s => `Reconnect ${s} in claude.ai Settings → Connectors to see your own rows.`,
    server_not_connected: s => `${s} isn't connected for you. Check claude.ai Settings → Connectors.`,
    selection_required: s => `You have more than one ${s} connector. Choose one when Claude asks.`,
    not_in_manifest: s => `${s} isn't allowed on this page for you.`,
    blocked_by_policy: s => `${s} isn't available to this page for you.`,
    approval_required: s => `${s} needs your approval. Claude asks for it when the artifact is open there.`,
  };
  const OUTSIDE = 'Open the published page in Claude to load these rows from your own connector. These are the rows saved when the page was built.';

  const markBars = () => document.querySelectorAll('figure.chart[data-select]').forEach(fig => {
    fig.querySelector('svg')?.setAttribute('role', 'group');
    fig.querySelectorAll('rect[data-value]').forEach(r => {
      Object.entries({ role: 'button', tabindex: '0', 'aria-label': r.dataset.value, 'aria-pressed': String(selected.get(fig.dataset.select) === r.dataset.value) })
        .forEach(([k, v]) => r.setAttribute(k, v));
    });
  });

  const draw = (snap, rows, key, mode, why) => {
    const view = { ...snap, rows };
    current.set(snap.id, { columns: snap.columns, rows });
    document.querySelectorAll(`[data-source="${snap.id}"]`).forEach(el => {
      const fmt = parseFormats(el.dataset.format);
      if (el.matches('table')) {
        el.tBodies[0].innerHTML = renderTable(view, fmt).match(/<tbody>([\s\S]*)<\/tbody>/)[1];
        el.dispatchEvent(new CustomEvent('ha:rows'));
      } else if (el.matches('dl')) {
        el.innerHTML = renderStats(view, fmt);
      } else if (el.matches('figure')) {
        const d = el.dataset;
        const events = d.events && current.get(d.events) && { id: d.events, ...current.get(d.events) };
        const { svg } = renderChart(view, { mark: d.mark, x: d.x, y: d.y, series: d.series, formats: fmt, refs: d.refs, bands: d.bands, dashed: d.dashed, value: d.value, events,
          caption: el.querySelector('figcaption')?.textContent.trim() || 'Chart' });
        el.querySelectorAll(':scope > .scroll, :scope > .key, :scope > .alt').forEach(n => n.remove());
        if (svg) el.insertAdjacentHTML('afterbegin', svg);
      } else if (el.matches('.explorer')) {
        el.dispatchEvent(new CustomEvent('ha:rows', { detail: rowObjects(view) }));
      }
    });
    document.querySelectorAll(`data[data-bind^="${snap.id}."]`).forEach(el => {
      const i = snap.columns.findIndex(c => `${snap.id}.${c.name}` === el.dataset.bind);
      if (i < 0) return;
      el.value = rows[0]?.[i] ?? '';
      el.textContent = format(rows[0]?.[i], el.dataset.format);
    });
    document.querySelectorAll(`[data-note="${snap.id}"] summary`).forEach(s => {
      s.textContent = noteSummary(view, key, mode);
      s.dataset.state = mode || '';
      s.title = mode === 'stale' ? why || WHY[snap.refresh] : '';
    });
    markBars();
  };

  // DuckDB-WASM is about 7 MB to download, so the page loads it only when a page source first re-runs.
  let db;
  const connect = () => (db ??= (async () => {
    const duckdb = await import(document.querySelector('meta[name="duckdb-wasm"]')?.content || DUCKDB);
    const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
    // A worker script from another origin can't start directly, so a same-origin blob imports it.
    const worker = new Worker(URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(bundle.mainWorker)});`], { type: 'text/javascript' })));
    const instance = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
    await instance.instantiate(bundle.mainModule, bundle.pthreadWorker);
    return { instance, conn: await instance.connect() };
  })().catch(e => { db = null; throw e; }));

  const sql = v => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  // One query at a time, because every run replaces the same tables in the one database.
  let queue = Promise.resolve();
  const serial = fn => (queue = queue.then(fn, fn));
  // Each table is a list of row objects. With columns it keeps the build's types, and without them DuckDB infers them.
  const runQuery = (query, params, tables) => serial(async () => {
    const { instance, conn } = await connect();
    for (const t of tables) {
      await instance.registerFileText(`${t.name}.json`, JSON.stringify(t.rows));
      const typed = t.columns ? `, columns = {${t.columns.map(c => `${sql(c.name)}: ${sql(c.type)}`).join(', ')}}` : '';
      await conn.query(`CREATE OR REPLACE TABLE ${t.name} AS SELECT * FROM read_json('${t.name}.json', format = 'array'${typed})`);
    }
    for (const p of params) await conn.query(`SET VARIABLE ${p} = ${sql(value(p))}`);
    await conn.query(`CREATE OR REPLACE TEMP VIEW __q AS ${(query || 'select * from src').replace(/\$([A-Za-z_]\w*)/g, (_, k) => `getvariable('${k}')`)}`);
    const columns = (await conn.query('SELECT column_name, column_type FROM (DESCRIBE __q)')).toArray().map(r => ({ name: r.column_name, type: r.column_type }));
    // to_json gives dates as ISO strings and big integers as numbers, the same shapes the build embeds.
    const rows = (await conn.query('SELECT CAST(to_json(__q) AS VARCHAR) AS j FROM __q')).toArray()
      .map(r => { const o = JSON.parse(r.j); return columns.map(c => o[c.name]); });
    return { columns, rows };
  });
  const runInPage = snap => runQuery(snap.query, snap.params, snap.reads.map(id => ({ name: id, columns: current.get(id).columns, rows: rowObjects(current.get(id)) })));

  const refresh = async snap => {
    const want = keyOf(snap);
    const key = snap.refresh === 'page' || want in snap.variants ? want : snap.default;
    if (shown.get(snap.id) === key) return;
    shown.set(snap.id, key);
    if (snap.connector) return;
    if (snap.refresh !== 'serve' && snap.refresh !== 'page') return draw(snap, snap.variants[key], key);
    const fallback = () => draw(snap, snap.variants[key] ?? snap.rows, key, 'stale');
    if (snap.refresh === 'serve' && !served) return fallback();
    try {
      const fresh = snap.refresh === 'page' ? { ...(await runInPage(snap)), asof: new Date().toISOString() } : await (async () => {
        const r = await fetch(`/q/${snap.id}?${new URLSearchParams({ token, ...Object.fromEntries(snap.params.map(p => [p, value(p)])) })}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })();
      // A slow reply for an answer the reader has since changed is dropped.
      if (shown.get(snap.id) === key) draw({ ...snap, columns: fresh.columns, asof: fresh.asof }, fresh.rows, key, snap.refresh === 'page' ? 'in page' : 'live');
    } catch {
      if (shown.get(snap.id) === key) fallback();
    }
  };
  // Sources run in page order, so a page source reads the rows its earlier sources show now.
  const update = async () => { for (const snap of snaps) if (snap.live) await refresh(snap); };

  // A connector source keeps its saved rows until the viewer's connector answers, then the query re-runs
  // over the payload, and every page source that reads it runs again.
  const watchConnectors = async () => {
    const list = snaps.filter(s => s.connector);
    if (!list.length) return;
    const mcp = window.claude?.use ? await window.claude.use('mcp').catch(() => null) : null;
    if (!mcp) return list.forEach(snap => draw(snap, snap.rows, '', 'stale', OUTSIDE));
    for (const snap of list) {
      const { server, tool, input, rows } = snap.connector;
      let live = false;
      mcp.watchTool(server, tool, input, async ev => {
        if (ev.type === 'error') {
          const advise = ADVICE[ev.error.code];
          // A denial takes the viewer's rows away. A passing failure keeps the last rows the connector sent.
          if (advise || !live) { live = false; draw(snap, snap.rows, '', 'stale', advise ? advise(server) : ev.error.message || WHY.serve.replace('The server', server)); }
          return;
        }
        try {
          const fresh = await runQuery(snap.query, [], [{ name: 'src', rows: pick(ev.result.payload, rows) ?? [] }]);
          live = true;
          draw({ ...snap, columns: fresh.columns, asof: new Date(ev.result.cache?.storedAt ?? Date.now()).toISOString() }, fresh.rows, '', 'live');
          snaps.filter(s => s.reads.includes(snap.id)).forEach(s => shown.delete(s.id));
          update();
        } catch {
          if (!live) draw(snap, snap.rows, '', 'stale', WHY.page);
        }
      });
    }
  };

  const toggle = e => {
    const bar = e.target.closest?.('figure.chart[data-select] rect[data-value]');
    if (!bar || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    const p = bar.closest('figure').dataset.select;
    selected.set(p, selected.get(p) === bar.dataset.value ? null : bar.dataset.value);
    markBars();
    update();
  };
  document.addEventListener('click', toggle);
  document.addEventListener('keydown', toggle);
  document.addEventListener('change', update);
  // Saved answers come back while the page loads, and table.js and explorer.js must be listening first.
  document.addEventListener('DOMContentLoaded', () => { markBars(); update(); watchConnectors(); });
})();
