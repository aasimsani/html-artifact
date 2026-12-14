// requires: shell
// enhances: [data-live]
// The build ran each parameterised source once per answer and embedded every result. When the reader
// changes an input that a query's $param reads, this script swaps every block bound to that source to the
// matching variant. It renders with the build's own code, which the include line below inlines.
(() => {
  // @include render.mjs chart.mjs
  const value = p => document.querySelector(`.ask[data-id="${p}"] input:checked, input[type=radio][name="${p}"]:checked`)?.value
    ?? document.querySelector(`select[name="${p}"], select#${CSS.escape(p)}`)?.value;
  // A page that serve.mjs serves carries its token in the URL, and sends it back with each query.
  const token = new URLSearchParams(location.search).get('token');
  const served = location.protocol.startsWith('http') && token;
  const snaps = [...document.querySelectorAll('script[data-snapshot][data-live]')].map(s => {
    const snap = JSON.parse(s.textContent);
    return { params: [], variants: { '': snap.rows }, default: '', ...snap };
  });
  // A served source has drawn nothing live yet, so its first update always runs.
  const shown = new Map(snaps.filter(s => s.refresh !== 'serve').map(s => [s.id, s.default]));

  const draw = (snap, rows, key, mode) => {
    const view = { ...snap, rows };
    document.querySelectorAll(`[data-source="${snap.id}"]`).forEach(el => {
      const fmt = parseFormats(el.dataset.format);
      if (el.matches('table')) {
        el.tBodies[0].innerHTML = renderTable(view, fmt).match(/<tbody>([\s\S]*)<\/tbody>/)[1];
        el.dispatchEvent(new CustomEvent('ha:rows'));
      } else if (el.matches('dl')) {
        el.innerHTML = renderStats(view, fmt);
      } else if (el.matches('figure')) {
        const { svg } = renderChart(view, { mark: el.dataset.mark, x: el.dataset.x, y: el.dataset.y, series: el.dataset.series, formats: fmt,
          caption: el.querySelector('figcaption')?.textContent.trim() || 'Chart' });
        el.querySelector('.scroll')?.remove();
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
      s.title = mode === 'stale' ? 'The server did not answer, so these are the rows from when the page was built.' : '';
    });
  };

  const update = () => snaps.forEach(async snap => {
    const want = snap.params.map(p => `${p}=${value(p)}`).join('&');
    const key = want in snap.variants ? want : snap.default;
    if (shown.get(snap.id) === key) return;
    shown.set(snap.id, key);
    if (snap.refresh !== 'serve') return draw(snap, snap.variants[key], key);
    if (!served) return draw(snap, snap.variants[key], key, 'stale');
    try {
      const r = await fetch(`/q/${snap.id}?${new URLSearchParams({ token, ...Object.fromEntries(snap.params.map(p => [p, value(p)])) })}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const fresh = await r.json();
      // A slow reply for an answer the reader has since changed is dropped.
      if (shown.get(snap.id) === key) draw({ ...snap, columns: fresh.columns, asof: fresh.asof }, fresh.rows, key, 'live');
    } catch {
      if (shown.get(snap.id) === key) draw(snap, snap.variants[key], key, 'stale');
    }
  });
  document.addEventListener('change', update);
  // Saved answers come back while the page loads, and table.js and explorer.js must be listening first.
  document.addEventListener('DOMContentLoaded', update);
})();
