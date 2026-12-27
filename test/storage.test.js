const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../public/goals.js');
const { browser } = require('../public/storage.js');

function memory() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
}

test('browser store creates, updates and deletes goals', async () => {
  const storage = memory();
  const store = browser(rules, storage);
  const a = await store.create({ text: ' First ', due_date: '2028-02-29' });
  const b = await store.create({ text: 'Second' });
  assert.equal(a.text, 'First');
  assert.notEqual(a.id, b.id);

  const done = await store.update(a.id, { done: true });
  assert.ok(done.done_at);
  assert.equal((await store.update(a.id, { done: false })).done_at, null);
  await store.update(b.id, { done: true });
  await store.clearDone();

  // A new instance sees the same data, like a page reload
  assert.deepEqual((await browser(rules, storage).list()).map(g => g.id), [a.id]);
  await store.remove(a.id);
  assert.deepEqual(await store.list(), []);
  assert.ok((await store.create({ text: 'Third' })).id > b.id);
});

test('browser store validates like the server', async () => {
  const store = browser(rules, memory());
  await assert.rejects(store.create({ text: ' ' }), /required/);
  await assert.rejects(store.create({ text: 'x', due_date: '2027-02-29' }), /calendar date/);
  await assert.rejects(store.update(1, { done: true }), /not found/);
  await assert.rejects(store.importAll([{ text: 'ok' }, { text: '' }]), /required/);
  await assert.rejects(store.importAll({}), /list of goals/);
  assert.deepEqual(await store.list(), []);
});

test('an exported list can be imported elsewhere, once', async () => {
  const source = browser(rules, memory());
  await source.create({ text: 'Done long ago', done: true, created_at: '2025-01-02 03:04:05', done_at: '2025-02-03 04:05:06' });
  await source.create({ text: 'Active', due_date: '2027-01-01' });
  const backup = JSON.parse(JSON.stringify(await source.list()));

  const target = browser(rules, memory());
  assert.deepEqual(await target.importAll(backup), { imported: 2, skipped: 0 });
  assert.deepEqual(await target.list(), backup);
  assert.deepEqual(await target.importAll(backup), { imported: 0, skipped: 2 });
});

test('browser store never overwrites damaged data', async () => {
  const storage = memory();
  storage.setItem('tickday_goals', '{broken');
  await assert.rejects(browser(rules, storage).create({ text: 'x' }), /damaged/);
  assert.equal(storage.getItem('tickday_goals'), '{broken');
});
