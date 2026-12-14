// Draw a sequence diagram from text, so nobody computes lifeline coordinates by hand.
//
//   user = Browser [actor]
//   app  = Web app
//   user -> app : GET /login
//   app ..> user : 302 to /authorize
//
// A participant is `id = Label [external|store|actor]`, and participants sit left to right in the order
// they are written. `->` is a call, `-->` is an asynchronous message and `..>` is a reply.
//
// renderSequence returns the markup figure.diagram styles, plus one line per problem. The svg is null
// when the text can't be laid out at all.

const CHAR = 7.2, PAD = 24, HEAD_H = 36, MAX = 40;
const KINDS = new Set(['external', 'store', 'actor']);
const ARROWS = { '->': 'sync', '-->': 'async', '..>': 'reply' };
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = n => Math.round(n * 10) / 10;
const sum = a => a.reduce((x, y) => x + y, 0);
// A label broken into lines of at most `chars` characters, at spaces.
const wrap = (s, chars) => s.split(/\s+/).reduce((ls, w) => {
  if (ls.length && ls.at(-1).length + 1 + w.length <= chars) ls[ls.length - 1] += ` ${w}`;
  else ls.push(w);
  return ls;
}, []);
const texts = (lines, cls, x, y) => lines.map((l, k) => `<text class="${cls}" x="${r1(x)}" y="${y + 16 * k}">${esc(l)}</text>`).join('');

function parse(src, problems) {
  const parts = new Map(), steps = [], open = [];
  let n = 0;
  // A step lands in the innermost open frame's current block, or at the top level.
  const add = step => (open.at(-1)?.blocks.at(-1).steps ?? steps).push(step);
  src.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const at = `line ${i + 1}`;
    let m;
    if (!line || line.startsWith('#')) return;
    if ((m = line.match(/^(?:@(\S+)\s+)?([\w-]+)\s+(-->|\.\.>|->)\s+([\w-]+)(?:\s*:\s*(.*))?$/))) {
      add({ type: 'msg', line: i + 1, n: ++n, time: m[1], from: m[2], to: m[4], kind: ARROWS[m[3]], label: (m[5] || '').trim() });
    } else if ((m = line.match(/^([\w-]+)\s*=\s*(.+?)(?:\s*\[([^\]]*)\])?$/))) {
      const kinds = m[3] ? m[3].split(/\s+/).filter(Boolean) : [];
      const bad = kinds.find(k => !KINDS.has(k));
      if (bad) problems.push(`${at}: [${bad}] is not a participant kind. Use ${[...KINDS].join(', ')}`);
      if (parts.has(m[1])) problems.push(`${at}: participant "${m[1]}" is defined twice`);
      parts.set(m[1], { id: m[1], label: m[2].trim(), kinds });
    } else if ((m = line.match(/^note\s+([\w-]+)(?:\s+([\w-]+))?\s*:\s*(.+)$/))) {
      add({ type: 'note', line: i + 1, ids: m[2] ? [m[1], m[2]] : [m[1]], label: m[3].trim() });
    } else if ((m = line.match(/^(alt|opt|loop|par)\b\s*(.*)$/))) {
      const frame = { type: 'frame', kw: m[1], cond: m[2], line: i + 1, blocks: [{ kw: m[1], cond: m[2], steps: [] }] };
      add(frame);
      open.push(frame);
    } else if ((m = line.match(/^(else|and)\b\s*(.*)$/))) {
      const frame = open.at(-1);
      if (!frame || frame.kw !== { else: 'alt', and: 'par' }[m[1]]) problems.push(`${at}: "${m[1]}" belongs inside ${m[1] === 'else' ? 'alt' : 'par'}`);
      else frame.blocks.push({ kw: m[1], cond: m[2], steps: [] });
    } else if (line === 'end') {
      if (!open.pop()) problems.push(`${at}: "end" closes no frame`);
    } else {
      problems.push(`${at}: "${line}" is not a participant, a message, a note or a frame line`);
    }
  });
  return { parts, steps, unclosed: open };
}

// How many frames nest inside a frame, at most.
const depth = f => Math.max(0, ...f.blocks.flatMap(b => b.steps.filter(s => s.type === 'frame').map(c => 1 + depth(c))));

