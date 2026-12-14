import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from '../skills/html-artifact/scripts/verify.mjs';
import { launch } from '../skills/html-artifact/scripts/cdp.mjs';
import { doc, fixture } from './helpers.mjs';

const BODY = `
<ul class="mindmap" data-id="launch-plan">
  <li>Launch plan
    <ul>
      <li data-tone="keep">Marketing
        <ul>
          <li>Blog post</li>
          <li data-tone="drop">Print ads</li>
        </ul>
      </li>
      <li data-tone="maybe">Beta invites</li>
    </ul>
  </li>
</ul>`;

const TREE = [{
  text: 'Launch plan', mark: null, children: [
    { text: 'Marketing', mark: 'keep', children: [
      { text: 'Blog post', mark: null, children: [] },
      { text: 'Print ads', mark: 'drop', children: [] },
    ] },
    { text: 'Beta invites', mark: 'maybe', children: [] },
  ],
}];

let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

test('auto mode inlines the mindmap component', () => {
  const fx = fixture(doc(BODY));
  assert.match(readFileSync(fx.file, 'utf8'), /data-component="mindmap"/);
});

test('a mindmap page passes verify in both themes at both widths', async () => {
  const fx = fixture(doc(BODY));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
});

test('the initial tree comes from the markup', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  const state = await p.eval(`HA.blocks()['mindmap:launch-plan'].state`);
  await p.close();
  assert.deepEqual(state, TREE);
});

test('adding a child, renaming it and deleting another node update HA.blocks() state', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  const result = await p.eval(`(() => {
    const root = document.querySelector('ul.mindmap');
    const li = n => [...root.querySelectorAll('li')].find(x => x.querySelector(':scope > .row > .label').textContent.trim() === n);

    li('Beta invites').querySelector('.add-child').click();
    const added = li('New idea');
    added.querySelector('.label').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    added.querySelector('.label').textContent = 'Confirm venue';
    added.querySelector('.label').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));

    li('Print ads').querySelector('.delete').click();

    return HA.blocks()['mindmap:launch-plan'].state;
  })()`);
  await p.close();
  const [root] = result;
  assert.equal(root.children[1].text, 'Beta invites');
  assert.equal(root.children[1].children[0].text, 'Confirm venue');
  assert.equal(root.children[0].text, 'Marketing');
  assert.deepEqual(root.children[0].children.map(c => c.text), ['Blog post']);
});

test('tab indents a node under its previous sibling', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  const result = await p.eval(`(() => {
    const root = document.querySelector('ul.mindmap');
    const li = n => [...root.querySelectorAll('li')].find(x => x.querySelector(':scope > .row > .label').textContent.trim() === n);
    const label = li('Beta invites').querySelector('.label');
    label.focus();
    label.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    return HA.blocks()['mindmap:launch-plan'].state;
  })()`);
  await p.close();
  const [root] = result;
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0].text, 'Marketing');
  assert.deepEqual(root.children[0].children.map(c => c.text), ['Blog post', 'Print ads', 'Beta invites']);
});

test('the tree survives a reload', async () => {
  const fx = fixture(doc(BODY));
  const p = await browser.open(fx.url);
  await p.eval(`(() => {
    const root = document.querySelector('ul.mindmap');
    const label = [...root.querySelectorAll('.label')].find(l => l.textContent.trim() === 'Blog post');
    label.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    label.textContent = 'Write blog post';
    label.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  })()`);
  await p.close();
  const again = await browser.open(fx.url);
  const state = await again.eval(`HA.blocks()['mindmap:launch-plan'].state`);
  await again.close();
  assert.equal(state[0].children[0].children[0].text, 'Write blog post');
});

// An opportunity solution tree: each depth of the tree is one named level.
const OST = `
<ul class="mindmap" data-id="ost" data-levels="Outcome, Opportunity, Solution">
  <li>Raise trial conversion
    <ul>
      <li>Setup takes too long
        <ul><li>Import from CSV<ul><li>Spike the parser</li></ul></li></ul>
      </li>
      <li>Pricing is unclear</li>
    </ul>
  </li>
</ul>`;
const LEVELS = `Object.fromEntries([...document.querySelectorAll('ul.mindmap li')].map(li => [
  li.querySelector(':scope > .row > .label').textContent, li.querySelector(':scope > .row > .level')?.textContent ?? null]))`;

test('data-levels badges every node with the name of its depth, and lists the levels above the tree', async () => {
  const fx = fixture(doc(OST));
  const [r] = await verify([fx.file]);
  assert.deepEqual(r.problems, []);
  const p = await browser.open(fx.url);
  const levels = await p.eval(LEVELS);
  const key = await p.eval(`document.querySelector('.mindmap-tools .levels').textContent`);
  const state = await p.eval(`HA.blocks()['mindmap:ost'].state[0].children[0].text`);
  await p.close();
  assert.deepEqual(levels, {
    'Raise trial conversion': 'Outcome', 'Setup takes too long': 'Opportunity', 'Import from CSV': 'Solution',
    'Spike the parser': '', 'Pricing is unclear': 'Opportunity',
  });
  assert.equal(key, 'Outcome → Opportunity → Solution');
  assert.equal(state, 'Setup takes too long');
});

test('a node moved to another depth takes that depth\'s level name', async () => {
  const fx = fixture(doc(OST));
  const p = await browser.open(fx.url);
  await p.eval(`(() => {
    const label = [...document.querySelectorAll('ul.mindmap .label')].find(l => l.textContent === 'Pricing is unclear');
    label.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  })()`);
  const levels = await p.eval(LEVELS);
  await p.close();
  assert.equal(levels['Pricing is unclear'], 'Solution');
});
