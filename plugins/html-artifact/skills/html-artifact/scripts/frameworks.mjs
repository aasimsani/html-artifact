// Draw thinking frameworks from text: an Ishikawa fishbone, a Cynefin map, an iceberg and a story map.
//
// Each renderer takes the text of a <script type="text/<kind>"> block and the figure's caption, and
// returns { svg, problems } like renderDiagram does. The markup is the picture plus a
// <details class="alt"> text version built from the same parsed data, which the phone layout shows
// instead of a picture that can't reflow.

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = n => Math.round(n * 10) / 10;
const CHAR = 7.2;
// Strip a comment from a line. A comment is a whole line that starts with #, or " # " and what follows it.
const uncomment = raw => raw.replace(/\s+#\s.*$|^\s*#.*$/, '');

// Wrap words greedily at `n` characters a line. A word longer than a line is cut across lines.
export const wrap = (s, n) => {
  const out = [];
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const last = out.length - 1;
    if (last >= 0 && out[last].length + 1 + word.length <= n) out[last] += ` ${word}`;
    else for (let i = 0; i < word.length; i += n) out.push(word.slice(i, i + n));
  }
  return out.length ? out : [''];
};

// Build one <details open> per group, each listing its items. An item is a string or { text, children }.
const altList = items => `<ul>${items.map(i => typeof i === 'string' ? `<li>${esc(i)}</li>`
  : `<li>${esc(i.text)}${i.children.length ? altList(i.children) : ''}</li>`).join('')}</ul>`;
const alt = (intro, groups) => `<details class="alt"><summary>As text</summary>${intro}`
  + groups.map(g => `<details open><summary>${esc(g.title)}</summary>${g.items.length ? altList(g.items) : '<p>Nothing listed yet.</p>'}</details>`).join('')
  + '</details>';

// Write multi-line SVG text. `anchor` is start, middle or end, and the first baseline sits at y.
const text = (cls, x, y, lines, anchor, lh = 17) => `<text class="${cls}" x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}">`
  + lines.map((l, i) => `<tspan x="${r1(x)}" dy="${i ? lh : 0}">${esc(l)}</tspan>`).join('') + '</text>';

// ---------------------------------------------------------------------------------------------------
// An Ishikawa fishbone puts the problem at the head and groups causes on ribs by category.
//
//   problem = p99 latency doubled after release
//   preset 6m
//   Method:   no canary | schema change unreviewed
//     reviewer was on leave          (an indented line is a sub-cause of the cause above it)

const PRESETS = {
  '6m': ['Machine', 'Method', 'Material', 'Manpower/People', 'Measurement', 'Mother Nature/Environment'],
  '4p': ['Policies', 'Procedures', 'People', 'Plant'],
  '4s': ['Surroundings', 'Suppliers', 'Systems', 'Skills'],
};
const WRAP = 18, LINE = 17, SLANT = Math.tan(Math.PI / 6); // A rib leans 60° from the spine.

function parseFishbone(src, problems) {
  let problem = '', preset = null;
  const cats = [];
  src.split('\n').forEach((raw, i) => {
    const line = uncomment(raw).trimEnd();
    const at = `line ${i + 1}`;
    let m;
    if (!line.trim()) return;
    if (/^\s/.test(line)) {
      const cause = cats.at(-1)?.causes.at(-1);
      if (!cause) problems.push(`${at}: "${line.trim()}" is indented, so it is a sub-cause, but no cause comes before it`);
      else cause.children.push({ text: line.trim(), children: [] });
    } else if ((m = line.match(/^problem\s*=\s*(.+)$/))) {
      problem = m[1].trim();
    } else if ((m = line.match(/^preset\s+(\S+)$/))) {
      if (m[1] === 'custom') return;
      preset = PRESETS[m[1].toLowerCase()];
      if (!preset) problems.push(`${at}: preset ${m[1]} is not a preset. Use ${Object.keys(PRESETS).join(', ')} or custom`);
    } else if ((m = line.match(/^([^:|]+):\s*(.*)$/))) {
      cats.push({ name: m[1].trim(), causes: m[2].split('|').map(s => s.trim()).filter(Boolean).map(text => ({ text, children: [] })) });
    } else {
      problems.push(`${at}: "${line.trim()}" is not a problem, a preset, a category line or an indented sub-cause`);
    }
  });
  if (!problem) problems.push('the fishbone has no problem. Add a line like problem = p99 latency doubled');
  if (!preset) return { problem, cats };
  // A preset puts its categories first, in its own order. The author's heading names a slot when it
  // matches one of the slot's names, and a slot the text skips becomes an empty rib.
  const rest = [...cats];
  const slots = preset.map(slot => {
    const names = slot.toLowerCase().split('/');
    const i = rest.findIndex(c => names.includes(c.name.toLowerCase()));
    return i < 0 ? { name: slot.split('/')[0], causes: [] } : rest.splice(i, 1)[0];
  });
  return { problem, cats: [...slots, ...rest] };
}

