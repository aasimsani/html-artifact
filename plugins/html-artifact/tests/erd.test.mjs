import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const BODY = `
<div class="erd" data-id="shop">
  <table class="entity" data-name="organizations"><caption>organizations</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="name"><td>name</td><td>text</td></tr>
  </table>
  <table class="entity" data-name="customers"><caption>customers</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="org_id" data-ref="organizations.id" data-card="1:n"><td>org_id</td><td>uuid</td></tr>
  </table>
  <table class="entity" data-name="orders"><caption>orders</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="customer_id" data-ref="customers.id"><td>customer_id</td><td>uuid</td></tr>
  </table>
  <table class="entity" data-name="products"><caption>products</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
  </table>
</div>`;

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

test('auto mode inlines the erd component', () => {
  const fx = fixture(doc(BODY));
  assert.match(readFileSync(fx.file, 'utf8'), /data-component="erd"/);
});

test('an erd page passes verify in both themes at both widths', async () => {
  const fx = fixture(doc(BODY));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

test('there is one connector per ref row, with endpoints near the right rows', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => {
    const erd = document.querySelector('.erd');
    const edges = HA.erd.edges(erd);
    const rect = sel => document.querySelector(sel).getBoundingClientRect();
    const near = (y, box) => y >= box.top - 2 && y <= box.bottom + 2;
    const custOrgRow = rect('.entity[data-name=customers] tr[data-col=org_id]');
    const orgIdRow = rect('.entity[data-name=organizations] tr[data-col=id]');
    const ordCustRow = rect('.entity[data-name=orders] tr[data-col=customer_id]');
    const custIdRow = rect('.entity[data-name=customers] tr[data-col=id]');
    return {
      count: edges.length,
      orgEdgeOk: edges.some(e => near(e.y1, custOrgRow) && near(e.y2, orgIdRow)),
      ordEdgeOk: edges.some(e => near(e.y1, ordCustRow) && near(e.y2, custIdRow)),
    };
  })()`);
  await p.close();
  assert.equal(r.count, 2);
  assert.ok(r.orgEdgeOk, 'customers.org_id should connect to organizations.id');
  assert.ok(r.ordEdgeOk, 'orders.customer_id should connect to customers.id');
});

test('clicking an entity dims entities unrelated to it', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => {
    document.querySelector('.entity[data-name=customers] caption').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const dim = n => document.querySelector('.entity[data-name=' + n + ']').classList.contains('dim');
    const focus = n => document.querySelector('.entity[data-name=' + n + ']').classList.contains('focus');
    return { customers: dim('customers'), organizations: dim('organizations'), orders: dim('orders'), products: dim('products'), focusedCustomers: focus('customers') };
  })()`);
  await p.close();
  assert.equal(r.focusedCustomers, true);
  assert.equal(r.customers, false);
  assert.equal(r.organizations, false);
  assert.equal(r.orders, false);
  assert.equal(r.products, true);
});

test('the search box highlights matching columns only', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => {
    const input = document.querySelector('.erd .search input');
    input.value = 'customer_id';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return [...document.querySelectorAll('.erd tr.match')].map(t => t.dataset.col);
  })()`);
  await p.close();
  assert.deepEqual(r, ['customer_id']);
});

test('focus and search state survive a reload', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  await p.eval(`(() => {
    document.querySelector('.entity[data-name=customers] caption').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const input = document.querySelector('.erd .search input');
    input.value = 'org';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await p.close();
  const again = await browser.open(fx.url);
  const r = await again.eval(`(() => ({
    focused: document.querySelector('.entity[data-name=customers]').classList.contains('focus'),
    dimmed: document.querySelector('.entity[data-name=products]').classList.contains('dim'),
    search: document.querySelector('.erd .search input').value,
  }))()`);
  await again.close();
  assert.equal(r.focused, true);
  assert.equal(r.dimmed, true);
  assert.equal(r.search, 'org');
});