// A legend entry for each arrow and participant kind the diagram uses, with a sample drawn the same way.
const KEYS = [
  ['sync', '<g class="msg sync"><path class="line" d="M2,6 H30"/><path class="head" d="M30,6 l-9,-4.5 v9 z"/></g>', 'call, which opens an activation'],
  ['async', '<g class="msg async"><path class="line" d="M2,6 H30"/><path class="head open" d="M21,1.5 L30,6 L21,10.5"/></g>', 'async message'],
  ['reply', '<g class="msg reply"><path class="line" d="M2,6 H30"/><path class="head open" d="M21,1.5 L30,6 L21,10.5"/></g>', 'reply, which closes the activation'],
  ['external', '<g class="part external"><rect x="2" y="1" width="28" height="10" rx="2"/></g>', 'external system'],
  ['store', '<g class="part store"><path d="M4,3 a12,2 0 0 1 24,0 v6 a12,2 0 0 1 -24,0 z"/></g>', 'data store'],
  ['actor', '<g class="part actor"><circle cx="16" cy="3" r="2"/><path class="figure" d="M16,5 v3 l-3,3 M16,8 l3,3 M13,6.5 h6"/></g>', 'person'],
];
const legend = (flat, parts) => {
  const used = new Set([...flat.map(s => s.kind), ...parts.flatMap(p => p.kinds)]);
  return `<div class="legend">${KEYS.filter(([k]) => used.has(k)).map(([, sample, text]) =>
    `<span><svg class="sequence" width="32" height="12" viewBox="0 0 32 12" aria-hidden="true">${sample}</svg>${text}</span>`).join('')}</div>`;
};

// The text alternative: an ordered list of messages, with each frame as a headed group.
const listItems = (steps, parts) => steps.map(s => {
  if (s.type === 'frame') return `<li class="frame">${s.blocks.map(b => `<b>${esc(b.kw)}${b.cond ? ` [${esc(b.cond)}]` : ''}</b><ol>${listItems(b.steps, parts)}</ol>`).join('')}</li>`;
  if (s.type === 'note') return `<li class="note">Note on ${s.ids.map(id => esc(parts.get(id).label)).join(' and ')}: ${esc(s.label)}</li>`;
  const tag = s.kind === 'sync' ? '' : ` (${s.kind})`;
  return `<li value="${s.n}">${s.time ? `[${esc(s.time)}] ` : ''}${esc(parts.get(s.from).label)} → ${esc(parts.get(s.to).label)}${tag}: ${esc(s.label)}</li>`;
}).join('');

