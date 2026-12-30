'use strict';
const $app = document.getElementById('app');
let ME = null, INVITE = false, SLOGANS = [], LAST_SLOGAN = '';
function pickSlogan() { // random, never the same one twice in a row
  const pool = SLOGANS.length > 1 ? SLOGANS.filter((x) => x !== LAST_SLOGAN) : SLOGANS;
  LAST_SLOGAN = pool.length ? pool[Math.floor(Math.random() * pool.length)] : '';
  return LAST_SLOGAN;
}

// ---------- helpers ----------
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
let toastT;
function toast(msg, ms = 2400) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const fmtSize = (n) => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? Math.round(n / 1e3) + ' KB' : n + ' B';
const rid = () => Math.random().toString(36).slice(2, 8);
const debounce = (fn, ms) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = () => { clearTimeout(t); fn(); }; return d; };
const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
function linkify(text) {
  const out = [], re = /https?:\/\/[^\s<]+/g; let last = 0, m;
  while ((m = re.exec(text))) { out.push(text.slice(last, m.index), h('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer' }, m[0])); last = m.index + m[0].length; }
  out.push(text.slice(last)); return out;
}
const EMOJIS = ['📈','📉','📊','💹','💰','💵','🪙','🥇','🥈','🛢️','⛽','🌍','🇺🇸','🇪🇺','🇬🇧','🇯🇵','🤖','⚙️','🧠','🧪','🔬','🎯','⚡','🔥','🚀','💡','🔁','🔀','📰','🗓️','⏱️','🕐','🌙','☀️','🌊','🏔️','🐂','🐻','🦅','🐺','🦈','🧲','🛡️','⚖️','🎲','🧭','🔭','📐','🧮','📌','🏆','💎','🧱','🪤','🔔','🌀','♟️','🥷','👑','🧊'];
function field(f, inputs) {
  if (f.note) return h('div', { class: 'mute', style: 'margin:6px 0 2px' }, f.note);
  if (f.options) return inputs[f.name] = h('select', {}, f.options.map(([v, l]) => h('option', { value: v, selected: v === f.value }, l)));
  if (f.emoji) { // small dropdown with an emoji grid (rendered inline so it also works inside <dialog>)
    const val = inputs[f.name] = h('input', { type: 'hidden', value: f.value || '📈' });
    const btn = h('button', { type: 'button', class: 'emobtn' }, h('span', { class: 'emocur' }, val.value), h('span', { class: 'mute' }, '  ▾  choose icon'));
    const grid = h('div', { class: 'emogrid', hidden: true }, EMOJIS.map((e) => h('button', { type: 'button', class: 'emo', onclick: () => { val.value = e; btn.querySelector('.emocur').textContent = e; grid.hidden = true; } }, e)),
      h('input', { class: 'emoother', placeholder: 'or type any emoji', maxlength: 4, oninput: (e) => { if (e.target.value) { val.value = e.target.value; btn.querySelector('.emocur').textContent = e.target.value; } } }));
    btn.onclick = () => { grid.hidden = !grid.hidden; };
    return h('div', {}, val, btn, grid);
  }
  return inputs[f.name] = h('input', { type: f.type || 'text', min: f.min, step: f.step, value: f.value ?? '', maxlength: f.max || 100, placeholder: f.placeholder || '' });
}
function dialog(title, fields, okLabel = 'Save') {
  return new Promise((resolve) => {
    const inputs = {};
    const dlg = h('dialog', {}, h('h3', { style: 'margin:0' }, title),
      h('div', { class: 'dgrid' }, fields.map((f) => h('div', { class: f.half ? 'half' : 'full' }, h('label', {}, f.label), field(f, inputs)))),
      h('div', { class: 'row' }, h('button', { onclick: () => { dlg.close(); resolve(null); } }, 'Cancel'),
        h('button', { class: 'primary', onclick: () => { if (Object.values(inputs).some(input => !input.reportValidity())) return; const o = {}; for (const k in inputs) o[k] = inputs[k].value; dlg.close(); resolve(o); } }, okLabel)));
    dlg.addEventListener('close', () => { dlg.remove(); resolve(null); });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') dlg.querySelector('.primary').click(); });
    document.body.append(dlg); dlg.showModal();
  });
}

