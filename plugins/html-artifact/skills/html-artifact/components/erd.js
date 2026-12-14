// requires: shell
// ERD explorer: entity tables (table.entity) placed on a grid by FK depth, with FK -> PK lines that end in
// crow's-foot markers, EER subtype circles, group bands, a legend and the relationships as text. A caption
// click focuses an entity and dims unrelated ones, and a search box highlights columns. State is {focus, search}.
(() => {
  // @include layout.mjs erd.mjs
  const HA = window.HA;
  const SVG = 'http://www.w3.org/2000/svg';
  const se = (tag, attrs = {}) => {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  };
  const words = { one: 'exactly one', 'zero-one': 'zero or one', 'one-many': 'one or many', 'zero-many': 'zero or many' };
  // Each glyph's x = 0 sits on the entity outline, and the glyph extends back along the line.
  const glyph = {
    one: [['path', { d: 'M-7,-7V7M-12,-7V7' }]],
    'zero-one': [['path', { d: 'M-7,-7V7' }], ['circle', { cx: -17, cy: 0, r: 5 }]],
    'one-many': [['path', { d: 'M0,-7L-14,0L0,7M-19,-7V7' }]],
    'zero-many': [['path', { d: 'M0,-7L-14,0L0,7' }], ['circle', { cx: -24, cy: 0, r: 5 }]],
  };
  // Columns sit GAP apart, and a line keeps STUB px straight at each table so its glyph clears the corner.
  // When the diagram has less room than three COL-wide columns, the tables stack in one column.
  const COL = 200, GAP = 88, STUB = 30, PAD = 52;

  // Every FK row resolved to the PK row it points at. A polymorphic row names several targets with |, and a
  // composite FK names its columns with commas, so its line joins the first column of each side.
  function model(erd) {
    const tables = [...erd.querySelectorAll('table.entity')];
    const byName = n => erd.querySelector(`table.entity[data-name="${n}"]`);
    const links = [];
    for (const row of erd.querySelectorAll('tr[data-ref]')) {
      const child = row.closest('table.entity');
      const sole = row.hasAttribute('data-pk') && child.querySelectorAll('tr[data-pk]').length === 1;
      const [pEnd, cEnd] = ends(row.dataset.card, { nullable: row.hasAttribute('data-null'), unique: row.hasAttribute('data-uk') || sole });
      for (const ref of row.dataset.ref.split('|')) {
        const [entity, cols = ''] = ref.trim().split('.');
        const target = byName(entity)?.querySelector(`tr[data-col="${cols.split(',')[0]}"]`);
        if (target) links.push({ row, target, child: child.dataset.name, parent: entity, ref: `${entity}.${cols}`, ends: [pEnd, cEnd], poly: row.hasAttribute('data-poly') });
      }
    }
    const splits = tables.filter(t => t.dataset.subtypes).map(t => {
      const [kind = 'disjoint', cover = 'partial'] = (t.dataset.split || '').split(/\s+/).filter(Boolean);
      return { table: t, subs: t.dataset.subtypes.split(/\s+/).map(byName).filter(Boolean), overlap: kind === 'overlapping', total: cover === 'total', by: t.dataset.by };
    });
    const grid = place(tables.map(t => ({ id: t.dataset.name, group: t.dataset.group })),
      [...links, ...splits.flatMap(s => s.subs.map(sub => ({ parent: s.table.dataset.name, child: sub.dataset.name })))]);
    return { tables, links, splits, grid };
  }

  // Wide pages get the layered columns. Narrow ones stack every table in rank order, with a left gutter for lines.
  function arrange(erd, m, grid) {
    const wide = erd.clientWidth >= 3 * COL + 2 * GAP + PAD;
    if (grid.dataset.mode === (wide ? 'wide' : 'narrow')) return;
    grid.dataset.mode = wide ? 'wide' : 'narrow';
    const { at, cols, groups } = m.grid;
    grid.style.gridTemplateColumns = wide ? `repeat(${cols}, minmax(min-content, max-content))` : 'minmax(0, 1fr)';
    grid.style.columnGap = `${GAP}px`;
    grid.style.padding = wide ? `0 ${PAD}px 24px 0` : `0 0 24px ${PAD}px`;
    grid.querySelectorAll(':scope > .group').forEach(g => g.remove());
    const narrowRow = {};
    if (!wide) {
      // A group's tables stay together, column by column, so the stack still reads in rank order.
      const groupOf = n => groups.findIndex(g => at[n].row >= g.row0 && at[n].row <= g.row1);
      const names = m.tables.map(t => t.dataset.name).sort((a, b) => groupOf(a) - groupOf(b) || at[a].col - at[b].col || at[a].row - at[b].row);
      let r = 0;
      for (const n of names) {
        const g = groupOf(n);
        if (g >= 0 && !(`#${g}` in narrowRow)) narrowRow[`#${g}`] = r++;
        narrowRow[n] = r++;
      }
    }
    for (const t of m.tables) {
      const n = t.dataset.name;
      t.style.gridColumn = wide ? `${at[n].col + 1}` : '1';
      t.style.gridRow = `${(wide ? at[n].row : narrowRow[n]) + 1}`;
    }
    groups.forEach((g, i) => {
      const label = Object.assign(document.createElement('div'), { className: 'group', textContent: g.id });
      label.style.gridColumn = '1 / -1';
      label.style.gridRow = `${(wide ? g.row0 : narrowRow[`#${i}`]) + 1}`;
      label.dataset.group = g.id;
      grid.append(label);
    });
  }

  function draw(erd, m, grid, svg) {
    svg.setAttribute('width', 0);
    svg.setAttribute('height', 0);
    const W = grid.scrollWidth, H = grid.scrollHeight, G = grid.getBoundingClientRect();
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const box = el => {
      const r = el.getBoundingClientRect();
      const x = r.left - G.left + grid.scrollLeft, y = r.top - G.top + grid.scrollTop;
      return { l: x, r: x + r.width, t: y, b: y + r.height, cy: y + r.height / 2 };
    };
    const prefix = svg.dataset.prefix;
    const defs = se('defs');
    for (const [kind, parts] of Object.entries(glyph)) {
      const mk = se('marker', { id: `${prefix}-${kind}`, viewBox: '-30 -9 31 18', refX: 0, refY: 0, markerWidth: 31, markerHeight: 18, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' });
      for (const [tag, a] of parts) mk.append(se(tag, a));
      defs.append(mk);
    }
    svg.replaceChildren(defs);

    // Bands go first, so they sit under every line.
    const narrow = grid.dataset.mode === 'narrow';
    for (const label of grid.querySelectorAll(':scope > .group')) {
      const mine = m.tables.filter(t => t.dataset.group === label.dataset.group).map(box);
      const top = box(label).t - 6, bottom = Math.max(...mine.map(b => b.b)) + 12;
      svg.append(se('rect', { class: 'band', x: 0, y: top, width: W, height: bottom - top, rx: 8 }));
    }

    // Column edges, so each gap between columns (a gutter) is known. Gutter i lies left of column i.
    const colOf = t => (narrow ? 0 : +t.style.gridColumn - 1);
    const cols = narrow ? 1 : m.grid.cols;
    const colL = Array(cols).fill(Infinity), colR = Array(cols).fill(-Infinity);
    for (const t of m.tables) { const b = box(t), c = colOf(t); colL[c] = Math.min(colL[c], b.l); colR[c] = Math.max(colR[c], b.r); }
    const gutter = i => {
      const l = i === 0 ? 0 : colR[i - 1], r = i === cols ? W : colL[i];
      return [l + (i === 0 ? 6 : STUB), r - (i === cols ? 6 : STUB)];
    };

    // The gaps between grid rows run clear across every column, so a line that spans several columns crosses
    // in one of them instead of running behind the tables between.
    const cs = getComputedStyle(grid), rowGap = parseFloat(cs.rowGap) || 0, gaps = [];
    // The grid's bottom padding is one more gap, under the last row.
    const end = cs.gridTemplateRows.split(' ').map(parseFloat).reduce((y, h, i) => { if (i) gaps.push({ y: y - rowGap, n: 0 }); return y + h + rowGap; }, 0);
    gaps.push({ y: end - rowGap, n: 0 });

    // Each line picks its sides and gutters. Leg A runs beside the child and leg B beside the parent, and a
    // line between neighbouring columns has one leg only. Every leg in one gutter then gets its own lane.
    const lines = m.links.map(l => {
      const cc = colOf(l.row.closest('table.entity')), pc = colOf(l.target.closest('table.entity'));
      const [cSide, pSide, gA, gB] = narrow ? ['l', 'l', 0, 0] : pc < cc ? ['l', 'r', cc, pc + 1] : pc > cc ? ['r', 'l', cc + 1, pc] : ['r', 'r', cc + 1, cc + 1];
      const a = box(l.row), b = box(l.target);
      const e = { l, x1: a[cSide], y1: a.cy, x2: b[pSide], y2: b.cy, legs: [{ g: gA }] };
      if (gA !== gB && gaps.length) {
        e.legs.push({ g: gB });
        const mid = (e.y1 + e.y2) / 2;
        e.gap = gaps.reduce((best, g) => (Math.abs(g.y + rowGap / 2 - mid) < Math.abs(best.y + rowGap / 2 - mid) ? g : best));
        e.slot = e.gap.n++;
      }
      return e;
    });
    const byGutter = new Map();
    for (const e of lines) for (const leg of e.legs) (byGutter.get(leg.g) || byGutter.set(leg.g, []).get(leg.g)).push([e, leg]);
    for (const [g, legs] of byGutter) {
      const [lo, hi] = gutter(g);
      legs.sort(([p], [q]) => p.y2 - q.y2 || p.y1 - q.y1);
      legs.forEach(([, leg], k) => { leg.x = Math.round(lo + ((hi - lo) * (k + 1)) / (legs.length + 1)); });
    }
    for (const e of lines) {
      const [A, B] = e.legs;
      const ch = B && Math.round(e.gap.y + (rowGap * (e.slot + 1)) / (e.gap.n + 1));
      const pts = B ? [[e.x1, e.y1], [A.x, e.y1], [A.x, ch], [B.x, ch], [B.x, e.y2], [e.x2, e.y2]] : [[e.x1, e.y1], [A.x, e.y1], [A.x, e.y2], [e.x2, e.y2]];
      const path = se('path', {
        class: e.l.poly ? 'edge poly' : 'edge', d: orth(pts),
        'marker-start': `url(#${prefix}-${e.l.ends[1]})`, 'marker-end': `url(#${prefix}-${e.l.ends[0]})`,
      });
      path.dataset.row = e.l.child;
      path.dataset.target = e.l.parent;
      svg.append(path);
    }

    // A subtype split is a circle beside the supertype marked d (disjoint) or o (overlapping). The line from
    // the supertype doubles when every row must be one of the subtypes (total), and one leg runs to each subtype.
    const R = 8.5;
    for (const s of m.splits) {
      const sb = box(s.table.querySelector('caption'));
      const sx = narrow ? sb.l : box(s.table).r;
      const cx = narrow ? PAD / 2 : sx + STUB, cy = sb.cy;
      const g = se('g', { class: 'split' });
      g.dataset.row = s.table.dataset.name;
      const from = narrow ? cx + R : cx - R;
      for (const dy of s.total ? [-2, 2] : [0]) g.append(se('path', { class: s.total ? 'total' : 'single', d: `M${sx},${cy + dy}H${from}` }));
      for (const sub of s.subs) {
        const b = box(sub.querySelector('caption'));
        const d = narrow ? `M${cx},${cy + R}V${b.cy}H${b.l}` : hvh(cx + R, cy, cx + R + 12, b.l, b.cy);
        g.append(se('path', { class: 'leg', d }));
      }
      g.append(se('circle', { cx, cy, r: R }));
      const t = se('text', { x: cx, y: cy });
      t.textContent = s.overlap ? 'o' : 'd';
      g.append(t);
      if (s.by) {
        // The discriminator sits under the circle, because the grid clips anything above its first row.
        const by = se('text', { class: 'by', x: cx, y: cy + R + 11 });
        by.textContent = s.by;
        g.append(by);
      }
      svg.append(g);
    }
    return lines;
  }

  // The legend names only what this diagram draws, and the text list says each relationship in words.
  function explain(erd, m, prefix) {
    const used = new Set(m.links.flatMap(l => l.ends));
    const legend = document.createElement('ul');
    legend.className = 'legend';
    const item = (text, d, attrs = {}) => {
      const li = document.createElement('li');
      const svg = se('svg', { width: 56, height: 18, viewBox: '0 0 56 18', 'aria-hidden': 'true' });
      svg.append(se('path', { d, ...attrs }));
      li.append(svg, text);
      legend.append(li);
    };
    for (const kind of Object.keys(words).filter(k => used.has(k))) item(words[kind], 'M4,9H52', { 'marker-end': `url(#${prefix}-${kind})` });
    if (m.links.some(l => l.poly)) item('polymorphic, no FK enforced', 'M4,9H52', { class: 'poly' });
    if (m.splits.length) item('subtypes: d disjoint, o overlapping, double line total', 'M4,7H52M4,11H52');
    const alt = document.createElement('details');
    alt.className = 'alt';
    alt.innerHTML = '<summary>As text</summary><ul></ul>';
    const add = text => { const li = document.createElement('li'); li.textContent = text; alt.lastChild.append(li); };
    for (const l of m.links) {
      add(`${l.child}.${l.row.dataset.col} → ${l.ref}: each ${l.parent} row has ${words[l.ends[1]]} ${l.child} rows, and each ${l.child} row has ${words[l.ends[0]]} ${l.parent} row${l.poly ? ` (polymorphic on ${l.row.dataset.poly}, no FK enforced)` : ''}`);
    }
    for (const s of m.splits) {
      add(`${s.table.dataset.name} splits into ${s.subs.map(t => t.dataset.name).join(', ')} (${s.overlap ? 'overlapping' : 'disjoint'}, ${s.total ? 'total' : 'partial'}${s.by ? `, by ${s.by}` : ''})`);
    }
    return [legend, alt];
  }

  function applyFocus(erd, m, name) {
    const related = new Set();
    if (name) {
      related.add(name);
      for (const l of m.links) {
        if (l.child === name) related.add(l.parent);
        if (l.parent === name) related.add(l.child);
      }
    }
    m.tables.forEach(t => {
      const n = t.dataset.name;
      t.classList.toggle('focus', n === name);
      t.classList.toggle('dim', !!name && !related.has(n));
    });
    erd.querySelectorAll('.lines .edge').forEach(p => {
      p.classList.toggle('active', !!name && (p.dataset.row === name || p.dataset.target === name));
    });
  }

  function applySearch(erd, query) {
    const q = query.trim().toLowerCase();
    erd.querySelectorAll('tr[data-col]').forEach(row => {
      row.classList.toggle('match', !!q && row.dataset.col.toLowerCase().includes(q));
    });
  }

  const drawn = new Map();
  document.querySelectorAll('.erd').forEach((erd, idx) => {
    const id = erd.dataset.id || `erd-${idx}`;
    const name = `erd:${id}`;
    const m = model(erd);

    const search = document.createElement('div');
    search.className = 'search';
    const input = Object.assign(document.createElement('input'), { type: 'search', placeholder: 'Search columns' });
    input.setAttribute('aria-label', 'Search columns');
    search.append(input);

    const grid = document.createElement('div');
    grid.className = 'grid';
    grid.append(...m.tables);

    const lines = se('svg', { class: 'lines', role: 'img', 'aria-label': `${m.links.length} relationships between ${m.tables.length} tables, listed under As text` });
    lines.dataset.prefix = `erd${idx}`;
    grid.append(lines);
    erd.replaceChildren(search, grid, ...explain(erd, m, lines.dataset.prefix));

    let state = { focus: null, search: '' };
    const redraw = () => {
      arrange(erd, m, grid);
      drawn.set(erd, draw(erd, m, grid, lines));
      applyFocus(erd, m, state.focus);
    };
    // Layout changes the erd's own size, so it waits for the next frame instead of running inside the observer.
    let queued = false;
    new ResizeObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; redraw(); });
    }).observe(erd);
    redraw();

    grid.addEventListener('click', e => {
      const caption = e.target.closest('caption');
      if (!caption) return;
      const n = caption.closest('table.entity').dataset.name;
      state.focus = state.focus === n ? null : n;
      applyFocus(erd, m, state.focus);
      HA.changed(name);
    });

    input.addEventListener('input', () => {
      state.search = input.value;
      applySearch(erd, state.search);
      HA.changed(name);
    });

    HA.register(name, {
      state: () => state,
      restore: s => {
        state = { focus: s.focus || null, search: s.search || '' };
        input.value = state.search;
        applySearch(erd, state.search);
        redraw();
      },
      summary: () => (state.focus ? `focus: ${state.focus}` : state.search ? `search: "${state.search}"` : 'no focus'),
    });
  });

  // Line endpoints in viewport coordinates, child end first, for tests and other components.
  HA.erd = {
    edges: erd => {
      const grid = erd.querySelector('.grid'), G = grid.getBoundingClientRect();
      return (drawn.get(erd) || []).map(e => ({
        row: e.l.row, target: e.l.target, x1: e.x1 + G.left - grid.scrollLeft, y1: e.y1 + G.top - grid.scrollTop,
        x2: e.x2 + G.left - grid.scrollLeft, y2: e.y2 + G.top - grid.scrollTop,
      }));
    },
  };
})();