// Every P2 feature at once: crow's-foot cards, a nullable FK, a unique FK, a composite FK, subtypes,
// a polymorphic association, a self-reference and two groups.
const RICH = `
<div class="erd" data-id="rich">
  <table class="entity" data-name="parties" data-subtypes="people companies" data-split="disjoint total" data-by="kind" data-group="Identity"><caption>parties</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="kind"><td>kind</td><td data-enum="person,company">person | company</td></tr>
  </table>
  <table class="entity" data-name="people" data-group="Identity"><caption>people</caption>
    <tr data-col="id" data-pk data-ref="parties.id" data-card="1:0..1"><td>id</td><td>uuid</td></tr>
    <tr data-col="manager_id" data-ref="people.id" data-null><td>manager_id</td><td>uuid</td></tr>
  </table>
  <table class="entity" data-name="companies" data-group="Identity"><caption>companies</caption>
    <tr data-col="id" data-pk data-ref="parties.id" data-card="1:0..1"><td>id</td><td>uuid</td></tr>
    <tr data-col="vat" data-uk data-null><td>vat</td><td>text</td></tr>
  </table>
  <table class="entity" data-name="products" data-group="Catalog"><caption>products</caption>
    <tr data-col="sku" data-pk><td>sku</td><td>text</td></tr>
    <tr data-col="region" data-pk><td>region</td><td>text</td></tr>
  </table>
  <table class="entity" data-name="orders" data-group="Catalog"><caption>orders</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="party_id" data-ref="parties.id" data-card="1:1..*" data-ix><td>party_id</td><td>uuid</td></tr>
  </table>
  <table class="entity" data-name="order_items" data-group="Catalog"><caption>order_items</caption>
    <tr data-col="order_id" data-pk data-ref="orders.id"><td>order_id</td><td>uuid</td></tr>
    <tr data-col="sku" data-ref="products.sku,region"><td>sku</td><td>text</td></tr>
    <tr data-col="region" data-ref-part><td>region</td><td>text</td></tr>
  </table>
  <table class="entity" data-name="comments" data-group="Catalog"><caption>comments</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="subject_id" data-ref="orders.id|products.sku" data-poly="subject_type"><td>subject_id</td><td>uuid</td></tr>
  </table>
</div>`;

const ofEdges = `[...document.querySelectorAll('.erd .lines path.edge')].map(p => ({
  row: p.dataset.row, target: p.dataset.target, d: p.getAttribute('d'), cls: p.getAttribute('class'),
  start: (p.getAttribute('marker-start') || '').replace(/^url\\(#[\\w-]*?-(?=(one|zero))/, '').replace(/\\)$/, ''),
  end: (p.getAttribute('marker-end') || '').replace(/^url\\(#[\\w-]*?-(?=(one|zero))/, '').replace(/\\)$/, ''),
}))`;