// ---------- uploads ----------
const IMG_RE = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/;
function uploadOne(siteId, file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/upload?site=${encodeURIComponent(siteId)}&name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && toast(`Uploading ${file.name} … ${Math.round(e.loaded / e.total * 100)}%`, 60000);
    xhr.onload = () => { let j = {}; try { j = JSON.parse(xhr.responseText); } catch { } if (xhr.status === 200) { toast(`Uploaded ${file.name} ✓`); resolve(j); } else { const m = j.error || (xhr.status === 413 ? 'File too large (server or proxy limit)' : `Upload failed (${xhr.status})`); toast('❌ ' + m, 5000); reject(new Error(m)); } };
    xhr.onerror = () => { toast('❌ Network error while uploading', 5000); reject(new Error('network')); };
    xhr.send(file);
  });
}
async function uploadMany(siteId, files) { const out = []; for (const f of files) { try { out.push(await uploadOne(siteId, f)); } catch { } } return out; }
// one hidden <input type=file> that lives in the document (unattached inputs are unreliable in some browsers)
let FILEIN = null;
function pickFiles(accept, cb) {
  if (!FILEIN) { FILEIN = h('input', { type: 'file', multiple: true, style: 'display:none' }); document.body.append(FILEIN); }
  FILEIN.value = ''; FILEIN.accept = accept || '';
  FILEIN.onchange = () => { const fs = [...FILEIN.files]; FILEIN.value = ''; if (fs.length) cb(fs); };
  FILEIN.click();
}
const fileIcon = (name, mime) => IMG_RE.test(mime) ? '🖼️' : ({ ex5: '🤖', mq5: '🤖', ex4: '🤖', mq4: '🤖', set: '⚙️', pdf: '📕', zip: '🗜️', rar: '🗜️', csv: '📊', xlsx: '📊', htm: '📊', html: '📊', txt: '📝' }[(name.split('.').pop() || '').toLowerCase()] || '📎');

// ---------- router ----------
async function route() {
  try { const me = await api('GET', '/api/me'); ME = me.user; INVITE = me.inviteRequired; } catch { }
  try { SLOGANS = await api('GET', '/api/slogans'); } catch { }
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  window.onbeforeunload = null; window.__saveNow = null; window.__page = null;
  if (parts[0] === 's' && parts[1]) return viewSite(parts[1], parts[2]);
  if (!ME) return viewAuth();
  return viewHome();
}
window.addEventListener('hashchange', () => { if (window.__saveNow) window.__saveNow(); route(); });

async function accessKey() {
  try {
    const url = '/api/access-key';
    const { created } = await api('GET', url);
    const message = h('p', {}, created ? 'Active since ' + new Date(created).toLocaleString() : 'No active key.');
    const action = h('button', { class: created ? 'danger' : 'primary', onclick: async () => {
      if (created && !confirm('Revoke the key? Your bot will lose access.')) return;
      action.disabled = true;
      try {
        if (created) {
          await api('DELETE', url);
          message.textContent = 'Key revoked.';
        } else {
          const { key } = await api('POST', url, {});
          const field = h('input', { readonly: true, 'aria-label': 'Personal access key', onclick: () => field.select() });
          field.value = key;
          message.replaceChildren('Copy this key now. It will only be shown once.', field);
          field.select();
        }
        action.remove();
      } catch (e) { message.textContent = e.message; action.disabled = false; }
    } }, created ? 'Revoke key' : 'Create key');
    const dlg = h('dialog', {}, h('h3', {}, 'Personal access key'),
      h('p', {}, 'Your bot can read and edit your ideas and pages, including private ones. No admin access. Keep the key secret and use HTTPS.'),
      message, h('div', { class: 'row' }, action, h('button', { onclick: () => dlg.close() }, 'Close')));
    dlg.onclose = () => dlg.remove();
    document.body.append(dlg);
    dlg.showModal();
  } catch (e) { toast(e.message); }
}

// ---------- copy the whole idea as plain text ----------
const PREFIX = { h1: '# ', h2: '## ', h3: '### ', bullet: '- ', quote: '> ' };
function blockText(b) {
  if (!b) return null;
  if (b.type === 'divider') return '---';
  if (b.type === 'table' && Array.isArray(b.rows)) return b.rows.map((r) => [].concat(r).join('\t')).join('\n');
  if (b.type === 'image') return b.caption ? `[Image: ${b.caption}]` : '[Image]';
  if (b.type === 'file') return `[File: ${b.name}]`;
  if (typeof b.text !== 'string') return null;
  return (b.type === 'todo' ? (b.done ? '[x] ' : '[ ] ') : PREFIX[b.type] || '') + b.text;
}
async function ideaText(site, pages) {
  const out = [site.title];
  if (site.description) out.push(site.description);
  const e = site.evidence || {}, delta = e.vsHold == null ? null : `vs buy & hold: ${e.vsHold > 0 ? '+' : ''}${e.vsHold} pp`;
  const facts = [EVIDENCE[e.kind], e.period, e.trades == null ? null : `${e.trades} trades`, e.costs == null ? null : e.costs ? 'costs included' : 'costs excluded', delta].filter(Boolean);
  if (facts.length) out.push(facts.join(' · '));
  const stats = STATS.filter(([k]) => site.stats?.[k]).map(([k, l]) => `${l}: ${site.stats[k]}`);
  if (stats.length) out.push(stats.join(' · '));
  for (const p of pages) {
    // the open page comes from the editor, so text typed a moment ago is included
    const page = window.__page?.id === p.id ? window.__page.get() : await api('GET', `/api/pages/${p.id}`);
    out.push('', `== ${page.title || 'Untitled'} ==`, ...page.blocks.map(blockText).filter((t) => t !== null));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return toast('All text copied ✓'); } catch { /* plain http: no clipboard API */ }
  const area = h('textarea', { class: 'copyarea', readonly: true, rows: 14 });
  area.value = text;
  const dlg = h('dialog', {}, h('h3', {}, 'Copy text'), area, h('div', { class: 'row' }, h('button', { onclick: () => dlg.close() }, 'Close')));
  dlg.onclose = () => dlg.remove();
  document.body.append(dlg); dlg.showModal(); area.select();
  if (document.execCommand('copy')) { dlg.close(); toast('All text copied ✓'); } else toast('Press Ctrl+C to copy');
}