export function renderSequence(src, title = 'Sequence diagram') {
  const problems = [];
  const { parts, steps, unclosed } = parse(src, problems);
  const flat = [];
  const gather = ss => ss.forEach(s => s.type === 'frame' ? s.blocks.forEach(b => gather(b.steps)) : flat.push(s));
  gather(steps);
  for (const s of flat) for (const id of s.ids ?? [s.from, s.to]) if (!parts.has(id)) problems.push(`line ${s.line}: "${id}" is not a participant. Define it as ${id} = Label`);
  if (!parts.size) problems.push('the sequence has no participants');
  if (problems.length) return { svg: null, problems };
  for (const f of unclosed) problems.push(`"${f.kw}" on line ${f.line} has no end. Close every alt, opt, loop and par with end`);
  if (parts.size > 6) problems.push(`${parts.size} participants is too many, because a phone scrolls a wide diagram sideways. Keep a sequence to 6, and split the rest into a second one`);
  const count = flat.filter(s => s.type === 'msg').length;
  if (count > 30) problems.push(`${count} messages is too many to follow. Keep a sequence to 30, and split the rest into a second one`);
  for (const s of flat) if (s.label.length > MAX) problems.push(`line ${s.line}: the label is ${s.label.length} characters. Shorten it to ${MAX}, and move the detail to a note or the prose`);

  const list = [...parts.values()];
  const col = new Map(list.map((p, i) => [p.id, i]));
  const hw = list.map(p => Math.max(96, Math.ceil(p.label.length * CHAR + 24 + (p.kinds.includes('actor') ? 16 : 0))));
  const gap = hw.slice(1).map((w, i) => hw[i] / 2 + w / 2 + 24);
  // A self-call's label and a note on one lifeline sit right of it, so they need room before the next
  // lifeline, or a right margin on the last one. A note on two lifelines overhangs each by 20px.
  let right = hw.at(-1) / 2;
  for (const s of flat) {
    const ends = s.type === 'msg' ? [s.from, s.to] : [s.ids[0], s.ids.at(-1)];
    const [i, j] = ends.map(id => col.get(id)).sort((a, b) => a - b);
    const width = Math.min(s.label.length, MAX) * CHAR;
    if (i === j) {
      if (i === gap.length) right = Math.max(right, width + 64);
      else gap[i] = Math.max(gap[i], width + 64);
      continue;
    }
    const need = s.type === 'note' ? width - 24 : width + 56, have = sum(gap.slice(i, j));
    if (need > have) for (let k = i; k < j; k++) gap[k] += (need - have) / (j - i);
  }
  const outer = Math.max(0, ...steps.filter(s => s.type === 'frame').map(f => 1 + depth(f)));
  // An @time prefix on any message adds a column of times on the left.
  const timeW = Math.max(0, ...flat.filter(s => s.time).map(s => s.time.length * CHAR + 16));
  const x = [Math.round(PAD + timeW + outer * 8 + hw[0] / 2)];
  gap.forEach(g => x.push(x.at(-1) + Math.ceil(g)));

  // Each lifeline keeps a stack of the y where each of its open activations began. A bar at depth d
  // spans x + 5d - 10 to x + 5d, so a nested bar sits 5px right of the one it is in.
  const stack = list.map(() => []), bars = [], out = [], boxes = [], open = [];
  let far = x.at(-1) + right;
  // Every open frame grows to cover what is drawn inside it.
  const touch = (lo, hi) => open.forEach(f => { f.lo = Math.min(f.lo, lo); f.hi = Math.max(f.hi, hi); });
  const edge = (i, right) => { const d = stack[i].length; return d ? x[i] + 5 * d - (right ? 0 : 10) : x[i]; };
  const close = (i, y) => { const d = stack[i].length, y0 = stack[i].pop(); bars.push(`<rect class="act" x="${x[i] + 5 * d - 10}" y="${y0}" width="10" height="${y - y0}"/>`); };
  let y = PAD + HEAD_H + 20;

  const badge = (s, cx, cy) => `<circle cx="${cx}" cy="${cy}" r="9"/><text class="n" x="${cx}" y="${cy}">${s.n}</text>`
    + (s.time ? `<text class="time" x="${PAD}" y="${cy}">${esc(s.time)}</text>` : '');
  // A self-call leaves the right edge of the open bar, loops 28px out, and comes back into a short
  // nested bar. The nested bar closes at once, so a later reply still answers the outer call.
  const self = (s, i) => {
    const lines = wrap(s.label, MAX), y1 = y + 10, y2 = y1 + 8 + lines.length * 16, a = edge(i, true);
    if (s.kind === 'reply' && stack[i].length) close(i, y1);
    const b = s.kind === 'sync' ? x[i] + 5 * (stack[i].length + 1) : a;
    if (s.kind === 'sync') bars.push(`<rect class="act" x="${b - 10}" y="${y2 - 6}" width="10" height="16"/>`);
    touch(x[i], a + 38 + Math.min(s.label.length, MAX) * CHAR);
    out.push(`<g class="msg ${s.kind}" data-n="${s.n}"><path class="line" d="M${a},${y1} L${a + 28},${y1} L${a + 28},${y2} L${b},${y2}"/>${head(s, b, y2, -1)}`
      + `${badge(s, a + 12, y1)}${texts(lines, 'label self', a + 38, (y1 + y2) / 2 - (lines.length - 1) * 8)}</g>`);
    y += lines.length * 16 + 34;
  };
  const head = (s, b, yA, dir) => s.kind === 'sync'
    ? `<path class="head" d="M${b},${yA} l${-dir * 9},-4.5 v9 z"/>`
    : `<path class="head open" d="M${b - dir * 9},${yA - 4.5} L${b},${yA} L${b - dir * 9},${yA + 4.5}"/>`;

  const message = s => {
    const i = col.get(s.from), j = col.get(s.to), dir = Math.sign(j - i) || 1;
    if (i === j) return self(s, i);
    const lines = wrap(s.label, Math.max(8, Math.floor((Math.abs(x[j] - x[i]) - 56) / CHAR)));
    const yA = y + 8 + lines.length * 16;
    const a = edge(i, dir > 0);
    if (s.kind === 'reply') {
      if (stack[i].length) close(i, yA);
      else problems.push(`message ${s.n} is a reply from "${s.from}", which has no open activation. Reply with ..> only after a call with ->`);
    }
    if (s.kind === 'sync') stack[j].push(yA);
    const b = edge(j, dir < 0);
    touch(x[i], x[j]);
    out.push(`<g class="msg ${s.kind}" data-n="${s.n}"><path class="line" d="M${a},${yA} L${b},${yA}"/>${head(s, b, yA, dir)}${badge(s, a + dir * 12, yA)}`
      + `${texts(lines, 'label', (a + b) / 2, y + 8)}</g>`);
    y += lines.length * 16 + 22;
  };

  // Branches of an alt are alternatives, so each branch starts from the activations the alt began with.
  // A frame pads 12px past what it holds, and 8px more for each frame nested inside it.
  const frame = f => {
    const before = stack.map(st => [...st]), k = boxes.push('') - 1, top = y, dividers = [];
    const pad = 12 + 8 * depth(f), tab = f.kw.length * CHAR + 16;
    const rec = { lo: Infinity, hi: -Infinity };
    open.push(rec);
    y += 28;
    f.blocks.forEach((block, n) => {
      if (n) {
        if (f.kw === 'alt') stack.forEach((st, i) => {
          let same = 0;
          while (same < st.length && st[same] === before[i][same]) same++;
          while (st.length > same) close(i, y);
          for (let d = same; d < before[i].length; d++) st.push(y);
        });
        dividers.push({ y: y + 4, cond: block.cond });
        y += 24;
      }
      walk(block.steps);
    });
    open.pop();
    if (rec.lo === Infinity) Object.assign(rec, { lo: x[0], hi: x[0] });
    touch(rec.lo, rec.hi);
    const cond = c => c ? `[${c}]` : '';
    const fx = rec.lo - pad, fw = Math.ceil(Math.max(rec.hi + pad - fx, tab + 20 + cond(f.cond).length * CHAR));
    far = Math.max(far, fx + fw);
    y += 12;
    boxes[k] = `<g class="frame"><rect x="${r1(fx)}" y="${top + 4}" width="${fw}" height="${y - top - 8}"/>`
      + `<path class="tab" d="M${r1(fx)},${top + 4} h${r1(tab)} v12 l-6,6 h${r1(6 - tab)} z"/>`
      + `<text class="kw" x="${r1(fx + 8)}" y="${top + 13}">${esc(f.kw)}</text><text class="cond" x="${r1(fx + tab + 8)}" y="${top + 13}">${esc(cond(f.cond))}</text>`
      + dividers.map(d => `<line class="divider" x1="${r1(fx)}" y1="${d.y}" x2="${r1(fx + fw)}" y2="${d.y}"/>${d.cond ? `<text class="cond" x="${r1(fx + 8)}" y="${d.y + 12}">${esc(cond(d.cond))}</text>` : ''}`).join('')
      + '</g>';
  };
  const note = s => {
    const [i, j] = s.ids.map(id => col.get(id)).sort((a, b) => a - b);
    const w = Math.ceil(Math.min(s.label.length, MAX) * CHAR + 16);
    const [bx, bw] = s.ids.length > 1 ? [x[i] - 20, Math.max(w, x[j] - x[i] + 40)] : [x[i] + 5 * stack[i].length + 8, w];
    const lines = wrap(s.label, Math.floor((bw - 16) / CHAR)), h = lines.length * 16 + 8;
    touch(bx, bx + bw);
    out.push(`<g class="note"><path d="M${bx},${y + 6} h${bw - 8} l8,8 v${h - 8} h${-bw} z"/>${texts(lines, 'label', bx + 8, y + 18)}</g>`);
    y += h + 16;
  };
  const walk = ss => ss.forEach(s => (s.type === 'frame' ? frame : s.type === 'msg' ? message : note)(s));
  walk(steps);
  y += 8;
  stack.forEach((st, i) => { while (st.length) close(i, y); });

  const heads = list.map((p, i) => {
    const [l, w] = [r1(x[i] - hw[i] / 2), hw[i]];
    const shape = p.kinds.includes('store')
      ? `<path d="M${l},${PAD + 6} a${w / 2},6 0 0 1 ${w},0 v${HEAD_H - 12} a${w / 2},6 0 0 1 ${-w},0 z M${l},${PAD + 6} a${w / 2},6 0 0 0 ${w},0"/>`
      : `<rect x="${l}" y="${PAD}" width="${w}" height="${HEAD_H}" rx="6"/>`;
    const actor = p.kinds.includes('actor');
    const figure = actor ? `<circle cx="${l + 14}" cy="${PAD + 10}" r="4"/><path class="figure" d="M${l + 14},${PAD + 14} v10 l-5,7 M${l + 14},${PAD + 24} l5,7 M${l + 8},${PAD + 18} h12"/>` : '';
    return `<g class="${['part', ...p.kinds].join(' ')}">${shape}${figure}`
      + `<text x="${r1(x[i] + (actor ? 8 : 0))}" y="${PAD + HEAD_H / 2 + (p.kinds.includes('store') ? 3 : 0)}">${esc(p.label)}</text></g>`;
  });
  const lives = x.map(lx => `<line class="life" x1="${r1(lx)}" y1="${PAD + HEAD_H}" x2="${r1(lx)}" y2="${y}"/>`);
  const W = Math.ceil(far + PAD), H = y + PAD;
  const svg = `<div class="scroll"><svg class="sequence" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">\n`
    + `${[...lives, ...bars, ...boxes, ...out, ...heads].join('\n')}\n</svg></div>`
    + legend(flat, list)
    + `<details class="alt"><summary>As text</summary><ol>${listItems(steps, parts)}</ol></details>`;
  return { svg, problems };
}