export function renderFishbone(src, title = 'Fishbone diagram') {
  const problems = [];
  const { problem, cats } = parseFishbone(src, problems);
  if (cats.length > 6) problems.push(`the fishbone has ${cats.length} categories. Six fit, three above the spine and three below, so merge some`);
  if (!cats.length && problem) problems.push('the fishbone has no categories. Add a line like Method: no canary | schema change');
  if (problems.length) return { svg: null, problems };

  // Every cause and sub-cause is a block of wrapped lines stacked along its rib.
  const top = cats.slice(0, Math.ceil(cats.length / 2)), bottom = cats.slice(top.length);
  const blocks = cat => cat.causes.flatMap(c => [{ ...c, sub: false, lines: wrap(c.text, WRAP) },
    ...c.children.map(s => ({ ...s, sub: true, lines: wrap(s.text, WRAP) }))]);
  const height = cat => blocks(cat).reduce((h, b) => h + b.lines.length * LINE + 10, 0);
  const width = b => Math.max(...b.lines.map(l => l.length)) * CHAR + (b.sub ? 22 : 0);
  const all = cats.flatMap(blocks);
  const twigW = Math.max(60, ...all.map(width));
  const catW = c => c.name.length * 8.4 + 20;
  const reach = side => Math.max(70, ...side.map(height)) + 18;
  const [hTop, hBot] = [reach(top), bottom.length ? reach(bottom) : 40];
  const step = Math.max(twigW + 40, ...cats.map(catW).map(w => w + 16), 150);
  const PAD = 24;
  const firstFoot = PAD + Math.max(hTop, hBot) * SLANT + Math.max(twigW + 12, catW(cats[0]) / 2 + 8);
  const spineY = PAD + 30 + hTop;
  const cols = Math.max(top.length, bottom.length);
  const headX = firstFoot + (cols - 1) * step + 48;
  const headLines = wrap(problem, 20);
  const headH = headLines.length * 18 + 20, headW = 184;
  const W = Math.ceil(headX + headW + PAD);
  const H = Math.ceil(Math.max(spineY + hBot + 30 + PAD, spineY + headH / 2 + PAD));

  const out = [];
  out.push(`<line class="spine" x1="${PAD}" y1="${spineY}" x2="${r1(headX)}" y2="${spineY}"/>`);
  out.push(`<g class="head"><rect x="${r1(headX)}" y="${r1(spineY - headH / 2)}" width="${headW}" height="${headH}" rx="6"/>`
    + `${text('problem', headX + headW / 2, spineY - headH / 2 + 22, headLines, 'middle', 18)}</g>`);
  [[top, -1], [bottom, 1]].forEach(([side, dir]) => side.forEach((cat, j) => {
    const foot = firstFoot + j * step, len = dir < 0 ? hTop : hBot;
    // The rib's x at a given distance from the spine.
    const ribX = d => foot - d * SLANT;
    const g = [`<line class="rib-line" x1="${r1(foot)}" y1="${spineY}" x2="${r1(ribX(len))}" y2="${r1(spineY + dir * len)}"/>`];
    const tipY = spineY + dir * (len + 14);
    g.push(`<text class="cat" x="${r1(ribX(len))}" y="${r1(tipY + (dir > 0 ? 6 : 0))}" text-anchor="middle">${esc(cat.name)}</text>`);
    // Blocks run from the tip toward the spine above it, and from the spine toward the tip below it.
    let d = dir < 0 ? len - 10 : 12;
    let causeAt = null;
    for (const b of blocks(cat)) {
      const h = b.lines.length * LINE + 10;
      const [near, far] = dir < 0 ? [d - h, d] : [d, d + h];
      const twigY = spineY + dir * (dir < 0 ? near + 4 : far - 4);
      const firstY = dir < 0 ? spineY - far + 13 : spineY + near + 13;
      if (!b.sub) {
        // Text right-aligns where the rib is furthest left across the block, so no line touches the rib.
        const x = ribX(far) - 6;
        g.push(`<line class="twig" x1="${r1(x - width(b))}" y1="${r1(twigY)}" x2="${r1(ribX(Math.abs(twigY - spineY)))}" y2="${r1(twigY)}"/>`);
        g.push(text('cause', x, firstY, b.lines, 'end'));
        causeAt = { x: x - 14, y: twigY };
      } else {
        const x = causeAt.x;
        g.push(`<path class="twig sub" d="M${r1(x)},${r1(causeAt.y)} V${r1(twigY)} H${r1(x - width(b))}"/>`);
        g.push(text('sub', x - 6, firstY, b.lines, 'end'));
      }
      d += dir < 0 ? -h : h;
    }
    out.push(`<g class="rib ${dir < 0 ? 'top' : 'bottom'}" data-cat="${esc(cat.name)}">${g.join('')}</g>`);
  }));

  const svg = `<div class="scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">\n`
    + `${out.join('\n')}\n</svg></div>`
    + alt(`<p>Problem: ${esc(problem)}</p>`, cats.map(c => ({ title: c.name, items: c.causes })));
  return { svg, problems };
}

