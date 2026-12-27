const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const SERVER = require.resolve('../server.js');

// Starts a fresh server on a random port with its own temporary database.
async function start(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'goals-test-'));
  for (const key of ['APP_PASSWORD', 'TRUST_PROXY', 'HOST']) delete process.env[key];
  Object.assign(process.env, env, { DB_PATH: path.join(dir, 'test.db') });
  delete require.cache[SERVER];
  const { server, db } = require(SERVER);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  // node:http instead of fetch, because fetch does not allow setting Host or Sec-Fetch-Site.
  const request = (method, url, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const payload = body === undefined || typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({
      port, method, path: url, host: '127.0.0.1', agent: false,
      headers: { ...(payload !== undefined && { 'Content-Type': 'application/json' }), ...headers },
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => {
        const isJson = (res.headers['content-type'] || '').includes('json');
        resolve({ status: res.statusCode, headers: res.headers, body: isJson && text ? JSON.parse(text) : text });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });

  const stop = async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { request, stop, port };
}

const basic = password => ({ Authorization: `Basic ${Buffer.from(`user:${password}`).toString('base64')}` });

describe('without a password', () => {
  let app;
  before(async () => { app = await start(); });
  after(() => app.stop());

  const add = async (text, extra = {}) =>
    (await app.request('POST', '/api/goals', { body: { text, ...extra } })).body;

  test('creates, updates, lists and deletes a goal', async () => {
    const created = await app.request('POST', '/api/goals', { body: { text: '  Run 5 km ', due_date: '2028-02-29' } });
    assert.equal(created.status, 201);
    assert.equal(created.body.text, 'Run 5 km');
    assert.equal(created.body.due_date, '2028-02-29');
    assert.equal(created.body.done, false);

    const url = `/api/goals/${created.body.id}`;
    const done = await app.request('PATCH', url, { body: { done: true } });
    assert.equal(done.body.done, true);
    assert.ok(done.body.done_at);
    assert.equal(done.body.text, 'Run 5 km');

    const reopened = await app.request('PATCH', url, { body: { done: false, due_date: null } });
    assert.equal(reopened.body.done_at, null);
    assert.equal(reopened.body.due_date, null);

    const list = await app.request('GET', '/api/goals');
    assert.ok(list.body.some(g => g.id === created.body.id));

    assert.equal((await app.request('DELETE', url)).status, 200);
    assert.equal((await app.request('DELETE', url)).status, 404);
  });

  test('clearing completed goals keeps active ones', async () => {
    const active = await add('active');
    const done = await add('done');
    await app.request('PATCH', `/api/goals/${done.id}`, { body: { done: true } });

    // id 0 must not be treated as "no id", which would clear all completed goals
    assert.equal((await app.request('DELETE', '/api/goals/0')).status, 404);
    assert.ok((await app.request('GET', '/api/goals')).body.some(g => g.id === done.id));

    await app.request('DELETE', '/api/goals');
    const ids = (await app.request('GET', '/api/goals')).body.map(g => g.id);
    assert.ok(ids.includes(active.id));
    assert.ok(!ids.includes(done.id));
  });

  test('imports a backup, keeps its dates and skips duplicates', async () => {
    const goal = { id: 999, text: 'From backup', due_date: null, done: true, created_at: '2025-01-02 03:04:05', done_at: '2025-02-03 04:05:06' };
    const load = goals => app.request('POST', '/api/goals/import', { body: { goals } });
    // larger than the limit for a single goal
    const many = Array.from({ length: 300 }, (_, i) => ({ text: `Backup goal ${i}`, created_at: '2025-01-01 00:00:00' }));

    assert.deepEqual((await load([goal, ...many])).body, { imported: 301, skipped: 0 });
    assert.deepEqual((await load([goal, { text: 'New one' }])).body, { imported: 1, skipped: 1 });

    const saved = (await app.request('GET', '/api/goals')).body.filter(g => g.text === 'From backup');
    assert.equal(saved.length, 1);
    assert.deepEqual({ ...saved[0], id: 999 }, goal);
  });

  test('rejects a backup with any invalid goal and saves nothing', async () => {
    const count = async () => (await app.request('GET', '/api/goals')).body.length;
    const before = await count();
    for (const goals of [undefined, {}, [null], [{ text: 'ok' }, { text: '' }], [{ text: 'x', created_at: '2025-13-01 00:00:00' }], [{ text: 'x', done: true, done_at: '<b>' }]]) {
      assert.equal((await app.request('POST', '/api/goals/import', { body: { goals } })).status, 400, JSON.stringify(goals));
    }
    assert.equal(await count(), before);
    assert.equal((await app.request('GET', '/api/goals/import')).status, 405);
  });

  // Sends a PATCH whose body arrives only after `meanwhile` has finished.
  const slowPatch = async (id, body, meanwhile) => {
    const payload = JSON.stringify(body);
    const socket = net.connect(app.port, '127.0.0.1');
    let response = '';
    socket.setEncoding('utf8').on('data', chunk => { response += chunk; });
    const closed = new Promise(resolve => socket.on('close', resolve));
    socket.write(`PATCH /api/goals/${id} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n`
      + `Content-Type: application/json\r\nContent-Length: ${payload.length}\r\n\r\n`);
    await new Promise(resolve => setTimeout(resolve, 50));
    await meanwhile();
    socket.write(payload);
    await closed;
    return Number(response.split(' ')[1]);
  };

  test('concurrent updates do not overwrite each other', async () => {
    const { id } = await add('before');
    const url = `/api/goals/${id}`;
    const status = await slowPatch(id, { done: true }, () => app.request('PATCH', url, { body: { text: 'after' } }));
    assert.equal(status, 200);
    const goal = (await app.request('GET', '/api/goals')).body.find(g => g.id === id);
    assert.equal(goal.text, 'after');
    assert.equal(goal.done, true);

    assert.equal(await slowPatch(id, { done: false }, () => app.request('DELETE', url)), 404);
  });

  test('rejects invalid input', async () => {
    const bad = [
      {}, { text: '   ' }, { text: 5 }, { text: 'x'.repeat(201) },
      { text: 'x', due_date: '2027-02-29' }, { text: 'x', due_date: 'tomorrow' },
      [], '{broken', '',
    ];
    for (const body of bad) {
      assert.equal((await app.request('POST', '/api/goals', { body })).status, 400, JSON.stringify(body));
    }
    const { id } = await add('x');
    assert.equal((await app.request('PATCH', `/api/goals/${id}`, { body: { done: 1 } })).status, 400);
  });

  test('rejects wrong content type and oversized bodies', async () => {
    const plain = await app.request('POST', '/api/goals', { body: '{"text":"x"}', headers: { 'Content-Type': 'text/plain' } });
    assert.equal(plain.status, 415);
    assert.equal((await app.request('POST', '/api/goals', { body: { text: 'x'.repeat(20_000) } })).status, 413);
  });

  test('blocks cross-site writes', async () => {
    const post = headers => app.request('POST', '/api/goals', { body: { text: 'x' }, headers });
    assert.equal((await post({ 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await post({ Origin: 'https://evil.example' })).status, 403);
    assert.equal((await post({ Origin: 'null' })).status, 403);
    assert.equal((await post({ Host: 'localhost', Origin: 'http://localhost' })).status, 201);
    assert.equal((await post({ 'Sec-Fetch-Site': 'same-origin' })).status, 201);
  });

  test('blocks unknown host names (DNS rebinding)', async () => {
    const get = Host => app.request('GET', '/api/goals', { headers: { Host } });
    assert.equal((await get('evil.example:3000')).status, 403);
    assert.equal((await get('localhost:3000')).status, 200);
    assert.equal((await get('192.168.1.5:3000')).status, 200);
    assert.equal((await get('[::1]:3000')).status, 200);
  });

  test('serves only the public files, with security headers', async () => {
    for (const url of ['/', '/app.js', '/goals.js', '/storage.js', '/style.css']) {
      const res = await app.request('GET', url);
      assert.equal(res.status, 200, url);
      assert.match(res.headers['content-security-policy'], /default-src 'self'/);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
    }
    for (const url of ['/server.js', '/../server.js', '/..%2fserver.js', '/..%5cgoals.db', '/%', '/constructor']) {
      assert.equal((await app.request('GET', url)).status, 404, url);
    }
    assert.equal((await app.request('POST', '/')).status, 405);
  });
});

describe('with a password', () => {
  test('requires the correct password, except for the health check', async t => {
    const app = await start({ APP_PASSWORD: 'zażółć:1' });
    t.after(app.stop);
    const res = await app.request('GET', '/');
    assert.equal(res.status, 401);
    assert.match(res.headers['www-authenticate'], /^Basic/);
    assert.equal((await app.request('GET', '/api/goals', { headers: basic('wrong') })).status, 401);
    assert.equal((await app.request('GET', '/api/goals', { headers: basic('zażółć:1') })).status, 200);
    assert.equal((await app.request('GET', '/', { headers: { ...basic('zażółć:1'), Host: 'goals.example' } })).status, 200);
    assert.equal((await app.request('GET', '/health')).status, 200);
  });

  test('locks out after 10 wrong passwords, ignoring forged X-Forwarded-For', async t => {
    const app = await start({ APP_PASSWORD: 'secret' });
    t.after(app.stop);
    for (let i = 0; i < 15; i++) assert.equal((await app.request('GET', '/')).status, 401);
    for (let i = 0; i < 10; i++) {
      const headers = { ...basic('wrong'), 'X-Forwarded-For': `1.2.3.${i}` };
      assert.equal((await app.request('GET', '/', { headers })).status, 401);
    }
    assert.equal((await app.request('GET', '/', { headers: basic('secret') })).status, 429);
  });

  test('TRUST_PROXY separates clients by the address the proxy appended', async t => {
    const app = await start({ APP_PASSWORD: 'secret', TRUST_PROXY: '1' });
    t.after(app.stop);
    const get = (password, ip) => app.request('GET', '/', { headers: { ...basic(password), 'X-Forwarded-For': ip } });
    for (let i = 0; i < 10; i++) await get('wrong', `9.9.9.${i}, 1.1.1.1`);
    assert.equal((await get('secret', '1.1.1.1')).status, 429);
    assert.equal((await get('secret', '2.2.2.2')).status, 200);

    // Addresses from one IPv6 /64 network share the limit, other networks do not
    for (let i = 1; i <= 10; i++) await get('wrong', `2001:db8::${i}`);
    assert.equal((await get('secret', '2001:db8:0:0:ffff::1')).status, 429);
    assert.equal((await get('secret', '2001:db8:0:1::1')).status, 200);
  });
});