test("each FK line ends in crow's-foot markers for its card, child end first", async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => ({
    edges: ${ofEdges},
    markers: [...document.querySelectorAll('.erd .lines marker')].map(m => [m.id.replace(/^.*?-(?=(one|zero))/, ''), m.getAttribute('orient'), m.getAttribute('markerUnits')]),
  }))()`);
  await p.close();
  const cust = r.edges.find(e => e.row === 'customers');
  const ord = r.edges.find(e => e.row === 'orders');
  assert.deepEqual([cust.start, cust.end], ['zero-many', 'one'], 'legacy 1:n');
  assert.deepEqual([ord.start, ord.end], ['zero-many', 'one'], 'a NOT NULL FK without a card');
  for (const [, orient, units] of r.markers) assert.deepEqual([orient, units], ['auto-start-reverse', 'userSpaceOnUse']);
});

test('desktop places parents left of children, and the phone stacks them in rank order', async () => {
  const fx = fixture(doc(BODY));
  const col = `n => getComputedStyle(document.querySelector('.entity[data-name=' + n + ']')).gridColumnStart`;
  const top = `n => document.querySelector('.entity[data-name=' + n + ']').getBoundingClientRect().top`;
  const desk = await browser.open(fx.url);
  const d = await desk.eval(`(() => { const col = ${col}; return ['organizations', 'customers', 'orders'].map(col); })()`);
  await desk.close();
  assert.deepEqual(d, ['1', '2', '3']);
  const phone = await browser.open(fx.url, { width: 390 });
  const ph = await phone.eval(`(() => { const top = ${top}; return ['organizations', 'customers', 'orders'].map(top); })()`);
  await phone.close();
  assert.ok(ph[0] < ph[1] && ph[1] < ph[2], JSON.stringify(ph));
});

test('lines run horizontal, vertical, horizontal, and lines in one gap take separate lanes', async () => {
  const fx = fixture(doc(RICH));
  const p = await browser.open(fx.url);
  const r = await p.eval(ofEdges);
  await p.close();
  // Only horizontal runs, vertical runs and rounded corners, starting and ending horizontally at a table.
  for (const e of r) assert.match(e.d, /^M[-\d.]+,[-\d.]+H[-\d.]+(Q[-\d., ]+[HV][-\d.]+)*$/, e.d);
  const lanes = r.map(e => e.d.match(/V/) && Number(e.d.match(/Q([-\d.]+),/)?.[1] ?? e.d.match(/H([-\d.]+)V/)[1]));
  const intoOrders = r.filter(e => e.target === 'orders' || e.target === 'parties').map((e, i) => lanes[r.indexOf(e)]);
  assert.equal(new Set(intoOrders).size, intoOrders.length, JSON.stringify(intoOrders));
});

test('cards, composite FKs, polymorphic refs and self-references each draw one line', async () => {
  const fx = fixture(doc(RICH));
  const p = await browser.open(fx.url);
  const r = await p.eval(ofEdges);
  await p.close();
  const find = (row, target) => r.filter(e => e.row === row && e.target === target);
  assert.deepEqual([find('orders', 'parties')[0].start, find('orders', 'parties')[0].end], ['one-many', 'one']);
  assert.equal(find('order_items', 'products').length, 1, 'a composite FK draws once');
  assert.deepEqual([find('people', 'people')[0].start, find('people', 'people')[0].end], ['zero-many', 'zero-one'], 'a nullable self-reference');
  const poly = [...find('comments', 'orders'), ...find('comments', 'products')];
  assert.equal(poly.length, 2);
  for (const e of poly) assert.match(e.cls, /\bpoly\b/);
});

test('subtypes hang off a split circle, with a double line when the split is total', async () => {
  const fx = fixture(doc(RICH));
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => {
    const col = n => +getComputedStyle(document.querySelector('.entity[data-name=' + n + ']')).gridColumnStart;
    const split = document.querySelector('.erd .lines .split');
    return {
      mark: split?.querySelector('text')?.textContent,
      total: split?.querySelectorAll('.total').length,
      legs: split?.querySelectorAll('.leg').length,
      cols: [col('parties'), col('people'), col('companies')],
    };
  })()`);
  await p.close();
  assert.equal(r.mark, 'd');
  assert.equal(r.total, 2, 'two parallel lines say total');
  assert.equal(r.legs, 2);
  assert.ok(r.cols[1] > r.cols[0] && r.cols[2] > r.cols[0], JSON.stringify(r.cols));
});

