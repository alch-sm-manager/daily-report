{
const $ = s => document.querySelector(s), V = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = x => x.toLocaleString('en-MY'), sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const BR = { hq: 'HQ', ipoh: 'Ipoh', kb: 'Kota Bharu', jb: 'Johor Bahru' };
const SHARED = { walkin: 'Walk in', shopee: 'Shopee', ttshop: 'TikTok Shop', lazada: 'Lazada', website: 'Website' };
const OWN = { personal: 'Personal', booth: 'Booth', bulk: 'Bulk' }, CH = { ...SHARED, ...OWN };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mon = m => MON[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
const addDay = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const addMon = (m, k) => { const t = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + k; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
const nice = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const days = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const keep = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

/* The personal link carries the key after #k=. It is remembered on this device and taken out of the address bar. */
let token = keep('produk') || '';
const readLink = () => { const k = location.hash.match(/^#k=([a-z0-9]+)$/); if (!k) return false; token = k[1]; keep('produk', token); history.replaceState(null, '', location.pathname + '#fill'); return true; };
readLink();
const api = window.DEMO || (async (fn, req) => {
  const r = await fetch(DB.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: DB.key, 'content-type': 'application/json' }, body: JSON.stringify({ req: { token, ...req } }) });
  const d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.message || 'HTTP ' + r.status); return d;
});

let me, people, products, P = {}, today, tab = 'fill';
const S = { d: '', b: '', ch: 'walkin', per: '', p: '', q: '', m: '', rb: '', rc: '', rp: '' };
let day = { rows: [], done: [] }, rep = null, seq = 0;
const E = new Map(); // unsaved boxes: day|branch|channel|person|product|colour -> number
let msgT; const say = (t, ok) => { clearTimeout(msgT); const m = $('#msg'); m.textContent = t || ''; m.className = ok ? 'ok' : ''; if (ok) msgT = setTimeout(() => say(''), 3500); };
const why = e => /LINK/.test(e.message) ? (lock(), '') : /AKSES/.test(e.message) ? 'You don’t have access to change that.' : /DATA/.test(e.message) ? 'That could not be saved. Check the figures and date.' : 'Can’t connect. Check your internet and try again.';
const who = id => people.find(p => p.id === id)?.name || (id ? 'manager' : '');
const setMe = r => { me = r.me; people = r.people; products = r.products; today = r.today; P = Object.fromEntries(products.map(p => [p.id, p])); if (me.mgr) { token = people.find(p => p.id === me.id)?.token || token; if (!window.DEMO) keep('produk', token); } };

function lock() {
  try { localStorage.removeItem('produk'); } catch {} $('#top').hidden = $('#save').hidden = true;
  V.innerHTML = `<div class="in"><h1>Open your own link</h1><p>This report has no password. Everyone has a personal link, and this phone remembers it after the first time.</p><p>If yours doesn’t open, it may have been replaced. Ask your manager to send it again.</p></div>`;
}
async function start() {
  if (!token && !window.DEMO) return lock();
  try { setMe(await api('produk_baca', { op: 'me' })); }
  catch (e) { if (/LINK/.test(e.message)) return lock(); V.innerHTML = '<h1>Can’t connect</h1><p>Check your internet, then try again.</p><button class="k" id="again">Try again</button>'; $('#again').onclick = start; return; }
  S.d = today; S.b = me.branch; S.per = me.id; S.m = today.slice(0, 7); $('#top').hidden = false; $('#hi').textContent = me.name + ', ' + (me.mgr ? 'all branches' : BR[me.branch]); route();
}
const ICON = { fill: '<path d="M6 3h12v18H6zM9.500 8h5M9.500 12h5M9.500 16h3"/>', report: '<path d="M4 20h16M7.500 20v-6M12 20V6M16.500 20v-9"/>', status: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 12l2.500 2.500 4.500-5"/>', setup: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>' };
function route() {
  if (!me) return;
  const tabs = { fill: 'Fill in', report: 'Report', ...(me.mgr ? { status: 'Who reported', setup: 'Setup' } : {}) };
  tab = tabs[location.hash.slice(1)] ? location.hash.slice(1) : 'fill';
  $('#nav').className = me.mgr ? 'many' : '';
  $('#nav').innerHTML = Object.entries(tabs).map(([k, t]) => `<a href="#${k}" title="${t}" ${k === tab ? 'class="on" aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg><span>${t}</span></a>`).join('');
  say(''); scrollTo(0, 0); bar(); $('#tip').hidden = true;
  if (tab === 'fill') loadDay(); else if (tab === 'setup') vSetup(); else loadRep();
}
addEventListener('hashchange', () => { if (readLink()) { E.clear(); me = null; start(); } else route(); });

/* Fill in */
const person = () => OWN[S.ch] ? S.per : '';
const key = (p, c) => [S.d, S.b, S.ch, person(), p, c].join('|');
const saved = (ch, per, p, c) => day.rows.find(r => r.channel === ch && r.person === per && r.product === p && r.colour === c);
// Units in the saved report plus unsaved boxes, for one channel or one product.
function units(f) {
  const m = new Map(day.rows.map(r => [[S.d, S.b, r.channel, r.person, r.product, r.colour].join('|'), r.qty]));
  for (const [k, v] of E) if (k.startsWith(S.d + '|' + S.b + '|')) m.set(k, v);
  let t = 0; for (const [k, v] of m) { const x = k.split('|'); if (f(x[2], x[3], x[4])) t += v; } return t;
}
async function loadDay() {
  const g = ++seq; if (!V.querySelector('.fill')) V.innerHTML = '<h1>Fill in sales</h1><p class="mute">Loading</p>';
  try { const r = await api('produk_baca', { op: 'day', day: S.d, branch: S.b }); if (g !== seq) return; day = r; vFill(); } catch (e) { if (g === seq) say(why(e)); }
}
function vFill() {
  const team = people.filter(p => p.branch === S.b && (p.active || p.id === S.per)); if (!team.some(p => p.id === S.per)) S.per = team[0]?.id || '';
  const chip = ([k, t]) => { const u = units((c, p) => c === k && (!OWN[k] || p === S.per)); return `<button data-ch="${k}" aria-pressed="${S.ch === k}">${t}${u ? `<b>${n(u)}</b>` : ''}</button>`; };
  const all = day.rows.slice().sort((a, b) => Object.keys(CH).indexOf(a.channel) - Object.keys(CH).indexOf(b.channel) || a.person.localeCompare(b.person) || (P[a.product]?.sort - P[b.product]?.sort));
  V.innerHTML = `<h1>Fill in sales</h1>
  <div class="row"><label>Date<input type="date" id="d" value="${S.d}" min="2026-12-01" max="${today}"></label>
  ${me.mgr ? `<label>Branch<select id="b">${Object.entries(BR).map(([k, t]) => `<option value="${k}" ${k === S.b ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}</div>
  <div class="own"><div><p>Shared by the whole branch. Only one person needs to fill it in.</p><div class="chips">${Object.entries(SHARED).map(chip).join('')}</div></div>
  <div><p>${me.mgr ? 'By person' : 'Your own sales'}</p><div class="chips">${Object.entries(OWN).map(chip).join('')}</div>${me.mgr && OWN[S.ch] ? `<label style="display:block;margin-top:10px;max-width:240px"><small>Whose sales</small><select id="per">${team.map(p => `<option value="${esc(p.id)}" ${p.id === S.per ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}</div></div>
  <div class="fill ${S.p ? 'has' : ''}"><div class="card pick"><input id="q" type="search" placeholder="Find a product" aria-label="Find a product" value="${esc(S.q)}"><div id="list"></div></div>
  <div class="card" id="boxes"></div></div>
  <section class="card w sum"><h2>${nice(S.d)}, ${BR[S.b]}</h2>
  <ul class="team">${team.map(p => { const x = day.done.find(z => z.person === p.id); return `<li class="${x ? 'y' : ''}">${esc(p.name)}: ${x ? (x.none ? 'no sales' : 'reported') : 'not yet'}</li>`; }).join('')}</ul>
  ${all.length ? `<table><thead><tr><th>Sold through</th><th class="l">Product</th><th>Units</th></tr></thead><tbody>${all.map(r => `<tr><td>${CH[r.channel]}${r.person ? ' <small>' + esc(who(r.person)) + '</small>' : ''}</td><td class="l">${esc(P[r.product]?.name || r.product)}${r.colour ? ' <small>' + esc(r.colour) + '</small>' : ''}</td><td>${n(r.qty)}</td></tr>`).join('')}<tr><td colspan="2"><b>Total</b></td><td><b>${n(sum(all, r => r.qty))}</b></td></tr></tbody></table>` : '<p class="mute">Nothing saved for this day yet.</p>'}
  ${day.done.some(x => x.person === me.id) ? '' : '<button id="none" style="margin-top:14px">I had no sales this day</button>'}</section>`;
  list(); boxes(); bar();
  $('#d').onchange = e => { if (!e.target.value || e.target.value > today) { e.target.value = S.d; return; } S.d = e.target.value; loadDay(); };
  if ($('#b')) $('#b').onchange = e => { S.b = e.target.value; loadDay(); };
  if ($('#per')) $('#per').onchange = e => { S.per = e.target.value; vFill(); };
  $('#q').oninput = e => { S.q = e.target.value; list(); };
  if ($('#none')) $('#none').onclick = async e => { e.target.disabled = true; try { day = await api('produk_simpan', { op: 'none', day: S.d, branch: S.b }); vFill(); say('Saved', 1); } catch (x) { e.target.disabled = false; say(why(x)); } };
}
function list() {
  const q = S.q.trim().toLowerCase(), l = products.filter(p => p.active && (!q || (p.name + ' ' + p.cat).toLowerCase().includes(q)));
  $('#list').innerHTML = [...new Set(l.map(p => p.cat))].map(c => `<h3>${esc(c)}</h3>` + l.filter(p => p.cat === c).map(p => { const u = units((ch, pe, x) => x === p.id && ch === S.ch && pe === person()); return `<button data-p="${esc(p.id)}" aria-pressed="${S.p === p.id}">${esc(p.name)}${u ? `<b>${n(u)}</b>` : ''}</button>`; }).join('')).join('') || '<p class="mute" style="margin-top:12px">No product by that name.</p>';
}
function boxes() {
  const p = P[S.p], el = $('#boxes');
  if (!p) { el.innerHTML = `<h2>Choose a product</h2><p>Pick one from the list, then type how many units were sold in each colour.</p>`; return; }
  const old = day.rows.filter(r => r.channel === S.ch && r.person === person() && r.product === p.id).map(r => r.colour);
  const cs = [...new Set([...(p.colours.length ? p.colours : ['']), ...old])];
  el.innerHTML = `<button id="all">All products</button><h2>${esc(p.name)}</h2><p class="mute">${CH[S.ch]}${person() ? ', ' + esc(who(S.per)) : ''}. Units sold on ${nice(S.d)}.</p><div class="box">${cs.map((c, i) => {
    const s = saved(S.ch, person(), p.id, c), k = key(p.id, c), e = E.get(k), v = e ?? s?.qty;
    return `<label class="${e !== undefined ? 'ch' : s ? 'has' : ''}"><span>${esc(c || 'Units')}</span><input id="c${i}" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="0" data-c="${esc(c)}" value="${v || ''}"><small>${s ? (e !== undefined ? `Saved: ${s.qty}` : 'Saved') + (person() ? '' : ' by ' + esc(who(s.by))) : ''}</small></label>`; }).join('')}</div>`;
}
V.addEventListener('input', e => {
  const c = e.target.dataset.c; if (c === undefined) return;
  const t = e.target.value.replace(/\D/g, ''); if (t !== e.target.value) e.target.value = t;
  const k = key(S.p, c), was = saved(S.ch, person(), S.p, c)?.qty || 0, v = +t || 0;
  v > 100000 || v === was ? E.delete(k) : E.set(k, v); if (v > 100000) { e.target.value = was || ''; say('That figure is too large.'); }
  e.target.closest('label').className = E.has(k) ? 'ch' : was ? 'has' : ''; bar(); list();
});
V.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.c !== undefined) { e.preventDefault(); const l = [...V.querySelectorAll('[data-c]')], x = l[l.indexOf(e.target) + 1]; x ? (x.focus(), x.select()) : save(); } });
function bar() {
  const o = [...E.keys()].filter(k => !k.startsWith(S.d + '|' + S.b + '|')).length;
  $('#save').hidden = !E.size || tab !== 'fill'; $('#save-t').textContent = `${E.size} not saved${o ? `, ${o} on another day` : ''}`;
}
let saving = false;
async function save() {
  if (saving || !E.size) return; saving = true; const b = $('#save-b'); b.disabled = true; b.textContent = 'Saving';
  const groups = Map.groupBy ? Map.groupBy([...E], ([k]) => k.split('|').slice(0, 2).join('|')) : [...E].reduce((m, x) => { const g = x[0].split('|').slice(0, 2).join('|'); return m.set(g, [...(m.get(g) || []), x]); }, new Map());
  let err = '';
  for (const [g, items] of groups) {
    const [d, br] = g.split('|'), here = d === S.d && br === S.b;
    try {
      const cur = here ? day : await api('produk_baca', { op: 'day', day: d, branch: br });
      const cells = items.map(([k, qty]) => { const [, , channel, per, product, colour] = k.split('|'); return { channel, person: per, product, colour, qty, was: cur.rows.find(r => r.channel === channel && r.person === per && r.product === product && r.colour === colour)?.qty || 0 }; });
      const r = await api('produk_simpan', { op: 'sales', day: d, branch: br, cells });
      for (const [k, q] of items) if (E.get(k) === q) E.delete(k);
      if (d === S.d && br === S.b) day = r;
    } catch (e) {
      if (/BERUBAH/.test(e.message)) { try { day = here ? await api('produk_baca', { op: 'day', day: d, branch: br }) : day; } catch {} err = 'A teammate just changed one of these boxes. Their figure is shown under the box. Check yours, then save again.'; }
      else err = why(e) || err;
    }
  }
  saving = false; b.disabled = false; b.textContent = 'Save'; if (!token && !window.DEMO) return;
  if (tab === 'fill' && V.querySelector('.fill')) vFill(); err ? say(err) : say('Saved', 1);
}
$('#save-b').onclick = save;
addEventListener('beforeunload', e => { if (E.size) e.preventDefault(); });
V.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.ch) { S.ch = t.dataset.ch; vFill(); }
  else if (t.dataset.p) { S.p = t.dataset.p; $('.fill').classList.add('has'); list(); boxes(); if (innerWidth <= 820) $('#boxes').scrollIntoView({ block: 'start' }); $('#c0')?.focus({ preventScroll: true }); }
  else if (t.id === 'all') { S.p = ''; $('.fill').classList.remove('has'); list(); boxes(); }
  else if (t.dataset.rp) { S.rp = t.dataset.rp; vRep(); if (innerWidth < 900) $('#col').scrollIntoView({ block: 'start' }); }
});

/* Report */
async function loadRep() {
  const g = ++seq; V.innerHTML = `<h1>${tab === 'status' ? 'Who reported' : 'Product report'}</h1><p class="mute">Loading</p>`;
  try { const r = await api('produk_baca', { op: 'report', month: S.m }); if (g !== seq) return; rep = r; tab === 'status' ? vStatus() : vRep(); } catch (e) { if (g === seq) say(why(e)); }
}
const months = () => { const r = [], end = today.slice(0, 7); for (let m = end; m >= '2026-12' && r.length < 24; m = addMon(m, -1)) r.push(m); return r; };
const pickM = () => `<label>Month<select id="m">${months().map(m => `<option value="${m}" ${m === S.m ? 'selected' : ''}>${mon(m)}</option>`).join('')}</select></label>`;
const diff = (a, b) => !b ? (a ? '<span class="up">new</span>' : '') : a === b ? '<span class="mute">same</span>' : `<span class="${a > b ? 'up' : 'dn'}">${a > b ? '▲' : '▼'} ${Math.abs(Math.round((a / b - 1) * 100))}%</span>`;
const group = (rows, i) => { const m = new Map(); for (const r of rows) { const o = m.get(r[i]) || { k: r[i], a: 0, b: 0 }; r[0] ? o.a += r[6] : o.b += r[6]; m.set(r[i], o); } return [...m.values()].sort((x, y) => y.a - x.a || y.b - x.b); };
function bars(l, name, attr) {
  const top = Math.max(1, ...l.map(x => Math.max(x.a, x.b))), pv = mon(rep.prev);
  return l.map(x => { const t = attr ? 'button' : 'div'; return `<${t} class="br" ${attr ? `${attr}="${esc(x.k)}" aria-pressed="${S.rp === x.k}"` : ''} data-tip="${esc(name(x.k))}: ${n(x.a)} units, ${n(x.b)} in ${pv}"><span>${esc(name(x.k))}</span><b>${n(x.a)}</b><span>${diff(x.a, x.b)}</span><span class="tr"><i style="width:${x.a / top * 100}%"></i>${x.b ? `<u style="left:calc(${x.b / top * 100}% - 3px)"></u>` : ''}</span></${t}>`; }).join('') || '<p class="mute">No sales yet.</p>';
}
function vRep() {
  const ok = (b, c) => (!S.rb || b === S.rb) && (!S.rc || c === S.rc);
  const R = rep.rows.filter(r => ok(r[1], r[2])), A = sum(R.filter(r => r[0]), r => r[6]), B = sum(R.filter(r => !r[0]), r => r[6]);
  const part = rep.cut < 31, cut = Math.min(rep.cut, days(rep.prev)), pv = part ? `1 to ${cut} ${mon(rep.prev)}` : mon(rep.prev);
  const prod = group(R, 4); if (!prod.some(x => x.k === S.rp)) S.rp = prod[0]?.k || '';
  const catR = R.map(r => { const x = [...r]; x[4] = P[r[4]]?.cat || 'Other'; return x; }), pr = P[S.rp], rows = R.filter(r => r[4] === S.rp);
  const dl = Array(days(rep.month)).fill(0); for (const r of rep.daily) if (ok(r[1], r[2])) dl[r[0] - 1] += r[4];
  const ml = Array.from({ length: 12 }, (_, i) => [addMon(rep.month, i - 11), 0]); for (const r of rep.trend) if (ok(r[1], r[2])) { const o = ml.find(x => x[0] === r[0]); if (o) o[1] += r[4]; }
  const first = ml.findIndex(x => x[1]), yr = ml.slice(first < 0 ? 11 : Math.min(first, 9)), dm = Math.max(1, ...dl), ym = Math.max(1, ...yr.map(x => x[1]));
  const own = group(R.filter(r => r[3]), 3), opt = (o, v, t) => `<option value="">${t}</option>` + Object.entries(o).map(([k, x]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${x}</option>`).join('');
  const key2 = `<div class="key"><span><i></i>${mon(rep.month)}</span><span><u></u>${pv}</span></div>`;
  V.innerHTML = `<h1>Product report</h1><div class="row">${pickM()}${me.mgr ? `<label>Branch<select id="rb">${opt(BR, S.rb, 'All branches')}</select></label>` : ''}<label>Sold through<select id="rc">${opt(CH, S.rc, 'Everything')}</select></label>${window.DEMO ? '' : '<button id="csv">Download CSV</button>'}</div>
  <div class="g"><section class="card hero s4"><h2>${mon(rep.month)}</h2><strong>${n(A)}</strong><p>units sold. ${B ? `${n(Math.abs(A - B))} ${A >= B ? 'more' : 'fewer'} than ${pv} (${n(B)}).` : `No figures for ${pv} to compare with.`}</p></section>
  <section class="card s8"><h2>By category</h2><div class="cats">${group(catR, 4).map(x => `<div><span>${esc(x.k)}</span><b>${n(x.a)}</b><span>${diff(x.a, x.b)} <small>from ${n(x.b)}</small></span></div>`).join('') || '<p class="mute">No sales yet.</p>'}</div></section>
  <section class="card w s7"><h2>Day by day</h2><div class="cols">${dl.map((v, i) => `<div data-tip="${i + 1} ${mon(rep.month)}: ${n(v)} units"><i style="height:${v / dm * 100}%"></i></div>`).join('')}</div><div class="ax">${dl.map((_, i) => `<span>${i === 0 || (i + 1) % 5 === 0 ? i + 1 : ''}</span>`).join('')}</div></section>
  <section class="card w s5"><h2>Month by month</h2><div class="cols y">${yr.map(([m, v]) => `<div class="${m === rep.month ? 'now' : ''}" data-tip="${mon(m)}: ${n(v)} units${part && m === rep.month ? ' so far' : ''}"><em>${v ? n(v) : ''}</em><i style="height:${v / ym * 100}%"></i></div>`).join('')}</div><div class="ax">${yr.map(([m]) => `<span>${MON[+m.slice(5) - 1]}</span>`).join('')}</div></section>
  <section class="card w s5"><h2>Products</h2>${key2}${bars(prod, k => P[k]?.name || k, 'data-rp')}</section>
  <section class="card w s7" id="col"><h2>${pr ? esc(pr.name) : 'Colours'}</h2>${pr ? `<p class="mute">Choose another product from the list to see its colours.</p>${key2}<div class="two">${bars(group(rows, 5), k => k || 'No colour')}</div><h3>Sold through</h3>${bars(group(rows, 2), k => CH[k])}` : '<p class="mute">No sales yet.</p>'}</section>
  <section class="card w s6"><h2>Sold through</h2>${bars(group(R, 2), k => CH[k])}</section>
  <section class="card w s6">${me.mgr && !S.rb ? `<h2>Branches</h2>${bars(group(R, 1), k => BR[k])}` : ''}<h2 ${me.mgr && !S.rb ? 'style="margin-top:22px"' : ''}>Personal, booth and bulk by person</h2>${bars(own, who)}</section></div>`;
  $('#m').onchange = e => { S.m = e.target.value; loadRep(); };
  if ($('#rb')) $('#rb').onchange = e => { S.rb = e.target.value; vRep(); };
  $('#rc').onchange = e => { S.rc = e.target.value; vRep(); };
  if ($('#csv')) $('#csv').onclick = () => {
    // A leading = + - @ would run as a formula in Excel.
    const q = s => { s = String(s); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const t = [['Month', 'Branch', 'Sold through', 'Person', 'Category', 'Product', 'Colour', 'Units'], ...R.filter(r => r[0]).map(r => [rep.month, BR[r[1]], CH[r[2]], who(r[3]), P[r[4]]?.cat, P[r[4]]?.name, r[5], r[6]])].map(r => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/csv' })); a.download = `product-sales-${rep.month}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}
const tip = $('#tip'), showTip = e => { const t = e.target.closest?.('[data-tip]'); if (!t) { tip.hidden = true; return; } tip.textContent = t.dataset.tip; tip.hidden = false; const r = t.getBoundingClientRect(), x = e.clientX ?? r.left; tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(8, (e.clientY ?? r.top) - tip.offsetHeight - 14) + 'px'; };
V.addEventListener('pointermove', showTip); V.addEventListener('pointerdown', showTip); V.addEventListener('pointerleave', () => { tip.hidden = true; }); addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

/* Who reported */
function vStatus() {
  const N = days(rep.month), cur = rep.month === today.slice(0, 7), last = cur ? +today.slice(8) : N, D = new Map(rep.done.map(x => [x[1] + '|' + x[0], x[2]]));
  const act = people.filter(p => p.active || rep.done.some(x => x[1] === p.id)), wait = cur ? people.filter(p => p.active && !p.mgr && !D.has(p.id + '|' + last)) : [];
  V.innerHTML = `<h1>Who reported</h1><div class="row">${pickM()}</div>
  ${cur ? `<p>${wait.length ? `<b>Not yet today:</b> ${wait.map(p => esc(p.name)).join(', ')}` : 'Everyone has reported today.'}</p>` : ''}
  <div class="key"><span><b style="background:var(--teal);padding:0 7px;border-radius:6px;color:var(--ink)">✓</b>Reported</span><span><b style="background:var(--sun);padding:0 9px;border-radius:6px;color:var(--ink)">0</b>No sales</span><span><b style="border:1px dashed;padding:0 9px;border-radius:6px">&nbsp;</b>Nothing yet, or a day off</span></div>
  <div class="g">${Object.entries(BR).map(([b, t]) => { const l = act.filter(p => p.branch === b); return l.length ? `<section class="card"><h2>${t}</h2><div class="scroll"><table class="st"><thead><tr><th></th>${Array.from({ length: N }, (_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody>${l.map(p => `<tr><td>${esc(p.name)}</td>${Array.from({ length: N }, (_, i) => { const v = D.get(p.id + '|' + (i + 1)); return `<td>${i + 1 > last ? '' : v === undefined ? '<i class="m"></i>' : v ? '<i class="n">0</i>' : '<i class="y">✓</i>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></section>` : ''; }).join('')}</div>`;
  $('#m').onchange = e => { S.m = e.target.value; loadRep(); };
}

/* Setup, manager only */
const link = p => (window.DEMO ? 'https://example.com/' : location.origin + location.pathname) + '#k=' + p.token;
function vSetup(open) {
  const bs = v => Object.entries(BR).map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join(''), cats = [...new Set(products.map(p => p.cat))];
  V.innerHTML = `<h1>Setup</h1><div class="g"><section class="card"><h2>Staff and personal links</h2><p>Send each person their own link. Anyone holding a link can fill in as that person, so make a new one if it gets into the wrong hands. The old link then stops working.</p>
  ${people.map(p => `<div class="ed ${p.active ? '' : 'off'}" data-id="${esc(p.id)}"><input aria-label="Name" data-f="name" maxlength="40" value="${esc(p.name)}"><select aria-label="Branch of ${esc(p.name)}" data-f="branch">${bs(p.branch)}</select><button data-a="copy" class="k" ${p.active ? '' : 'disabled'}>Copy link</button><button data-a="newlink">New link</button>${p.id === me.id ? '<small>You</small>' : `<button data-a="active">${p.active ? 'Remove' : 'Bring back'}</button>`}</div>`).join('')}
  <h3>Add someone</h3><div class="row"><label>Name<input id="nn" maxlength="40"></label><label>Branch<select id="nb">${bs('hq')}</select></label><button id="na">Add</button></div></section>
  <section class="card w"><h2>Products and colours</h2><p>Hidden products and removed colours leave the form. Their past sales stay in the report.</p>
  ${cats.map(c => `<h3>${esc(c)}</h3>` + products.filter(p => p.cat === c).map(p => `<details ${open === p.id ? 'open' : ''}><summary class="${p.active ? '' : 'off'}">${esc(p.name)} <small>${p.active ? (p.colours.length ? p.colours.length + ' colours' : 'no colours') : 'hidden'}</small></summary><div class="pe" data-pid="${esc(p.id)}"><label><small>Name</small><input data-f="name" maxlength="60" value="${esc(p.name)}"></label><label><small>Colours, one on each line</small><textarea data-f="colours">${esc(p.colours.join('\n'))}</textarea></label><div><button data-a="psave" class="k">Save product</button><button data-a="phide">${p.active ? 'Hide' : 'Show again'}</button></div></div></details>`).join('')).join('')}
  <h3>Add a product</h3><div class="pe" style="max-width:520px"><label><small>Category</small><select id="pc">${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select></label><label><small>Name</small><input id="pn" maxlength="60"></label><label><small>Colours, one on each line. Leave empty if it has none.</small><textarea id="pk"></textarea></label><div><button id="pa">Add product</button></div></div></section></div>`;
  const send = async (o, t, op) => { const y = scrollY; try { setMe(await api('produk_simpan', o)); vSetup(op); scrollTo(0, y); say(t, 1); } catch (e) { say(/duplicate|unique/.test(e.message) ? 'That name is already in the list.' : why(e)); } };
  const cs = t => t.split('\n').map(x => x.trim()).filter(Boolean);
  $('#na').onclick = () => { const v = $('#nn').value.trim(); v ? send({ op: 'person', name: v, branch: $('#nb').value }, v + ' added. Copy their link from the list.') : say('Type a name first.'); };
  $('#pa').onclick = () => { const v = $('#pn').value.trim(); v ? send({ op: 'product', name: v, cat: $('#pc').value, colours: cs($('#pk').value) }, v + ' added') : say('Type a product name first.'); };
  for (const el of V.querySelectorAll('.ed [data-f]')) el.onchange = () => send({ op: 'person', id: el.closest('.ed').dataset.id, [el.dataset.f]: el.value }, 'Saved');
  for (const b of V.querySelectorAll('[data-a]')) b.onclick = async () => {
    const p = people.find(x => x.id === b.closest('.ed')?.dataset.id), q = P[b.closest('.pe')?.dataset.pid], a = b.dataset.a;
    if (a === 'copy') { try { await navigator.clipboard.writeText(link(p)); say(`Link for ${p.name} copied`, 1); } catch { say(link(p)); } }
    else if (a === 'psave') { const w = b.closest('.pe'); send({ op: 'product', id: q.id, name: w.querySelector('[data-f=name]').value, colours: cs(w.querySelector('textarea').value) }, 'Saved', q.id); }
    else if (a === 'phide') send({ op: 'product', id: q.id, active: !q.active }, q.active ? 'Hidden' : 'Shown again', q.id);
    // Two taps, because the person's current link stops working.
    else if (!b.dataset.sure && !(a === 'active' && !p.active)) { b.dataset.sure = 1; const t = b.textContent; b.textContent = 'Tap again'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = t; } }, 4000); }
    else if (a === 'newlink') send({ op: 'person', id: p.id, newlink: true }, `New link made for ${p.name}. Copy and send it.`);
    else send({ op: 'person', id: p.id, active: !p.active }, p.active ? p.name + ' removed' : p.name + ' is back');
  };
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && me && tab === 'fill' && !E.size && !V.contains(document.activeElement)) loadDay(); });
start();
}