// ---------------------------------------------------------------------------------------------------
// The Cynefin text follows the line format of Mermaid's cynefin-beta, so text pastes across.
//
//   complex: Search relevance | New pricing model
//   confused: Bug or feature?
//   complex > complicated : pattern found

const DOMAINS = {
  complex: { name: 'Complex', response: 'probe → sense → respond', col: 0, row: 0 },
  complicated: { name: 'Complicated', response: 'sense → analyse → respond', col: 1, row: 0 },
  chaotic: { name: 'Chaotic', response: 'act → sense → respond', col: 0, row: 1 },
  clear: { name: 'Clear', response: 'sense → categorise → respond', col: 1, row: 1 },
  confused: { name: 'Confused', response: 'break it into parts that fit a domain' },
};
const ALIASES = { obvious: 'clear', simple: 'clear', disorder: 'confused', disordered: 'confused' };
const domainKey = s => { const k = s.trim().toLowerCase(); return ALIASES[k] ?? (DOMAINS[k] ? k : null); };

function parseCynefin(src, problems) {
  const items = Object.fromEntries(Object.keys(DOMAINS).map(k => [k, []]));
  const moves = [];
  src.split('\n').forEach((raw, i) => {
    const line = uncomment(raw).trim();
    const at = `line ${i + 1}`;
    let m;
    if (!line) return;
    if ((m = line.match(/^(\w+)\s*>\s*(\w+)\s*(?::\s*(.*))?$/))) {
      const [from, to] = [domainKey(m[1]), domainKey(m[2])];
      const label = (m[3] || '').trim();
      const bad = [[m[1], from], [m[2], to]].find(([, k]) => !k || k === 'confused');
      if (bad) problems.push(`${at}: ${bad[0]} is not a domain a move can join. Use complex, complicated, clear or chaotic`);
      else if (from === to) problems.push(`${at}: a move from ${m[1]} to itself has nowhere to go`);
      else if (moves.some(o => [o.from, o.to].sort().join() === [from, to].sort().join())) problems.push(`${at}: the map draws one move per pair of domains, so merge the two moves between ${DOMAINS[from].name} and ${DOMAINS[to].name}`);
      else if (label.length > 24) problems.push(`${at}: the move label is ${label.length} characters. Shorten it to 24`);
      else moves.push({ from, to, label });
    } else if ((m = line.match(/^(\w+)\s*:\s*(.*)$/))) {
      const key = domainKey(m[1]);
      if (!key) problems.push(`${at}: ${m[1]} is not a domain. Use complex, complicated, clear, chaotic or confused`);
      else items[key].push(...m[2].split('|').map(s => s.trim()).filter(Boolean));
    } else {
      problems.push(`${at}: "${line}" is not a domain line like clear: item | item, or a move like clear > chaotic : why`);
    }
  });
  return { items, moves };
}

