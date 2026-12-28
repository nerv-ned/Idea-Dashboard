'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');

const invite = 'fictional-test-invite';
const credentials = username => ({ username, password: 'demo-password', invite });

async function portal(t, seed) {
  fs.mkdirSync('data', { recursive: true });
  const dir = fs.mkdtempSync('data/test-');
  if (seed) seed(dir);
  const env = { ...process.env, HOST: '127.0.0.1', PORT: '0', DATA_DIR: dir, INVITE_CODE: invite };
  const child = spawn(process.execPath, ['server.js'], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  t.after(async () => { child.kill(); await exited; });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const [line] = await Promise.race([once(child.stdout, 'data'), exited]);
  const base = 'http://127.0.0.1:' + String(line).match(/port (\d+)/)[1];
  async function request(method, path, body, cookie = '', status = 200, headers = {}) {
    const res = await fetch(base + '/api/' + path, { method, headers: { cookie, ...headers }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.equal(res.status, status, method + ' ' + path + ' returned ' + res.status);
    return { data, cookie: res.headers.get('set-cookie')?.split(';')[0], headers: res.headers };
  }
  const register = async name => (await request('POST', 'register', credentials(name))).cookie;
  return { request, register, dir, env, base };
}

test('ten wrong passwords cannot lock a targeted account or other friends behind a shared proxy', async t => {
  const { request, register } = await portal(t);
  await register('Alex');
  await register('Jo');
  for (let i = 0; i < 10; i++) await request('POST', 'login', { username: 'Alex', password: 'wrong' }, '', 401);
  await request('POST', 'login', credentials('ALEX'));
  await request('POST', 'login', credentials('Jo'));
  await register('Kim');
});

test('a private invite is required at startup and for every account, including the first', async t => {
  const { request, register, env } = await portal(t);
  const result = spawnSync(process.execPath, ['server.js'], {
    env: { ...env, INVITE_CODE: '  ' }, encoding: 'utf8', windowsHide: true, timeout: 3000
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /INVITE_CODE/);
  const missing = { ...credentials('Sam'), invite: undefined };
  await request('POST', 'register', missing, '', 403);
  await register('Alex');
  await request('POST', 'register', missing, '', 403);
});

test('backup captures committed WAL changes, uploads and slogans in a new directory', async t => {
  const { request, register, dir, env } = await portal(t);
  const cookie = await register('Alex');
  const { data: site } = await request('POST', 'sites', { title: 'Snapshot' }, cookie);
  const { data: file } = await request('PUT', 'upload?site=' + site.id, 'sample', cookie);
  assert.ok(fs.statSync(dir + '/app.db-wal').size > 0);
  const dest = dir + '/copy';
  const backup = () => spawnSync(process.execPath, ['backup.js', dest], { env, windowsHide: true });
  const result = backup();
  assert.equal(result.status, 0, String(result.stderr));
  assert.equal(backup().status, 1);
  const db = new DatabaseSync(dest + '/app.db', { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(db.prepare('SELECT title FROM sites').get().title, 'Snapshot');
    assert.equal(db.prepare('SELECT id FROM files').get().id, file.id);
  } finally { db.close(); }
  for (const rel of ['/uploads/' + file.id, '/slogans.txt']) {
    assert.deepEqual(fs.readFileSync(dest + rel), fs.readFileSync(dir + rel));
  }
});

test('invalid blocks cannot replace a readable page or its title', async t => {
  const { request, register } = await portal(t);
  const cookie = await register('Alex');
  const { data: site } = await request('POST', 'sites', {}, cookie);
  const { data: { pages } } = await request('GET', 'sites/' + site.id, undefined, cookie);
  const path = 'pages/' + pages[0].id;
  const text = { id: 'one', type: 'text', text: 'Keep me' };
  const table = { id: 'two', type: 'table', rows: [['Profit', '3']] };
  await request('PUT', path, { blocks: [text, table] }, cookie);
  for (const blocks of [null, {}, [null], [1], [text, text], [{ ...text, text: {} }],
    [{ ...text, type: 'unknown' }], [{ ...table, rows: [] }], [{ ...table, rows: [[null]] }],
    [{ id: 'three', type: 'file' }]]) {
    await request('PUT', path, { blocks, title: 'Discard' }, cookie, 400);
  }
  const { data } = await request('GET', path, undefined, cookie);
  assert.equal(data.title, 'Home');
  assert.deepEqual(data.blocks, [text, table]);
});

test('private sites stay off other lists but admins can open and edit them', async t => {
  const { request, register } = await portal(t);
  const admin = await register('Alex');
  const owner = await register('Jo');
  const friend = await register('Kim');
  const { data: site } = await request('POST', 'sites', {}, owner);
  const path = 'sites/' + site.id;
  await request('PATCH', path, { visibility: 'private' }, owner);
  await request('GET', path, undefined, friend, 403);
  assert.deepEqual((await request('GET', 'sites', undefined, admin)).data, []);
  assert.equal((await request('GET', path, undefined, admin)).data.site.editable, true);
});

test('one hashed key per account, displayed once, revocable and restricted even for an admin', async t => {
  const { request, register, dir } = await portal(t);
  const admin = await register('Alex');
  const other = await register('Jo');
  await request('POST', 'access-key', {}, '', 401);
  const issued = await request('POST', 'access-key', {}, admin, 201);
  const { key } = issued.data;
  assert.equal(issued.headers.get('cache-control'), 'no-store');
  assert.match(key, /^tn_[a-f0-9]{64}$/);
  await request('POST', 'access-key', {}, admin, 409);
  assert.deepEqual(Object.keys((await request('GET', 'access-key', undefined, admin)).data), ['created']);
  assert.equal((await request('GET', 'access-key', undefined, other)).data.created, null);
  const db = new DatabaseSync(dir + '/app.db', { readOnly: true });
  try {
    const expected = require('node:crypto').createHash('sha256').update(key).digest('hex');
    assert.equal(db.prepare('SELECT digest FROM access_keys').get().digest, expected);
  } finally { db.close(); }
  const bot = (method, path, body, status) => request(method, path, body, admin, status, { Authorization: 'Bearer ' + key });
  const own = (await bot('POST', 'sites', { title: 'Bot' })).data.id;
  const path = 'sites/' + own;
  await bot('PATCH', path, { stats: { pf: 1.2, dd: 4 } });
  await bot('PATCH', path, { stats: { dd: 0 } });
  const { site, pages } = (await bot('GET', path)).data;
  assert.deepEqual(site.stats, { pf: '1.2', dd: '0' });
  assert.equal(site.visibility, 'private');
  await bot('PUT', 'pages/' + pages[0].id, { title: 'Updated' });
  assert.equal((await bot('GET', 'pages/' + pages[0].id)).data.title, 'Updated');
  const foreign = 'sites/' + (await request('POST', 'sites', {}, other)).data.id;
  const page = 'pages/' + (await request('GET', foreign, undefined, other)).data.pages[0].id;
  for (const visibility of ['members', 'private', 'public']) {
    await request('PATCH', foreign, { visibility }, other);
    assert.deepEqual((await bot('GET', 'sites')).data.map(s => s.id), [own]);
    for (const [method, target] of [['GET', foreign], ['PATCH', foreign], ['POST', foreign + '/pages'], ['GET', page], ['PUT', page]]) {
      await bot(method, target, undefined, 403);
    }
  }
  for (const [method, target] of [['DELETE', path], ['POST', 'access-key'], ['DELETE', 'access-key'], ['POST', 'register']]) {
    await bot(method, target, undefined, 403);
  }
  await request('DELETE', 'access-key', undefined, other);
  await bot('GET', path);
  await request('DELETE', 'access-key', undefined, admin);
  await bot('GET', path, undefined, 401);
});

test('the private option, detail view and card name the admin', () => {
  const patch = fs.readFileSync('oberflaeche.patch', 'utf8');
  const added = patch.split('\n').filter(line => line.startsWith('+')).join('\n');
  assert.doesNotMatch(added, /only (me|you)/i);
  assert.equal(added.match(/owner and admin can view and edit/g).length, 2);
  assert.match(added, /Owner \+ admin/);
});

test('old sites keep their stats, and optional evidence survives partial updates', async t => {
  const { request, register } = await portal(t, dir => {
    const db = new DatabaseSync(dir + '/app.db');
    db.exec(`CREATE TABLE sites(id TEXT PRIMARY KEY, owner_id INTEGER, title TEXT, icon TEXT,
      description TEXT, visibility TEXT, created INTEGER, updated INTEGER, status TEXT, stats TEXT);
      INSERT INTO sites VALUES('old',1,'Original','X','','members',0,0,'testing','{"pf":"1.4"}');`);
    db.close();
  });
  const cookie = await register('Alex');
  const get = async () => (await request('GET', 'sites/old', undefined, cookie)).data.site;
  const patch = (body, status) => request('PATCH', 'sites/old', body, cookie, status);
  assert.deepEqual((await get()).evidence, {});
  const evidence = { kind: 'paper', period: '2025 Q4', trades: 0, costs: false, vsHold: -2.5 };
  await patch({ evidence });
  assert.deepEqual((await get()).stats, { pf: '1.4' });
  await patch({ title: 'Updated', stats: { wr: '55%' } });
  assert.deepEqual((await request('GET', 'sites', undefined, cookie)).data[0].evidence, evidence);
  for (const invalid of [[], null, { kind: 'fake' }, { trades: -1 }, { trades: 0.1 },
    { period: 42 }, { costs: 'yes' }, { vsHold: 'none' }, { typo: true }]) {
    await patch({ evidence: invalid, title: 'Discard' }, 400);
  }
  assert.equal((await get()).title, 'Updated');
  await patch({ evidence: { trades: 12, vsHold: null } });
  assert.deepEqual((await get()).evidence, { kind: 'paper', period: '2025 Q4', costs: false, trades: 12 });
});

test('08d64ca pages keep unknown and incomplete blocks byte-for-byte through autosave', async t => {
  const text = { id: 'one', type: 'text', text: 'Original' };
  const old = [{ id: 'two', type: 'toggle', file: 'legacy', nested: ['Grüsse 📈', 42] },
    { id: 'three', type: 'h1' }, { type: 'custom' }, null];
  const raw = JSON.stringify([text, ...old]);
  const { request, dir } = await portal(t, dir => {
    const db = new DatabaseSync(dir + '/app.db');
    try {
      db.exec(fs.readFileSync(__dirname + '/08d64ca.sql', 'utf8'));
      db.exec("INSERT INTO users(id,username) VALUES(1,'Sam'); INSERT INTO sessions VALUES('demo',1,9999999999999);");
      db.exec("INSERT INTO sites(id,owner_id) VALUES('site',1)");
      db.prepare("INSERT INTO pages(id,site_id,title,blocks) VALUES('old','site','Notes',?)").run(raw);
    } finally { db.close(); }
  });
  const read = async () => (await request('GET', 'pages/old', undefined, 'sid=demo')).data;
  const save = (blocks, status) => request('PUT', 'pages/old', { blocks, title: 'Edited' }, 'sid=demo', status);
  const stored = () => {
    const db = new DatabaseSync(dir + '/app.db', { readOnly: true });
    try { return db.prepare('SELECT CAST(blocks AS BLOB) AS bytes FROM pages').get().bytes; }
    finally { db.close(); }
  };
  const before = await read();
  assert.equal(JSON.stringify(before.blocks), raw);
  assert.deepEqual(before.legacy, [1, 2, 3, 4]);
  await save(before.blocks);
  assert.equal(JSON.stringify((await read()).blocks), raw);
  assert.deepEqual(Buffer.from(stored()), Buffer.from(raw));
  await save([text], 400);
  await save([text, ...old, null], 400);
  await save([text, { ...old[0], nested: [] }, ...old.slice(1)], 400);
  assert.deepEqual(Buffer.from(stored()), Buffer.from(raw));
  await save([{ ...text, text: 'Edited' }, ...old]);
  assert.equal(JSON.stringify((await read()).blocks.slice(1)), JSON.stringify(old));
});

test('login failures across names share a short limit, independent of registration and sessions', async t => {
  const { request, register } = await portal(t);
  const cookie = await register('Alex');
  for (let i = 0; i < 15; i++) await request('POST', 'login', credentials('Test' + i), '', 401);
  const limited = await request('POST', 'login', credentials('Alex'), '', 429);
  assert.equal(limited.headers.get('retry-after'), '10');
  assert.equal((await request('GET', 'me', undefined, cookie)).data.user.username, 'Alex');
  for (let i = 0; i < 10; i++) {
    await request('POST', 'register', { ...credentials('Sam'), invite: 'wrong' }, '', 403);
  }
  await register('Sam');
});

test('a Basic proxy header leaves cookie access intact, invalid Bearer never falls back', async t => {
  const { request, register, base } = await portal(t);
  const cookie = await register('Alex');
  const basic = { Authorization: 'Basic ' + Buffer.from('local:example').toString('base64') };
  assert.equal((await request('GET', 'me', undefined, cookie, 200, basic)).data.user.username, 'Alex');
  const { data: site } = await request('POST', 'sites', {}, cookie, 200, basic);
  const { data: file } = await request('PUT', 'upload?site=' + site.id, 'sample', cookie, 200, basic);
  const url = base + '/files/' + file.id;
  const response = await fetch(url, { headers: { cookie, ...basic } });
  assert.equal(response.status, 200);
  assert.equal(await response.json(), 'sample');
  const invalid = { Authorization: 'Bearer invalid' };
  await request('GET', 'me', undefined, cookie, 401, invalid);
  assert.equal((await fetch(url, { headers: { cookie, ...invalid } })).status, 404);
});