function topbar(extra) {
  return h('div', { class: 'top' }, h('a', { class: 'brand', href: '#/' }, '📈 Trading Notes'), extra, h('span', { class: 'sp' }), h('span', { class: 'slogan' }, pickSlogan()), h('span', { class: 'sp' }),
    ME ? [h('button', { class: 'ghost', onclick: accessKey }, 'Access key'), h('span', { class: 'mute' }, ME.username + (ME.is_admin ? ' (admin)' : '')), h('button', { class: 'ghost', onclick: async () => { await api('POST', '/api/logout'); ME = null; location.hash = '#/'; route(); } }, 'Log out')]
      : h('button', { onclick: () => { location.hash = '#/'; } }, 'Log in'));
}

// ---------- auth ----------
function viewAuth() {
  let mode = 'login';
  const render = () => {
    const u = h('input', { placeholder: 'Username', autocomplete: 'username' }), p = h('input', { type: 'password', placeholder: 'Password', autocomplete: mode === 'login' ? 'current-password' : 'new-password' });
    const inv = h('input', { placeholder: 'Invite code' }), err = h('div', { class: 'err' });
    const go = async () => {
      try { await api('POST', mode === 'login' ? '/api/login' : '/api/register', { username: u.value, password: p.value, invite: inv.value }); route(); }
      catch (e) { err.textContent = e.message; }
    };
    p.addEventListener('keydown', (e) => e.key === 'Enter' && go());
    $app.replaceChildren(h('div', { class: 'auth' }, h('div', { style: 'font-size:54px' }, '📈'), h('h1', { style: 'margin:4px 0 6px' }, 'Trading Notes'), h('div', { class: 'slogan', style: 'margin-bottom:16px' }, pickSlogan()),
      u, p, mode === 'register' && INVITE ? inv : null, h('button', { class: 'primary', onclick: go }, mode === 'login' ? 'Log in' : 'Create account'), err,
      h('p', { class: 'mute' }, mode === 'login' ? 'No account yet? ' : 'Already registered? ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); mode = mode === 'login' ? 'register' : 'login'; render(); } }, mode === 'login' ? 'Sign up' : 'Log in'))));
    u.focus();
  };
  render();
}

// ---------- home ----------
const STATUS = { idea: ['💡', 'Idea'], testing: ['🧪', 'Testing'], live: ['🟢', 'Live'], retired: ['⚫', 'Retired'] };
const STATS = [['pf', 'Profit factor', '1.8'], ['dd', 'Max DD %', '8.1%'], ['wr', 'Win rate', '61%'], ['tpd', 'Trades / day', '2.4'], ['rr', 'Avg R:R', '1.5']];
const signCls = (v) => /^\s*\+/.test(v || '') ? 'pos' : /^\s*[-−]/.test(v || '') ? 'neg' : '';
const pill = (st) => h('span', { class: 'pill st-' + st }, STATUS[st]?.[0], ' ', STATUS[st]?.[1] || st);
function statTiles(stats, big) {
  const keys = STATS.filter(([k]) => stats[k]);
  if (!keys.length) return null;
  return h('div', { class: big ? 'stats big' : 'stats' }, keys.slice(0, big ? 5 : 4).map(([k, l]) => h('div', { class: 'stat' }, h('div', { class: 'sv' }, stats[k]), h('div', { class: 'sl' }, l))));
}
const EVIDENCE = { idea: 'Idea', backtest: 'Backtest', paper: 'Paper trading', real: 'Real money' };
function evidenceSummary(e = {}) {
  const delta = e.vsHold == null ? null : (e.vsHold > 0 ? '+' : '') + e.vsHold + ' pp';
  return h('div', { class: 'evidence' },
    h('div', {}, h('strong', {}, EVIDENCE[e.kind] || 'Evidence not specified'), e.period ? ' · ' + e.period : ''),
    h('div', {}, e.trades == null ? 'Trades unknown' : e.trades + (e.trades === 1 ? ' trade' : ' trades'),
      ' · ', e.costs == null ? 'Costs unknown' : e.costs ? 'Costs included' : 'Costs excluded'),
    h('div', {}, 'vs buy & hold  ', h('strong', { class: signCls(delta) }, delta || '—')));
}

function detailsDialog(site) {
  const e = site.evidence || {};
  const s = site.stats || {};
  return dialog(site ? 'Idea details' : 'New idea', [
    { name: 'icon', label: 'Icon', value: site.icon, emoji: true, half: true },
    { name: 'status', label: 'Status', value: site.status, half: true, options: Object.entries(STATUS).map(([k, v]) => [k, v[0] + ' ' + v[1]]) },
    { name: 'title', label: 'Title', value: site.title },
    { name: 'description', label: 'Short description (shown on the card)', placeholder: 'What is the idea in one sentence?', value: site.description, max: 300 },
    { name: '_n', label: '', note: 'Leave unknown results blank. Compare returns for the same asset and period.' },
    { name: 'kind', label: 'Evidence', value: e.kind, half: true, options: [['', 'Not specified'], ...Object.entries(EVIDENCE)] },
    { name: 'period', label: 'Period', value: e.period, placeholder: 'Jan–Jun 2026', half: true, max: 60 },
    { name: 'trades', label: 'Number of trades', type: 'number', min: 0, step: 1, value: e.trades, half: true },
    { name: 'costs', label: 'Costs included?', half: true, value: String(e.costs), options: [['', 'Unknown'], ['true', 'Yes'], ['false', 'No']] },
    { name: 'vsHold', label: 'Return minus buy & hold (percentage points)', type: 'number', step: 'any', value: e.vsHold, placeholder: 'e.g. 8% − 5% = 3' },
    ...STATS.map(([k, l, ph]) => ({ name: 'stat_' + k, label: l, value: s[k] || '', placeholder: 'e.g. ' + ph, half: true, max: 20 })),
    { name: 'visibility', label: 'Who can see it', value: site.visibility, options: [['members', 'All logged-in friends'], ['private', 'Private (owner and admin can view and edit)'], ['public', 'Anyone with the link']] }]);
}
const packDetails = (r) => ({ ...r,
  evidence: {
    kind: r.kind || null, period: r.period.trim() || null,
    trades: r.trades === '' ? null : Number(r.trades),
    costs: r.costs === '' ? null : r.costs === 'true',
    vsHold: r.vsHold === '' ? null : Number(r.vsHold)
  },
  stats: Object.fromEntries(STATS.map(([k]) => [k, r['stat_' + k]])) });

async function viewHome() {
  const sites = await api('GET', '/api/sites').catch(() => []);
  let filter = 'all', query = '';
  const create = async () => {
    const r = await detailsDialog({ icon: '💡', status: 'idea', title: '', description: '', visibility: 'members', stats: {} });
    if (!r || !r.title.trim()) return;
    const { id } = await api('POST', '/api/sites', { title: r.title, icon: r.icon });
    await api('PATCH', `/api/sites/${id}`, packDetails(r)); location.hash = `#/s/${id}`;
  };
  const card = (s) => h('a', { class: 'idea', href: `#/s/${s.id}` },
    h('div', { class: 'ih' }, h('div', { class: 'ic' }, s.icon), pill(s.status)),
    h('div', { class: 'it' }, s.title),
    h('div', { class: 'id' }, s.description || s.excerpt || 'No description yet'),
    evidenceSummary(s.evidence),
    statTiles(s.stats) || h('div', { class: 'stats empty' }, 'No stats yet'),
    h('div', { class: 'if' }, h('span', {}, s.owner_id === ME.id ? 'You' : '@' + s.owner), h('span', { class: 'sp' }), s.images ? h('span', {}, '🖼 ' + s.images) : null, s.files - s.images ? h('span', {}, '📎 ' + (s.files - s.images)) : null,
      s.visibility !== 'members' ? h('span', {}, s.visibility === 'public' ? '🌐' : '🔒 Owner + admin') : null));
  const grid = h('div', { class: 'ideas' });
  const draw = () => {
    const list = sites.filter((s) => (filter === 'all' || (filter === 'mine' ? s.owner_id === ME.id : s.status === filter)) && (!query || (s.title + ' ' + s.description + ' ' + s.owner + ' ' + s.excerpt).toLowerCase().includes(query)));
    grid.replaceChildren(h('button', { class: 'idea newidea', onclick: create }, h('div', { class: 'plus' }, '＋'), 'New idea / approach'), ...list.map(card));
  };
  const chips = h('div', { class: 'chips' });
  const drawChips = () => chips.replaceChildren(...[['all', 'All'], ['mine', 'Mine'], ...Object.entries(STATUS).map(([k, v]) => [k, v[0] + ' ' + v[1]])].map(([k, l]) => h('button', { class: 'chip' + (filter === k ? ' on' : ''), onclick: () => { filter = k; drawChips(); draw(); } }, l)));
  drawChips(); draw();
  $app.replaceChildren(topbar(), h('div', { class: 'wrap' }, h('h1', { class: 'big' }, `Hey ${ME.username} 👋`), h('div', { class: 'mute' }, 'Every box is a trading idea or approach. Click one to open the details and files.'),
    h('div', { class: 'toolbar' }, chips, h('input', { class: 'search', placeholder: 'Search ideas…', oninput: (e) => { query = e.target.value.toLowerCase(); draw(); } })), grid));
}

// ---------- site + page ----------
const TYPES = [['text', 'Text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['bullet', 'Bullet list'], ['todo', 'To-do'], ['quote', 'Quote'], ['callout', 'Callout 💡'], ['code', 'Code'], ['table', 'Table / results'], ['image', 'Image'], ['file', 'File (EA, set, report…)'], ['divider', 'Divider']];
const TEXTY = new Set(['text', 'h1', 'h2', 'h3', 'bullet', 'todo', 'quote', 'callout', 'code']);

async function viewSite(siteId, pageId) {
  let data;
  try { data = await api('GET', `/api/sites/${siteId}`); }
  catch (e) { $app.replaceChildren(topbar(), h('div', { class: 'wrap' }, h('h2', {}, e.message === 'Login required' || e.message === 'Private site' ? '🔒 ' + (ME ? e.message : 'Please log in to view this') : 'Not found'))); return; }
  const { site, pages } = data, edit = site.editable; let files = data.files;
  pageId = pageId || pages[0]?.id;

  const tabs = h('div', { class: 'tabs' }, pages.map((p) => h('a', { class: 'tab' + (p.id === pageId ? ' on' : ''), href: `#/s/${siteId}/${p.id}` }, p.icon, ' ', p.title || 'Untitled')),
    edit ? h('button', { class: 'tab add', onclick: async () => { const r = await dialog('New page', [{ name: 'title', label: 'Page title' }], 'Add'); if (!r) return; const { id } = await api('POST', `/api/sites/${siteId}/pages`, r); location.hash = `#/s/${siteId}/${id}`; } }, '＋ Page') : null);

  const hero = h('div', { class: 'hero' },
    h('div', { class: 'hl' }, h('div', { class: 'hic' }, site.icon), h('div', {}, h('div', { class: 'hrow' }, h('h1', {}, site.title), pill(site.status)), h('div', { class: 'mute' }, 'by @' + site.owner + (site.visibility !== 'members' ? (site.visibility === 'public' ? ' · 🌐 public link' : ' · 🔒 private · owner and admin can view and edit') : '')), site.description ? h('p', { class: 'hd' }, site.description) : null)),
    h('div', { class: 'hact' },
      edit ? h('button', { onclick: async () => { const r = await detailsDialog(site); if (r) { await api('PATCH', `/api/sites/${siteId}`, packDetails(r)); route(); } } }, '✏️ Edit details & stats') : null,
      h('button', { onclick: () => { navigator.clipboard?.writeText(location.href.split('#')[0] + '#/s/' + siteId); toast('Link copied'); } }, '🔗 Copy link'),
      h('button', { onclick: async () => { try { await copyText(await ideaText(site, pages)); } catch (e) { toast('Copy failed: ' + e.message); } } }, '📋 Copy all text'),
      edit ? h('button', { class: 'danger', onclick: async () => { if (confirm(`Delete "${site.title}" with all its pages and files?`)) { await api('DELETE', `/api/sites/${siteId}`); location.hash = '#/'; } } }, 'Delete') : null),
    evidenceSummary(site.evidence),
    statTiles(site.stats, true));

  const main = h('div', { class: 'docbox' });
  const attBox = h('div', { class: 'att' });
  const drawAtt = () => {
    const imgs = files.filter((f) => IMG_RE.test(f.mime)), others = files.filter((f) => !IMG_RE.test(f.mime));
    const del = (f) => edit ? h('button', { class: 'xdel', title: 'Delete file', onclick: async (e) => { e.preventDefault(); e.stopPropagation(); if (!confirm(`Delete ${f.name}?`)) return; await api('DELETE', `/api/files/${f.id}`); await refreshFiles(); } }, '✕') : null;
    attBox.replaceChildren(...[
      h('div', { class: 'atth' }, h('h2', {}, `Files & images`, h('span', { class: 'tag' }, files.length)),
        edit ? h('button', { class: 'primary', onclick: () => pickFiles('', (fs) => uploadMany(siteId, fs).then(refreshFiles)) }, '⬆ Upload files') : null),
      edit ? h('div', { class: 'dz', onclick: () => pickFiles('', (fs) => uploadMany(siteId, fs).then(refreshFiles)) }, 'Drop EA files, .set files, reports or screenshots here — or click to choose') : null,
      !files.length && !edit ? h('div', { class: 'mute' }, 'No files attached.') : null,
      imgs.length ? h('div', { class: 'thumbs' }, imgs.map((f) => h('a', { class: 'thumb', href: `/files/${f.id}`, target: '_blank', title: f.name }, h('img', { src: `/files/${f.id}`, loading: 'lazy', alt: f.name }), h('div', { class: 'tn' }, f.name), del(f)))) : null,
      others.length ? h('div', { class: 'flist' }, others.map((f) => h('div', { class: 'frow' }, h('div', { class: 'fi' }, fileIcon(f.name, f.mime)), h('div', { class: 'fm' }, h('div', { class: 'fn' }, f.name), h('div', { class: 'mute' }, fmtSize(f.size) + ' · ' + new Date(f.created).toLocaleDateString())),
        h('a', { class: 'dlbtn', href: `/files/${f.id}?dl=1`, download: f.name }, '⬇ Download'), del(f)))) : null].filter(Boolean));
  };
  const refreshFiles = async () => { files = (await api('GET', `/api/sites/${siteId}`)).files; drawAtt(); };
  drawAtt();
  if (edit) { // dropping anywhere on the idea uploads as attachment (page editor handles its own paste/drop)
    attBox.addEventListener('dragover', (e) => { e.preventDefault(); attBox.classList.add('drop'); });
    attBox.addEventListener('dragleave', () => attBox.classList.remove('drop'));
    attBox.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); attBox.classList.remove('drop'); uploadMany(siteId, [...e.dataTransfer.files]).then(refreshFiles); });
  }

  $app.replaceChildren(topbar(h('a', { class: 'back', href: '#/' }, '← All ideas')), h('div', { class: 'wrap narrow' }, hero, tabs, main, attBox));
  if (pageId) await renderPage(main, siteId, pageId, pages.length, refreshFiles);
}

async function renderPage(main, siteId, pageId, pageCount, onFilesChanged) {
  const page = await api('GET', `/api/pages/${pageId}`), edit = page.editable;
  let blocks = page.blocks, title = page.title, icon = page.icon;
  const legacy = new Set((page.legacy || []).map(i => blocks[i]));
  window.__page = { id: pageId, get: () => ({ title, blocks }) };
  const status = h('div', { class: 'status' }, edit ? 'All changes saved' : '');
  const save = debounce(async () => {
    try { await api('PUT', `/api/pages/${pageId}`, { title, icon, blocks }); status.textContent = 'All changes saved'; window.onbeforeunload = null; }
    catch (e) { status.textContent = 'Save failed: ' + e.message; }
  }, 700);
  const changed = () => { status.textContent = 'Saving…'; window.onbeforeunload = () => 'Unsaved'; save(); };
  window.__saveNow = () => save.flush();

  const list = h('div', { class: 'blocks' });
  const uploadFile = (file) => uploadOne(siteId, file);
  const blockFromFile = (up) => IMG_RE.test(up.mime) ? { id: rid(), type: 'image', file: up.id, caption: '' } : { id: rid(), type: 'file', file: up.id, name: up.name, size: up.size };
  const addFiles = async (files, at) => {
    for (const f of files) { try { const b = blockFromFile(await uploadFile(f)); blocks.splice(at ?? blocks.length, 0, b); if (at != null) at++; } catch { } }
    changed(); draw(); onFilesChanged?.();
  };

  // type / action menu
  let openMenu = null;
  const closeMenu = () => { openMenu?.remove(); openMenu = null; };
  document.addEventListener('mousedown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); });
  function showMenu(anchor, items) {
    closeMenu();
    const m = h('div', { class: 'menu' }, items.map((it) => it.label ? h('div', { class: 'lbl' }, it.label) : h('div', { onclick: () => { closeMenu(); it.run(); } }, it.text)));
    document.body.append(m); openMenu = m;
    const r = anchor.getBoundingClientRect(); m.style.left = Math.min(r.left, innerWidth - 240) + 'px'; m.style.top = Math.min(r.bottom + 4, innerHeight - 350) + 'px';
  }
  const typeItems = (cb) => TYPES.map(([t, l]) => ({ text: l, run: () => cb(t) }));
  const insertAt = (i, type) => {
    const b = { id: rid(), type };
    if (type === 'table') b.rows = [['Metric', 'Value'], ['Net profit', ''], ['Profit factor', ''], ['Max drawdown', '']];
    if (type === 'divider') { blocks.splice(i, 0, b); changed(); draw(); return; }
    if (type === 'image' || type === 'file') return pickFiles(type === 'image' ? 'image/*' : '', (fs) => addFiles(fs, i));
    b.text = ''; if (type === 'todo') b.done = false;
    blocks.splice(i, 0, b); changed(); draw(b.id);
  };

  function renderBlock(b, i) {
    if (legacy.has(b)) return h('div', { class: 'blk mute' }, 'Older block · preserved, read-only');
    const ctl = edit ? h('div', { class: 'ctl' },
      h('button', { title: 'Add block below', onclick: (e) => showMenu(e.currentTarget, typeItems((t) => insertAt(i + 1, t))) }, '＋'),
      h('button', { title: 'Options', onclick: (e) => showMenu(e.currentTarget, [
        ...(TEXTY.has(b.type) ? [{ label: 'Turn into' }, ...typeItems((t) => { if (TEXTY.has(t)) { b.type = t; if (t === 'todo') b.done = !!b.done; changed(); draw(b.id); } })] : []),
        { label: 'Actions' }, { text: '↑ Move up', run: () => { if (i > 0) { [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]]; changed(); draw(); } } },
        { text: '↓ Move down', run: () => { if (i < blocks.length - 1) { [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]]; changed(); draw(); } } },
        { text: '⎘ Duplicate', run: () => { blocks.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(b)), id: rid() }); changed(); draw(); } },
        { text: '🗑 Delete', run: () => { blocks.splice(i, 1); if (!blocks.length) blocks.push({ id: rid(), type: 'text', text: '' }); changed(); draw(); } }]) }, '⋮⋮')) : null;
    let body;
    if (b.type === 'divider') body = h('hr');
    else if (TEXTY.has(b.type)) {
      if (!edit) {
        body = h('div', { class: 'vtext' }, b.type === 'todo' ? [h('input', { type: 'checkbox', disabled: true, checked: !!b.done }), ' '] : null, b.type === 'code' ? b.text : linkify(b.text));
        if (b.type === 'bullet') body = h('div', { class: 'body' }, h('div', { class: 'vtext' }, linkify(b.text)));
      } else {
        const ta = h('textarea', { class: 'tx', rows: 1, 'data-id': b.id, placeholder: "Write something, or type '/' for blocks…", spellcheck: b.type !== 'code' });
        ta.value = b.text; requestAnimationFrame(() => grow(ta));
        ta.addEventListener('input', () => {
          b.text = ta.value; grow(ta); changed();
          if (ta.value === '/') showMenu(ta, typeItems((t) => { ta.value = ''; b.text = ''; if (TEXTY.has(t)) { b.type = t; changed(); draw(b.id); } else { blocks.splice(i, 1, { id: b.id, type: 'text', text: '' }); insertAt(i, t); } }));
        });
        ta.addEventListener('keydown', (e) => {
          const from = ta.selectionStart, to = ta.selectionEnd, prev = blocks[i - 1];
          if (e.key === 'Enter' && !e.shiftKey && b.type !== 'code') {
            e.preventDefault();
            const nb = { id: rid(), type: ['bullet', 'todo'].includes(b.type) && b.text ? b.type : 'text', text: '' };
            if (nb.type === 'todo') nb.done = false;
            if (from === 0 && to === 0 && ta.value) { blocks.splice(i, 0, nb); changed(); draw(b.id); } // push this line down
            else { nb.text = ta.value.slice(to); b.text = ta.value.slice(0, from); blocks.splice(i + 1, 0, nb); changed(); draw(nb.id); }
          } else if (e.key === 'Backspace' && from === 0 && to === 0 && ta.value && prev && !legacy.has(prev) && TEXTY.has(prev.type)) {
            e.preventDefault(); const at = prev.text.length; prev.text += ta.value; blocks.splice(i, 1); changed(); draw(prev.id); focusBlock(prev.id, at);
          } else if (e.key === 'Backspace' && !ta.value && blocks.length > 1) {
            e.preventDefault(); blocks.splice(i, 1); changed(); draw(blocks[Math.max(0, i - 1)]?.id, true);
          } else if (e.key === 'ArrowUp' && ta.selectionStart === 0 && i > 0) { e.preventDefault(); focusBlock(blocks[i - 1]?.id, true); }
          else if (e.key === 'ArrowDown' && ta.selectionEnd === ta.value.length && i < blocks.length - 1) { e.preventDefault(); focusBlock(blocks[i + 1]?.id); }
        });
        const inner = [];
        if (b.type === 'todo') inner.push(h('input', { type: 'checkbox', checked: !!b.done, onchange: (e) => { b.done = e.target.checked; changed(); draw(); } }));
        if (b.type === 'callout') inner.push(h('span', {}, '💡'));
        inner.push(ta);
        body = (b.type === 'bullet' || b.type === 'todo' || b.type === 'callout') ? h('div', { class: 'body' }, inner) : ta;
      }
    } else if (b.type === 'image') {
      const src = `/files/${b.file}`;
      body = h('div', {}, h('img', { class: 'im', src, loading: 'lazy', onclick: () => window.open(src, '_blank') }),
        edit ? h('input', { class: 'cap', value: b.caption || '', placeholder: 'Caption…', oninput: (e) => { b.caption = e.target.value; changed(); } }) : (b.caption ? h('div', { class: 'cap' }, b.caption) : null));
    } else if (b.type === 'file') {
      const icon = fileIcon(b.name, '');
      body = h('div', { class: 'filebox' }, h('div', { class: 'fi' }, icon), h('div', {}, h('div', { class: 'fn' }, b.name), h('div', { class: 'mute' }, fmtSize(b.size))), h('a', { class: 'dl', href: `/files/${b.file}?dl=1`, download: b.name }, '⬇ Download'));
    } else if (b.type === 'table') {
      body = tableEditor(b);
    }
    return h('div', { class: `blk t-${b.type}${b.done ? ' done' : ''}`, 'data-bid': b.id }, ctl, body);
  }

  function cell(b, ri, ci, value) {
    const el = h('div', { class: 'cell', 'data-r': ri, 'data-c': ci }, value);
    try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
    el.addEventListener('input', () => { b.rows[ri][ci] = el.textContent; changed(); });
    el.addEventListener('keydown', (e) => { // Enter jumps to the cell below, like in a spreadsheet
      if (e.key !== 'Enter' || e.shiftKey) return;
      e.preventDefault(); el.closest('table').querySelector(`[data-r="${ri + 1}"][data-c="${ci}"]`)?.focus();
    });
    el.addEventListener('paste', (e) => {
      const t = e.clipboardData.getData('text');
      e.preventDefault();
      if (!/[\t\n]/.test(t.trim())) return void document.execCommand('insertText', false, t.trim());
      const grid = t.trim().split(/\r?\n/).map((l) => l.split('\t')); const w = Math.max(...grid.map((g) => g.length));
      b.rows = grid.map((g) => Array.from({ length: w }, (_, k) => g[k] ?? '')); changed(); draw();
    });
    return el;
  }

  function tableEditor(b) {
    const rows = b.rows, num = (s) => /^[+-]?[\d\s.,]+%?$/.test(s) && /\d/.test(s);
    const colorize = (s) => num(s) && /^[+-]/.test(s.trim()) ? (s.trim()[0] === '-' ? 'neg' : 'pos') : '';
    const tbl = h('table', {}, rows.map((r, ri) => h('tr', { class: ri === 0 ? 'hd' : '' }, r.map((c, ci) => edit
      ? h('td', {}, cell(b, ri, ci, c))
      : h('td', { class: 'v ' + colorize(c) }, c)))));
    const tools = edit ? h('div', { class: 'tb' }, h('button', { onclick: () => { rows.push(rows[0].map(() => '')); changed(); draw(); } }, '+ Row'), h('button', { onclick: () => { rows.forEach((r) => r.push('')); changed(); draw(); } }, '+ Column'),
      h('button', { onclick: () => { if (rows.length > 1) { rows.pop(); changed(); draw(); } } }, '− Row'), h('button', { onclick: () => { if (rows[0].length > 1) { rows.forEach((r) => r.pop()); changed(); draw(); } } }, '− Column'),
      h('span', { class: 'mute' }, 'Tip: paste from Excel/MT5 report to fill the table')) : null;
    return h('div', { class: 'tbl' }, tbl, tools);
  }

  function focusBlock(id, end) { const ta = list.querySelector(`textarea[data-id="${id}"]`); if (ta) { ta.focus(); const p = typeof end === 'number' ? end : end ? ta.value.length : 0; ta.setSelectionRange(p, p); } }
  function draw(focusId, end) {
    const y = scrollY; list.replaceChildren(...blocks.map(renderBlock)); scrollTo(0, y);
    list.querySelectorAll('textarea.tx').forEach(grow);
    if (focusId) focusBlock(focusId, end);
  }

  const newLine = (i) => { const nb = { id: rid(), type: 'text', text: '' }; blocks.splice(i, 0, nb); changed(); draw(nb.id); };
  const isEmptyLine = (b) => b && !legacy.has(b) && b.type === 'text' && !b.text;
  const tail = edit ? h('div', { class: 'tail', title: 'Click to write here', onclick: () => { const last = blocks[blocks.length - 1]; if (isEmptyLine(last)) focusBlock(last.id); else newLine(blocks.length); } }) : null;
  const titleEl = edit ? h('input', { class: 'ptitle', value: title, placeholder: 'Untitled', oninput: (e) => { title = e.target.value; changed(); }, onkeydown: (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault(); if (isEmptyLine(blocks[0])) focusBlock(blocks[0].id); else newLine(0);
  } }) : h('h1', { class: 'ptitle' }, title);
  const iconEl = h('button', { class: 'picon', disabled: !edit, onclick: async () => { const r = await dialog('Page icon', [{ name: 'icon', label: 'Icon', value: icon, emoji: true }]); if (r) { icon = r.icon; iconEl.textContent = icon; changed(); } } }, icon);
  const delPage = edit && pageCount > 1 ? h('button', { class: 'ghost danger', onclick: async () => { if (confirm('Delete this page?')) { window.__saveNow = null; await api('DELETE', `/api/pages/${pageId}`); location.hash = `#/s/${siteId}`; route(); } } }, 'Delete page') : null;
  const addRow = edit ? h('div', { class: 'addrow' },
    h('button', { onclick: () => insertAt(blocks.length, 'text') }, '＋ Text'),
    h('button', { onclick: () => insertAt(blocks.length, 'table') }, '＋ Results table'),
    h('button', { onclick: () => insertAt(blocks.length, 'image') }, '🖼 Image'),
    h('button', { onclick: () => insertAt(blocks.length, 'file') }, '📎 Upload file'),
    h('button', { onclick: (e) => showMenu(e.currentTarget, typeItems((t) => insertAt(blocks.length, t))) }, 'More…'), delPage) : null;
  const pageEl = h('div', { class: 'page' }, iconEl, titleEl, status, h('div', { style: 'height:14px' }), list, tail, addRow,
    edit ? h('div', { class: 'mute', style: 'margin-top:24px' }, 'Drop or paste images / files anywhere on this page to upload them.') : null);
  main.replaceChildren(pageEl);
  draw();

  if (edit) {
    main.addEventListener('dragover', (e) => { e.preventDefault(); main.classList.add('drop'); });
    main.addEventListener('dragleave', (e) => { if (e.target === main || !main.contains(e.relatedTarget)) main.classList.remove('drop'); });
    main.addEventListener('drop', (e) => { e.preventDefault(); main.classList.remove('drop'); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
    document.onpaste = (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length && location.hash.includes(pageId)) { e.preventDefault(); addFiles(fs.map((f) => f.name === 'image.png' ? new File([f], `screenshot-${Date.now()}.png`, { type: f.type }) : f)); } };
  } else document.onpaste = null;
}

route();