// Draw an arrowhead at `to` that points away from `from`.
const arrowhead = ([fx, fy], [tx, ty]) => {
  const a = Math.atan2(ty - fy, tx - fx), p = (r, d) => `${r1(tx + Math.cos(a + r) * d)},${r1(ty + Math.sin(a + r) * d)}`;
  return `<polygon class="arrowhead" points="${r1(tx)},${r1(ty)} ${p(Math.PI - 0.45, 10)} ${p(Math.PI + 0.45, 10)}"/>`;
};
const tag = (cls, x, y, s) => {
  const w = Math.ceil(s.length * CHAR + 12);
  return `<g class="${cls}"><rect x="${r1(x - w / 2)}" y="${r1(y - 9)}" width="${w}" height="18" rx="3"/><text x="${r1(x)}" y="${r1(y + 4)}" text-anchor="middle">${esc(s)}</text></g>`;
};

export function renderCynefin(src, title = 'Cynefin map') {
  const problems = [];
  const { items, moves } = parseCynefin(src, problems);
  if (problems.length) return { svg: null, problems };

  const PAD = 24, QW = 340, G = 16, HEAD = 50, BH = 24, ROW = BH + 6, IN = 14;
  // Item badges flow in rows across a quadrant.
  const flow = list => {
    const rows = [[]];
    let used = 0;
    for (const s of list) {
      const w = Math.min(QW - 2 * IN, Math.ceil(s.length * CHAR + 18));
      if (used && used + 6 + w > QW - 2 * IN) { rows.push([]); used = 0; }
      if (used) used += 6;
      rows.at(-1).push({ s, w, x: used });
      used += w;
    }
    return rows;
  };
  const laid = Object.fromEntries(['complex', 'complicated', 'chaotic', 'clear'].map(k => [k, flow(items[k])]));
  const rowsH = (...ks) => Math.max(...ks.map(k => laid[k].length)) * ROW;
  const shown = items.confused.slice(0, 3), more = items.confused.length - shown.length;
  const blobLines = shown.length + (more > 0 ? 1 : 0);
  const rx = 108, ry = Math.max(40, (blobLines + 1) * 8 + 22);
  const K = ry + 40;
  const qTop = PAD + 24;
  const cx = PAD + QW + G / 2;
  const cy = qTop + HEAD + rowsH('complex', 'complicated') + K;
  const qBot = cy + K + rowsH('chaotic', 'clear') + HEAD;
  const W = 2 * QW + G + 2 * PAD, H = qBot + 28 + PAD;

  const out = [];
  out.push(`<text class="half" x="${PAD + QW / 2}" y="${PAD + 8}" text-anchor="middle">Unordered</text>`);
  out.push(`<text class="half" x="${cx + G / 2 + QW / 2}" y="${PAD + 8}" text-anchor="middle">Ordered</text>`);
  for (const [key, rows] of Object.entries(laid)) {
    const d = DOMAINS[key];
    const x = d.col ? cx + G / 2 : PAD;
    const [y, h] = d.row ? [cy + G / 2, qBot - cy - G / 2] : [qTop, cy - G / 2 - qTop];
    // The name and response sit on the outer edge, and the badges grow toward the middle.
    const nameY = d.row ? qBot - 28 : qTop + 22;
    const firstRow = d.row ? cy + K : qTop + HEAD;
    const g = [`<rect x="${r1(x)}" y="${r1(y)}" width="${QW}" height="${r1(h)}" rx="10"/>`,
      `<text class="name" x="${r1(x + IN)}" y="${r1(nameY)}">${d.name}</text>`,
      `<text class="response" x="${r1(x + IN)}" y="${r1(nameY + 17)}">${d.response}</text>`];
    rows.forEach((row, r) => row.forEach(b => {
      const bx = x + IN + b.x, by = firstRow + r * ROW;
      g.push(`<g class="item"><rect x="${r1(bx)}" y="${r1(by)}" width="${b.w}" height="${BH}" rx="${BH / 2}"/>`
        + `<text x="${r1(bx + b.w / 2)}" y="${r1(by + 16)}" text-anchor="middle">${esc(b.s)}</text></g>`);
    }));
    out.push(`<g class="domain" data-domain="${key}">${g.join('')}</g><!--/domain-->`);
  }

  // The cliff runs down the Chaotic and Clear boundary from below Confused to the bottom edge.
  const zig = [];
  for (let y = cy + K, i = 0; y <= qBot; y += 9, i++) zig.push(`${r1(cx + (i % 2 ? 5 : -5))},${r1(y)}`);
  out.push(`<polyline class="cliff" points="${zig.join(' ')}"/>`);
  out.push(`<text class="half" x="${cx}" y="${qBot + 20}" text-anchor="middle">cliff</text>`);

  const lines = [`<text class="name" x="${cx}" y="${r1(cy - (blobLines * 16) / 2 - 2)}" text-anchor="middle">Confused</text>`,
    ...[...shown.map(s => (s.length > 26 ? `${s.slice(0, 25)}…` : s)), ...(more > 0 ? [`+${more} more`] : [])]
      .map((s, i) => `<text x="${cx}" y="${r1(cy - (blobLines * 16) / 2 + 18 + i * 16)}" text-anchor="middle">${esc(s)}</text>`)];
  out.push(`<g class="confused"><ellipse cx="${cx}" cy="${r1(cy)}" rx="${rx}" ry="${ry}"/>${lines.join('')}</g>`);

  // A move between two domains in a row arcs over (or under) Confused. A move between two domains in a
  // column bows outward past Confused, and a diagonal move swings around one side of it.
  const labels = [];
  for (const mv of moves) {
    const a = DOMAINS[mv.from], b = DOMAINS[mv.to];
    let p, q, c, c2, at;
    const w = mv.label.length * CHAR + 12;
    if (a.row === b.row) {
      const s = a.row ? 1 : -1, y = cy + s * (ry - 10);
      [p, q] = [[cx + (a.col ? 1 : -1) * (rx + 40), y], [cx + (b.col ? 1 : -1) * (rx + 40), y]];
      c = [cx, cy + s * (ry + 56)];
      at = [cx, cy + s * (ry + 23)];
    } else if (a.col === b.col) {
      const s = a.col ? 1 : -1, x = cx + s * (G / 2 + QW / 2);
      [p, q] = [[x, cy + (a.row ? 1 : -1) * (K - 6)], [x, cy + (b.row ? 1 : -1) * (K - 6)]];
      c = [x + s * 40, cy];
      at = [s > 0 ? Math.max(x + 20, cx + rx + 8 + w / 2) : Math.min(x - 20, cx - rx - 8 - w / 2), cy];
    } else {
      const s = a.row === a.col ? 1 : -1; // Complex to Clear passes right of Confused, Complicated to Chaotic left.
      [p, q] = [[cx + (a.col ? 1 : -1) * 30, cy + (a.row ? 1 : -1) * (K - 6)], [cx + (b.col ? 1 : -1) * 30, cy + (b.row ? 1 : -1) * (K - 6)]];
      [c, c2] = [[cx + s * (rx + 70), p[1]], [cx + s * (rx + 70), q[1]]];
      at = [cx + s * (rx + 8 + w / 2), cy];
    }
    const curve = c2 ? `C${r1(c[0])},${r1(c[1])} ${r1(c2[0])},${r1(c2[1])}` : `Q${r1(c[0])},${r1(c[1])}`;
    out.push(`<path class="move" d="M${r1(p[0])},${r1(p[1])} ${curve} ${r1(q[0])},${r1(q[1])}"/>${arrowhead(c2 ?? c, q)}`);
    if (mv.label) labels.push(tag('move-label', at[0], at[1], mv.label));
  }
  out.push(...labels);

  const sw = (body) => `<svg class="swatch" viewBox="0 0 28 12" width="28" height="12" aria-hidden="true">${body}</svg>`;
  const legend = `<p class="legend"><span>${sw('<path class="move" d="M2,6 H20"/><polygon class="arrowhead" points="26,6 18,2 18,10"/>')} a move from one domain to another</span>`
    + `<span>${sw('<polyline class="cliff" points="2,2 7,10 12,2 17,10 22,2 26,8"/>')} the cliff, where complacency tips Clear into Chaotic</span></p>`;
  const order = ['clear', 'complicated', 'complex', 'chaotic', 'confused'];
  const groups = order.map(k => ({
    title: `${DOMAINS[k].name} · ${DOMAINS[k].response}`,
    items: [...items[k], ...moves.filter(mv => mv.from === k).map(mv => `Moves to ${DOMAINS[mv.to].name}${mv.label ? ` because ${mv.label}` : ''}`)],
  }));
  const svg = `<div class="scroll"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">\n`
    + `${out.join('\n')}\n</svg></div>${legend}${alt('', groups)}`;
  return { svg, problems };
}