test('the gutter names PK, FK, UK and IX, and a nullable type ends in ?', async () => {
  const fx = fixture(doc(RICH));
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => {
    const gutter = sel => getComputedStyle(document.querySelector(sel), '::before').content.replace(/"/g, '').trim();
    const after = sel => getComputedStyle(document.querySelector(sel), '::after').content;
    return {
      pk: gutter('.entity[data-name=parties] tr[data-col=id]'),
      pkfk: gutter('.entity[data-name=people] tr[data-col=id]'),
      ukNull: gutter('.entity[data-name=companies] tr[data-col=vat]'),
      fkIx: gutter('.entity[data-name=orders] tr[data-col=party_id]'),
      part: gutter('.entity[data-name=order_items] tr[data-col=region]'),
      q: after('.entity[data-name=companies] tr[data-col=vat] td:last-child'),
    };
  })()`);
  await p.close();
  assert.match(r.pk, /^PK$/);
  assert.match(r.pkfk, /^PK\s+FK$/);
  assert.match(r.ukNull, /^UK$/);
  assert.match(r.fkIx, /^FK\s+IX$/);
  assert.match(r.part, /^FK$/);
  assert.equal(r.q, '"?"');
});

test('groups draw tinted bands, and a legend and a text list explain the lines', async () => {
  const fx = fixture(doc(RICH));
  const p = await browser.open(fx.url);
  const r = await p.eval(`(() => ({
    bands: [...document.querySelectorAll('.erd .lines .band')].length,
    labels: [...document.querySelectorAll('.erd .grid .group')].map(g => g.textContent),
    legend: [...document.querySelectorAll('.erd .legend li')].map(li => li.textContent.trim()),
    alt: [...document.querySelectorAll('.erd details.alt li')].map(li => li.textContent),
    role: document.querySelector('.erd .lines').getAttribute('role'),
  }))()`);
  await p.close();
  assert.equal(r.bands, 2);
  assert.deepEqual(r.labels, ['Identity', 'Catalog']);
  for (const k of ['exactly one', 'zero or one', 'one or many', 'zero or many', 'polymorphic']) assert.ok(r.legend.some(l => l.includes(k)), `legend has ${k}: ${r.legend}`);
  assert.ok(r.alt.some(l => l.includes('orders.party_id → parties.id')), r.alt.join('\n'));
  assert.equal(r.role, 'img');
});

test('a rich erd page passes verify in both themes at both widths', async () => {
  const fx = fixture(doc(RICH));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

// c references a across b's column, and b has rows level with c's FK row.
const SPAN = `
<div class="erd" data-id="span">
  <table class="entity" data-name="a"><caption>a</caption><tr data-col="id" data-pk><td>id</td><td>uuid</td></tr></table>
  <table class="entity" data-name="b"><caption>b</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="a_id" data-ref="a.id"><td>a_id</td><td>uuid</td></tr>
    <tr data-col="note"><td>note</td><td>text</td></tr>
  </table>
  <table class="entity" data-name="c"><caption>c</caption>
    <tr data-col="id" data-pk><td>id</td><td>uuid</td></tr>
    <tr data-col="b_id" data-ref="b.id"><td>b_id</td><td>uuid</td></tr>
    <tr data-col="a_id" data-ref="a.id"><td>a_id</td><td>uuid</td></tr>
  </table>
</div>`;

test('no straight run of a line passes behind a table it does not join', async () => {
  for (const body of [SPAN, RICH]) {
    const fx = fixture(doc(body));
    const p = await browser.open(fx.url);
    const hits = await p.eval(`(() => {
      const grid = document.querySelector('.erd .grid'), G = grid.getBoundingClientRect();
      const boxes = [...document.querySelectorAll('.erd table.entity')].map(t => {
        const r = t.getBoundingClientRect(), c = t.querySelector('caption').getBoundingClientRect();
        return { name: t.dataset.name, l: r.left - G.left + 1, r: r.right - G.left - 1, t: c.top - G.top + 1, b: r.bottom - G.top - 1 };
      });
      const out = [];
      for (const path of document.querySelectorAll('.erd .lines path.edge')) {
        let x = 0, y = 0;
        for (const [, cmd, args] of path.getAttribute('d').matchAll(/([MHVQ])([^MHVQ]*)/g)) {
          const n = args.split(/[ ,]+/).filter(Boolean).map(Number);
          const [x0, y0] = [x, y];
          if (cmd === 'M') [x, y] = n; else if (cmd === 'H') x = n[0]; else if (cmd === 'V') y = n[0]; else [x, y] = n.slice(2);
          if (cmd !== 'H' && cmd !== 'V') continue;
          for (const b of boxes) {
            if (b.name === path.dataset.row || b.name === path.dataset.target) continue;
            const inX = Math.max(x0, x) > b.l && Math.min(x0, x) < b.r, inY = Math.max(y0, y) > b.t && Math.min(y0, y) < b.b;
            if (inX && inY) out.push(path.dataset.row + '->' + path.dataset.target + ' behind ' + b.name);
          }
        }
      }
      return out;
    })()`);
    await p.close();
    assert.deepEqual(hits, []);
  }
});
