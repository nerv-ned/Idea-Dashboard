'use strict';
// Trading Notes - tiny self-hosted "Notion-like" mini-site host. Zero npm dependencies.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT ?? 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const INVITE_CODE = process.env.INVITE_CODE;
if (!INVITE_CODE?.trim()) throw new Error('Set a private INVITE_CODE before starting Trading Notes');
const MAX_UPLOAD = (+process.env.MAX_UPLOAD_MB || 200) * 1024 * 1024;
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';    // set to 1 when served via HTTPS
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, pass TEXT, is_admin INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS access_keys(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, digest TEXT UNIQUE NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, expires INTEGER);
CREATE TABLE IF NOT EXISTS sites(id TEXT PRIMARY KEY, owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE, title TEXT, icon TEXT, description TEXT DEFAULT '', visibility TEXT DEFAULT 'members', created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS pages(id TEXT PRIMARY KEY, site_id TEXT REFERENCES sites(id) ON DELETE CASCADE, title TEXT, icon TEXT, blocks TEXT DEFAULT '[]', pos INTEGER DEFAULT 0, updated INTEGER);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, site_id TEXT REFERENCES sites(id) ON DELETE CASCADE, name TEXT, mime TEXT, size INTEGER, created INTEGER);
`);

for (const col of ["status TEXT DEFAULT 'idea'", "stats TEXT DEFAULT '{}'"]) { try { db.exec('ALTER TABLE sites ADD COLUMN ' + col); } catch { /* exists */ } }

// Keep the evidence separate so older clients can still replace stats safely.
if (!db.prepare('PRAGMA table_info(sites)').all().some(col => col.name === 'evidence')) {
  db.exec("ALTER TABLE sites ADD COLUMN evidence TEXT NOT NULL DEFAULT '{}'");
}

// slogans: DATA_DIR/slogans.txt (seeded from the bundled template on first start), re-read on every request
const SLOGAN_FILE = path.join(DATA_DIR, 'slogans.txt');
if (!fs.existsSync(SLOGAN_FILE)) { try { fs.copyFileSync(path.join(__dirname, 'slogans.txt'), SLOGAN_FILE); } catch { fs.writeFileSync(SLOGAN_FILE, 'Wir sind jung und machen Geld\n'); } }
const slogans = () => { try { return fs.readFileSync(SLOGAN_FILE, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).slice(0, 500); } catch { return []; } };

const now = () => Date.now();
const rid = (n = 8) => crypto.randomBytes(n).toString('hex');
const q = (sql, ...a) => db.prepare(sql).all(...a);
const q1 = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

// ---------- helpers ----------
const send = (res, code, body, headers = {}) => {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
};
const fail = (res, code, msg) => send(res, code, { error: msg });
const readJson = (req) => new Promise((ok, no) => {
  req.setEncoding('utf8');
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 5e6) { no(new Error('too big')); req.destroy(); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } });
});
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]));
const hash = (pw) => { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex'); };
const verify = (pw, st) => { const [s, h] = st.split(':'); const x = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64); return crypto.timingSafeEqual(x, Buffer.from(h, 'hex')); };
const digest = key => crypto.createHash('sha256').update(key).digest('hex');
const hasBearer = req => /^Bearer(?:\s|$)/i.test(req.headers.authorization || '');
const userFrom = (req) => {
  // A supplied bearer credential always takes precedence over browser cookies.
  if (hasBearer(req)) {
    const match = /^Bearer (tn_[a-f0-9]{64})$/i.exec(req.headers.authorization);
    return match && q1('SELECT user_id AS id, 0 AS is_admin, 1 AS bot FROM access_keys WHERE digest=?', digest(match[1]));
  }
  const t = cookies(req).sid; if (!t) return null;
  return q1('SELECT u.id,u.username,u.is_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', t, now()) || null;
};
const canView = (site, user) => site && (user?.bot ? site.owner_id === user.id : site.visibility === 'public' || (user && (site.owner_id === user.id || user.is_admin || site.visibility === 'members')));
const canEdit = (site, user) => site && user && (site.owner_id === user.id || user.is_admin);

// One budget per peer and action, never per username. Each failure uses
// one slot. One slot returns every ten seconds, even after a burst of 15.
const attempts = new Map();
const capacity = 15, slotMs = 10000;
function budget(key) {
  const time = now();
  const entry = attempts.get(key) || { remaining: capacity, updated: time };
  const recovered = Math.floor((time - entry.updated) / slotMs);
  entry.remaining = Math.min(capacity, entry.remaining + recovered);
  entry.updated = entry.remaining === capacity ? time : entry.updated + recovered * slotMs;
  return entry;
}
function noteFailure(key, entry) {
  entry.remaining--;
  attempts.set(key, entry);
}
setInterval(() => {
  for (const key of attempts.keys()) if (budget(key).remaining === capacity) attempts.delete(key);
}, capacity * slotMs).unref();

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const INLINE_OK = /^image\/(png|jpe?g|gif|webp|avif|bmp)$|^application\/pdf$|^text\/plain$/;
const CSP = "default-src 'self'; script-src 'self' 'sha256-GoWq4+3lEVD9JewoBxUB+NIGyrgZjp+H7ze8erbWP5c='; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'";

// Keep the shapes used by the editor, including plain string cells in tables.
const textTypes = new Set(['text', 'h1', 'h2', 'h3', 'bullet', 'todo', 'quote', 'callout', 'code']);
function validBlock(b) {
  if (!b || typeof b.id !== 'string' || !/^[\w-]{1,64}$/.test(b.id)) return false;
  if (b.done !== undefined && typeof b.done !== 'boolean') return false;
  if (b.type === 'image' || b.type === 'file') {
    if (typeof b.file !== 'string' || !/^[a-f0-9]{32}$/.test(b.file)) return false;
    return b.type === 'image' ? typeof (b.caption ?? '') === 'string'
      : typeof b.name === 'string' && Number.isSafeInteger(b.size) && b.size >= 0;
  }
  if (b.file !== undefined) return false;
  if (textTypes.has(b.type)) return typeof b.text === 'string';
  if (b.type === 'divider') return true;
  return b.type === 'table' && Array.isArray(b.rows) && b.rows.length > 0 &&
    b.rows.every(row => Array.isArray(row) && row.length > 0 &&
      row.length === b.rows[0].length && row.every(cell => typeof cell === 'string'));
}

// Older editors could save arbitrary blocks. Show these as read-only, even
// when their IDs are missing or ambiguous. Never drop them during autosave.
function legacyIndexes(blocks) {
  const counts = new Map();
  for (const b of blocks) counts.set(b?.id, (counts.get(b?.id) || 0) + 1);
  const indexes = [];
  blocks.forEach((b, i) => {
    if (!validBlock(b) || counts.get(b.id) > 1) indexes.push(i);
  });
  return indexes;
}
const legacyContents = blocks => JSON.stringify(legacyIndexes(blocks).map(i => blocks[i]));

const evidenceFields = {
  kind: v => ['idea', 'backtest', 'paper', 'real'].includes(v),
  period: v => typeof v === 'string' && v.trim().length > 0 && v.length <= 60,
  trades: v => Number.isSafeInteger(v) && v >= 0,
  costs: v => typeof v === 'boolean',
  vsHold: Number.isFinite // strategy return minus buy-and-hold return, in percentage points
};

function mergeEvidence(previous, changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return null;
  const result = JSON.parse(previous);
  for (const [field, value] of Object.entries(changes)) {
    if (!Object.hasOwn(evidenceFields, field)) return null;
    if (value === null) delete result[field];
    else if (evidenceFields[field](value)) result[field] = value;
    else return null;
  }
  return JSON.stringify(result);
}

// ---------- routes ----------
async function api(req, res, url) {
  const user = userFrom(req);
  const m = req.method, p = url.pathname;
  let r;
  if (hasBearer(req)) {
    if (!user) return fail(res, 401, 'Invalid access key');
    const allowed = (m === 'GET' && /^\/api\/(sites|sites\/\w+|pages\/\w+)$/.test(p)) ||
      (m === 'POST' && /^\/api\/sites(\/\w+\/pages)?$/.test(p)) ||
      (m === 'PATCH' && /^\/api\/sites\/\w+$/.test(p)) ||
      (m === 'PUT' && /^\/api\/pages\/\w+$/.test(p));
    if (!allowed) return fail(res, 403, 'Access key limited to reading and writing your ideas');
  }

  if (p === '/api/access-key') {
    if (!user) return fail(res, 401, 'Login required');
    const headers = { 'Cache-Control': 'no-store' };
    if (m === 'GET') {
      const row = q1('SELECT created FROM access_keys WHERE user_id=?', user.id);
      return send(res, 200, { created: row?.created ?? null }, headers);
    }
    if (m === 'POST') {
      if (q1('SELECT 1 FROM access_keys WHERE user_id=?', user.id)) return fail(res, 409, 'Revoke the current key first');
      const key = 'tn_' + rid(32);
      run('INSERT INTO access_keys(user_id,digest,created) VALUES(?,?,?)', user.id, digest(key), now());
      return send(res, 201, { key }, headers);
    }
    if (m === 'DELETE') {
      run('DELETE FROM access_keys WHERE user_id=?', user.id);
      return send(res, 200, { ok: 1 }, headers);
    }
  }

  if (m === 'GET' && p === '/api/slogans') return send(res, 200, slogans(), { 'Cache-Control': 'no-store' });
  if (m === 'GET' && p === '/api/me') return send(res, 200, { user, inviteRequired: !!INVITE_CODE });

  if (m === 'POST' && (p === '/api/register' || p === '/api/login')) {
    const b = await readJson(req);
    const username = String(b.username || '').trim(), pw = String(b.password || '');
    if (!/^[\w.-]{2,24}$/.test(username)) return fail(res, 400, 'Username: 2-24 letters/numbers/._-');
    const key = req.socket.remoteAddress + p;
    const entry = budget(key);
    if (entry.remaining <= 0) {
      return send(res, 429, { error: 'Too many attempts, retry in 10 seconds' }, { 'Retry-After': String(slotMs / 1000) });
    }
    let uid;
    if (p === '/api/register') {
      if (pw.length < 6) return fail(res, 400, 'Password needs at least 6 characters');
      const first = !q1('SELECT 1 x FROM users');
      if (b.invite !== INVITE_CODE) { noteFailure(key, entry); return fail(res, 403, 'Wrong invite code'); }
      if (q1('SELECT 1 x FROM users WHERE username=?', username)) return fail(res, 409, 'Username taken');
      uid = Number(run('INSERT INTO users(username,pass,is_admin,created) VALUES(?,?,?,?)', username, hash(pw), first ? 1 : 0, now()).lastInsertRowid);
    } else {
      const u = q1('SELECT * FROM users WHERE username=?', username);
      if (!u || !verify(pw, u.pass)) { noteFailure(key, entry); return fail(res, 401, 'Wrong username or password'); }
      uid = u.id;
    }
    const tok = rid(24);
    run('INSERT INTO sessions VALUES(?,?,?)', tok, uid, now() + 30 * 864e5);
    return send(res, 200, { ok: 1 }, { 'Set-Cookie': `sid=${tok}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${COOKIE_SECURE ? '; Secure' : ''}` });
  }
  if (m === 'POST' && p === '/api/logout') {
    const t = cookies(req).sid; if (t) run('DELETE FROM sessions WHERE token=?', t);
    return send(res, 200, { ok: 1 }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' });
  }

  // listing
  if (m === 'GET' && p === '/api/sites') {
    if (!user) return fail(res, 401, 'Login required');
    const rows = q(`SELECT s.id,s.title,s.icon,s.description,s.visibility,s.owner_id,s.updated,s.status,s.stats,s.evidence,u.username owner,
      (SELECT COUNT(*) FROM pages WHERE site_id=s.id) pages,
      (SELECT COUNT(*) FROM files WHERE site_id=s.id) files,
      (SELECT COUNT(*) FROM files WHERE site_id=s.id AND mime LIKE 'image/%') images,
      (SELECT blocks FROM pages WHERE site_id=s.id ORDER BY pos,updated LIMIT 1) firstblocks
      FROM sites s JOIN users u ON u.id=s.owner_id ORDER BY s.updated DESC`);
    return send(res, 200, rows.filter((s) => canView(s, user) && (s.visibility !== 'private' || s.owner_id === user.id)).map((s) => {
      let excerpt = '';
      try { excerpt = JSON.parse(s.firstblocks).filter((b) => ['text', 'quote', 'callout', 'bullet'].includes(b.type) && b.text).map((b) => b.text).join(' ').slice(0, 220); } catch { }
      let stats = {}; try { stats = JSON.parse(s.stats); } catch { }
      const { firstblocks, ...rest } = s; return { ...rest, stats, evidence: JSON.parse(s.evidence), excerpt };
    }));
  }
  if (m === 'POST' && p === '/api/sites') {
    if (!user) return fail(res, 401, 'Login required');
    const b = await readJson(req); const id = rid(5), pid = rid(5);
    run('INSERT INTO sites(id,owner_id,title,icon,description,visibility,created,updated) VALUES(?,?,?,?,?,?,?,?)', id, user.id, String(b.title || 'Untitled site').slice(0, 100), String(b.icon || '📈').slice(0, 8), '', user.bot ? 'private' : 'members', now(), now());
    run('INSERT INTO pages VALUES(?,?,?,?,?,?,?)', pid, id, 'Home', '📄', JSON.stringify([{ id: rid(4), type: 'text', text: '' }]), 0, now());
    return send(res, 200, { id });
  }

  if ((r = p.match(/^\/api\/sites\/(\w+)$/))) {
    const site = q1('SELECT s.*,u.username owner FROM sites s JOIN users u ON u.id=s.owner_id WHERE s.id=?', r[1]);
    if (!canView(site, user)) return fail(res, site ? 403 : 404, site ? 'Private site' : 'Not found');
    if (m === 'GET') {
      let stats = {}; try { stats = JSON.parse(site.stats); } catch { }
      return send(res, 200, { site: { ...site, stats, evidence: JSON.parse(site.evidence), editable: !!canEdit(site, user) }, pages: q('SELECT id,title,icon,pos FROM pages WHERE site_id=? ORDER BY pos,updated', site.id),
        files: q('SELECT id,name,mime,size,created FROM files WHERE site_id=? ORDER BY created DESC', site.id) });
    }
    if (!canEdit(site, user)) return fail(res, 403, 'Not yours');
    if (m === 'PATCH') {
      const b = await readJson(req);
      const evidence = mergeEvidence(site.evidence, b.evidence === undefined ? {} : b.evidence);
      if (!evidence) return fail(res, 400, 'Invalid evidence');
      const vis = ['members', 'private', 'public'].includes(b.visibility) ? b.visibility : site.visibility;
      const status = ['idea', 'testing', 'live', 'retired'].includes(b.status) ? b.status : site.status;
      let stats = site.stats;
      if (b.stats && typeof b.stats === 'object') {
        const values = JSON.parse(stats || '{}');
        for (const k of ['pf', 'dd', 'wr', 'tpd', 'rr']) {
          if (!Object.hasOwn(b.stats, k)) continue;
          if (b.stats[k] === '' || b.stats[k] == null) delete values[k];
          else values[k] = String(b.stats[k]).slice(0, 20);
        }
        stats = JSON.stringify(values);
      }
      run('UPDATE sites SET title=?,icon=?,description=?,visibility=?,status=?,stats=?,evidence=?,updated=? WHERE id=?', String(b.title ?? site.title).slice(0, 100), String(b.icon ?? site.icon).slice(0, 8), String(b.description ?? site.description).slice(0, 300), vis, status, stats, evidence, now(), site.id);
      return send(res, 200, { ok: 1 });
    }
    if (m === 'DELETE') {
      for (const f of q('SELECT id FROM files WHERE site_id=?', site.id)) fs.rmSync(path.join(UPLOAD_DIR, f.id), { force: true });
      run('DELETE FROM sites WHERE id=?', site.id); return send(res, 200, { ok: 1 });
    }
  }
  if ((r = p.match(/^\/api\/sites\/(\w+)\/pages$/)) && m === 'POST') {
    const site = q1('SELECT * FROM sites WHERE id=?', r[1]);
    if (!canEdit(site, user)) return fail(res, 403, 'Not yours');
    const b = await readJson(req); const id = rid(5);
    const pos = (q1('SELECT MAX(pos) m FROM pages WHERE site_id=?', site.id).m ?? -1) + 1;
    run('INSERT INTO pages VALUES(?,?,?,?,?,?,?)', id, site.id, String(b.title || 'Untitled').slice(0, 100), '📄', JSON.stringify([{ id: rid(4), type: 'text', text: '' }]), pos, now());
    return send(res, 200, { id });
  }
  if ((r = p.match(/^\/api\/pages\/(\w+)$/))) {
    const page = q1('SELECT * FROM pages WHERE id=?', r[1]);
    const site = page && q1('SELECT * FROM sites WHERE id=?', page.site_id);
    if (!canView(site, user)) return fail(res, site ? 403 : 404, site ? 'Private site' : 'Not found');
    if (m === 'GET') {
      const have = new Set(q('SELECT id FROM files WHERE site_id=?', site.id).map((f) => f.id));
      const blocks = JSON.parse(page.blocks).filter((b) => !validBlock(b) || !b.file || have.has(b.file));
      return send(res, 200, { ...page, blocks, legacy: legacyIndexes(blocks), editable: !!canEdit(site, user) });
    }
    if (!canEdit(site, user)) return fail(res, 403, 'Not yours');
    if (m === 'PUT') {
      const b = await readJson(req);
      if (!b || typeof b !== 'object' || Array.isArray(b)) return fail(res, 400, 'Invalid page');
      const previous = JSON.parse(page.blocks);
      const blocks = b.blocks === undefined ? previous : b.blocks;
      if (!Array.isArray(blocks) || legacyContents(blocks) !== legacyContents(previous)) {
        return fail(res, 400, 'Invalid or changed legacy blocks');
      }
      const encoded = JSON.stringify(blocks);
      const stored = encoded === JSON.stringify(previous) ? page.blocks : encoded;
      run('UPDATE pages SET title=?,icon=?,blocks=?,updated=? WHERE id=?', String(b.title ?? page.title).slice(0, 100), String(b.icon ?? page.icon).slice(0, 8), stored, now(), page.id);
      run('UPDATE sites SET updated=? WHERE id=?', now(), site.id);
      return send(res, 200, { ok: 1 });
    }
    if (m === 'DELETE') {
      if (q1('SELECT COUNT(*) c FROM pages WHERE site_id=?', site.id).c < 2) return fail(res, 400, 'A site needs at least one page');
      run('DELETE FROM pages WHERE id=?', page.id); return send(res, 200, { ok: 1 });
    }
  }

  if ((r = p.match(/^\/api\/files\/(\w+)$/)) && m === 'DELETE') {
    const f = q1('SELECT * FROM files WHERE id=?', r[1]);
    const site = f && q1('SELECT * FROM sites WHERE id=?', f.site_id);
    if (!canEdit(site, user)) return fail(res, 403, 'Not yours');
    fs.rmSync(path.join(UPLOAD_DIR, f.id), { force: true }); run('DELETE FROM files WHERE id=?', f.id);
    return send(res, 200, { ok: 1 });
  }

  // upload: raw body, filename in query
  if (m === 'PUT' && p === '/api/upload') {
    const site = q1('SELECT * FROM sites WHERE id=?', url.searchParams.get('site') || '');
    if (!canEdit(site, user)) return fail(res, 403, 'Not yours');
    const name = path.basename(url.searchParams.get('name') || 'file').replace(/[\x00-\x1f"\\/]/g, '_').slice(0, 150);
    if (+req.headers['content-length'] > MAX_UPLOAD) return fail(res, 413, 'File too large');
    const id = rid(16), dest = path.join(UPLOAD_DIR, id);
    const out = fs.createWriteStream(dest); let size = 0, dead = false;
    req.on('data', (c) => { size += c.length; if (size > MAX_UPLOAD && !dead) { dead = true; out.destroy(); fs.rmSync(dest, { force: true }); fail(res, 413, 'File too large'); req.destroy(); } });
    req.pipe(out);
    const abort = () => { if (!dead) { dead = true; out.destroy(); fs.rmSync(dest, { force: true }); } };
    req.on('aborted', abort); out.on('error', (e) => { console.error('upload error', e.message); abort(); if (!res.headersSent) fail(res, 500, 'Could not write file (check folder permissions)'); });
    out.on('finish', () => {
      if (dead) return;
      const mime = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0];
      run('INSERT INTO files VALUES(?,?,?,?,?,?)', id, site.id, name, mime, size, now());
      send(res, 200, { id, name, size, mime });
    });
    return;
  }
  return fail(res, 404, 'Unknown endpoint');
}

function serveFile(req, res, url, id) {
  const f = q1('SELECT * FROM files WHERE id=?', id);
  const site = f && q1('SELECT * FROM sites WHERE id=?', f.site_id);
  if (hasBearer(req) || !f || !canView(site, userFrom(req))) return send(res, 404, 'Not found');
  const inline = INLINE_OK.test(f.mime) && url.searchParams.get('dl') !== '1';
  const fp = path.join(UPLOAD_DIR, f.id);
  if (!fs.existsSync(fp)) return send(res, 404, 'Missing');
  res.writeHead(200, {
    'Content-Type': inline ? f.mime : 'application/octet-stream', 'Content-Length': f.size,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Cache-Control': 'private, max-age=3600',
  });
  fs.createReadStream(fp).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let m;
    if ((m = url.pathname.match(/^\/files\/(\w+)$/))) return serveFile(req, res, url, m[1]);
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const fp = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!fp.startsWith(PUBLIC_DIR) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
    fs.createReadStream(fp).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) fail(res, 500, 'Server error');
  }
}).listen(PORT, process.env.HOST, () => {
  console.log('Trading Notes running on port ' + server.address().port);
});

setInterval(() => run('DELETE FROM sessions WHERE expires<?', now()), 3600e3).unref();