// ---------------------------------------------------------------------------------------------------
// An iceberg has four bands. Events sit above the waterline, and the three causes sit below it.
//
//   events: Checkout failed for 40 minutes
//   patterns: Errors spike every Monday | Retries double the load

const LAYERS = {
  events: { name: 'Events', q: 'What happened?' },
  patterns: { name: 'Patterns', q: 'What keeps happening?' },
  structures: { name: 'Structures', q: 'What causes the pattern?' },
  models: { name: 'Mental models', q: 'What beliefs keep the structure in place?' },
};

export function renderIceberg(src, title = 'Iceberg') {
  const problems = [];
  const items = Object.fromEntries(Object.keys(LAYERS).map(k => [k, []]));
  src.split('\n').forEach((raw, i) => {
    const line = uncomment(raw).trim();
    const m = line.match(/^([\w ]+?)\s*:\s*(.*)$/);
    if (!line) return;
    const key = m && (m[1].toLowerCase() === 'mental models' ? 'models' : m[1].toLowerCase());
    if (!m) problems.push(`line ${i + 1}: "${line}" is not a layer line like events: item | item`);
    else if (!LAYERS[key]) problems.push(`line ${i + 1}: ${m[1]} is not a layer. Use events, patterns, structures or mental models`);
    else items[key].push(...m[2].split('|').map(s => s.trim()).filter(Boolean));
  });
  if (!problems.length && !Object.values(items).some(l => l.length)) problems.push('the iceberg has no layers. Add a line like events: Checkout failed for 40 minutes');
  if (problems.length) return { svg: null, problems };
  const band = k => `<div class="band ${k}"><b>${LAYERS[k].name}</b><span class="q">${LAYERS[k].q}</span>`
    + `${items[k].length ? altList(items[k]) : ''}</div>`;
  return { svg: `<div class="berg" role="group" aria-label="${esc(title)}">${band('events')}<p class="waterline"><span>waterline</span></p>`
    + `${['patterns', 'structures', 'models'].map(band).join('')}</div>`, problems };
}

