// Draw thinking frameworks from text: an Ishikawa fishbone, a Cynefin map, an iceberg and a story map.
//
// Each renderer takes the text of a <script type="text/<kind>"> block and the figure's caption, and
// returns { svg, problems } like renderDiagram does. The markup is the picture plus a
// <details class="alt"> text version built from the same parsed data, which the phone layout shows
// instead of a picture that can't reflow.

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = n => Math.round(n * 10) / 10;
const CHAR = 7.2;

// Greedy word wrap at `n` characters a line. A word longer than a line gets a line of its own and is cut.
export const wrap = (s, n) => {
  const out = [];
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const last = out.length - 1;
    if (last >= 0 && out[last].length + 1 + word.length <= n) out[last] += ` ${word}`;
    else for (let i = 0; i < word.length; i += n) out.push(word.slice(i, i + n));
  }
  return out.length ? out : [''];
};

// One <details open> per group, each listing its items. An item is a string or { text, children }.
const altList = items => `<ul>${items.map(i => typeof i === 'string' ? `<li>${esc(i)}</li>`
  : `<li>${esc(i.text)}${i.children.length ? altList(i.children) : ''}</li>`).join('')}</ul>`;
const alt = (intro, groups) => `<details class="alt"><summary>As text</summary>${intro}`
  + groups.map(g => `<details open><summary>${esc(g.title)}</summary>${g.items.length ? altList(g.items) : '<p>Nothing listed yet.</p>'}</details>`).join('')
  + '</details>';

// Multi-line SVG text. `anchor` is start, middle or end, and the first baseline sits at y.
const text = (cls, x, y, lines, anchor, lh = 17) => `<text class="${cls}" x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}">`
  + lines.map((l, i) => `<tspan x="${r1(x)}" dy="${i ? lh : 0}">${esc(l)}</tspan>`).join('') + '</text>';

// ---------------------------------------------------------------------------------------------------
// Ishikawa (fishbone)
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
    const line = raw.replace(/\s+#\s.*$|^\s*#.*$/, '').trimEnd();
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