// ---------------------------------------------------------------------------------------------------
// A story map holds the backbone of activities and their steps, then one slice of stories per release.
//
//   Find a product: Search | Browse
//   --- Walking skeleton
//   Search: Keyword search

export function renderStorymap(src, title = 'Story map') {
  const problems = [];
  const activities = [], steps = new Map(), releases = [];
  src.split('\n').forEach((raw, i) => {
    const line = uncomment(raw).trim();
    const at = `line ${i + 1}`;
    let m;
    if (!line) return;
    if ((m = line.match(/^---+\s*(.*)$/))) {
      if (!m[1]) problems.push(`${at}: a release line needs a name, like --- Walking skeleton`);
      else releases.push({ name: m[1], stories: new Map() });
    } else if ((m = line.match(/^([^:|]+):\s*(.*)$/))) {
      const name = m[1].trim(), list = m[2].split('|').map(s => s.trim()).filter(Boolean);
      if (!releases.length) {
        for (const s of list) if (steps.has(s)) problems.push(`${at}: the step ${s} appears twice. Give each step its own name`);
        list.forEach(s => steps.set(s, []));
        activities.push({ name, steps: list });
      } else if (!steps.has(name)) {
        problems.push(`${at}: ${name} is not a step. Use a step from the backbone lines at the top`);
      } else {
        const r = releases.at(-1);
        r.stories.set(name, [...(r.stories.get(name) ?? []), ...list]);
        steps.get(name).push(...list.map(s => `${s} · ${r.name}`));
      }
    } else {
      problems.push(`${at}: "${line}" is not an activity line like Find a product: Search | Browse, a release line like --- Walking skeleton, or a step line like Search: Keyword search`);
    }
  });
  if (!activities.length) problems.push('the story map has no activities. Start with a line like Find a product: Search | Browse');
  if (problems.length) return { svg: null, problems };
  const all = activities.flatMap(a => a.steps);
  const ul = list => (list?.length ? `<ul>${list.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : '');
  const table = `<table aria-label="${esc(title)}"><thead>`
    + `<tr><td></td>${activities.map(a => `<th scope="colgroup" colspan="${a.steps.length}" class="activity">${esc(a.name)}</th>`).join('')}</tr>`
    + `<tr><td></td>${all.map(s => `<th scope="col" class="step">${esc(s)}</th>`).join('')}</tr></thead><tbody>`
    + releases.map(r => `<tr><th scope="row" class="release">${esc(r.name)}</th>${all.map(s => `<td>${ul(r.stories.get(s))}</td>`).join('')}</tr>`).join('')
    + '</tbody></table>';
  const groups = activities.map(a => ({ title: a.name, items: a.steps.map(s => ({ text: s, children: steps.get(s) })) }));
  return { svg: `<div class="scroll">${table}</div>${alt('', groups)}`, problems };
}
