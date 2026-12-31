// Turns one branch tab of the Google Sheet (as CSV text) into the app's boxes. No network access here.
(function (root) {
  function csv(t) {
    const rows = [[]]; let c = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const x = t[i];
      if (q) { if (x !== '"') c += x; else if (t[i + 1] === '"') { c += '"'; i++; } else q = false; }
      else if (x === '"') q = true;
      else if (x === ',') { rows.at(-1).push(c); c = ''; }
      else if (x === '\n') { rows.at(-1).push(c); c = ''; rows.push([]); }
      else if (x !== '\r') c += x;
    }
    rows.at(-1).push(c);
    return rows;
  }
  const flat = s => String(s || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const WHO = { HQSK: 'Q', DANIA: 'D', AEISYAH: 'A', ZETTY: 'Z' };

  // Heading text -> box id without the branch prefix.
  function box(h, b, cfg) {
    const who = Object.keys(WHO).find(k => h.includes(k)), hq = b === 'hq';
    if (/^STATUS WHATSAPP/.test(h)) return hq ? who && 'w' + WHO[who].toLowerCase() : 'wa';
    if (/^STORIES/.test(h)) return 'st';
    if (/^POSTING IG/.test(h)) return 'po';
    if (/^POSTING TIKTOK/.test(h)) return 'tk';
    if (/^TT\b/.test(h)) return 'tt';
    if (/^SP\b/.test(h)) return 'sp';
    if (/^DATABASE/.test(h)) return 'db';
    if (/^BLASTING WHATSAPP/.test(h)) return 'bl';
    if (/^BROADCASTING WHATSAPP/.test(h)) return hq && who ? 'b' + WHO[who].toLowerCase() : null;
    if (/^SALES BROADCAST/.test(h)) return hq ? who && 's' + WHO[who] : 'sb';
    if (/^PENDING QUO/.test(h)) return hq ? who && 'q' + WHO[who] : 'q';
    if (/^QUO\/INV GENERATED/.test(h)) return hq ? who && 'g' + WHO[who] : 'g';
    if (/^QTY OF/.test(h)) return 'qty';
    if (/REVIEW/.test(h)) return 'rv';
    if (/^SALES? WALK/.test(h)) return 'W';
    if (/^WEBSITE/.test(h)) return 'web';
    if (/^SHOPEE/.test(h)) return 'shopee';
    if (/^LAZADA/.test(h)) return 'lazada';
    if (/^TIKTOK SHOP/.test(h)) return 'ttshop';
    if (/^BOOTH/.test(h)) return 'booth';
    const m = /^(PERSONAL|BULK) ?\((.*)\)/.exec(h);
    if (m) {
      const chan = m[1].toLowerCase(), names = m[2].split(/&|,/).map(x => x.trim()).filter(Boolean).sort().join();
      const f = cfg.fields.find(f => f.branch === b && f.chan === chan && (f.owners || []).map(id => flat((cfg.staff.find(s => s.id === id) || {}).name)).sort().join() === names);
      return f && f.id.slice(b.length + 1);
    }
    return null;
  }

  // undefined = empty, null = can't be read as a number
  function number(s) {
    s = String(s || '').trim();
    if (!s || s === '-') return undefined;
    const m = /^(-?)\s*(?:RM)?\s*(-?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(?:\(.*\))?$/i.exec(s);
    return m ? (m[1] || m[2] ? -1 : 1) * Number(m[3].replace(/,/g, '')) : null;
  }

  const TIME = /\d{1,2}(?:[.:]\d{1,3})?\s*(?:AM|PM)?/gi;
  // "5.04PM - 6.05PM" -> ["17:04", "18:05"]; without AM or PM, 9 to 11 is morning and the rest is afternoon.
  function span(t) {
    const m = /(\d{1,2})(?:[.:](\d{1,3}))? ?(AM|PM)? ?- ?(\d{1,2})(?:[.:](\d{1,3}))? ?(AM|PM)?/.exec(t); if (!m) return null;
    const at = (h, n, ap) => { h = +h; if (h < 1 || h > 12 || (n && (n.length !== 2 || +n > 59))) return null; return ((h % 12) + (ap ? (ap === 'PM' ? 12 : 0) : h >= 9 && h < 12 ? 0 : 12)) * 60 + (+n || 0); };
    const b = at(m[4], m[5], m[6]), a = at(m[1], m[2], m[3]);
    if (a === null || b === null || b <= a || b - a > 300) return null;
    return [a, b].map(x => String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'));
  }
  const AWAY = [[/^(OFF ?DAY|OFF)\b/, 'off'], [/^HALF ?DAY\b/, 'half'], [/^AL\b/, 'al'], [/^MC\b/, 'mc'], [/^EL\b/, 'el']];
  // Live cell text -> {live: {note, none?} or undefined, att: {staffId: status}}
  function live(text, staff) {
    const yes = [], why = [], rows = {}, att = {}, esc = n => n.replace(/[^A-Z0-9 ]/g, '.');
    const names = staff.map(s => ({ id: s.id, n: flat(s.name) })), any = new RegExp('\\b(' + names.map(x => esc(x.n)).join('|') + ')\\b', 'g');
    for (const raw of String(text || '').split('\n')) {
      const line = flat(raw); if (!line) continue;
      const slot = /^(\d{1,2}(?:[.:]\d{2})? ?(?:AM|PM)? ?- ?\d{1,2}(?:[.:]\d{2})? ?(?:AM|PM)?) ?:? ?(.*)$/.exec(line);
      const said = slot ? slot[2] : line, when = slot && slot[1].replace(/ /g, '');
      if (!said.replace(/[-:. ]/g, '')) continue;
      const who = [...said.matchAll(any)].map(m => ({ id: names.find(x => x.n === m[1]).id, after: said.slice(m.index + m[1].length).replace(/^[ :,-]+/, '') }));
      let away = false;
      for (const w of who) for (const [re, st] of AWAY) if (re.test(w.after)) { att[w.id] = st; away = true; break; }
      if (!who.length) {
        const all = /^(OFF ?DAY)$/.test(said) ? 'off' : /^TEAM BU?I?LDING$/.test(said) ? 'event' : '';
        if (all) for (const s of staff) if (!s.mgr) att[s.id] = all;
      }
      const rest = said.replace(/\(.*?\)?$/, '').replace(any, '').replace(TIME, '').replace(/\b(AM|PM)\b/g, '').replace(/[^A-Z]/g, '');
      const timed = when || /\d/.test(said), no = /\b(TAK|TIDAK|NO|TIADA|X) LIVE\b/.test(said);
      if (who.length && !timed && !rest && !away) continue; // only a name with nothing after it
      const word = s => names.reduce((t, x) => t.replace(new RegExp('\\b' + esc(x.n) + '\\b', 'g'), (staff.find(y => y.id === x.id) || {}).name), s);
      if (who.length && timed && !no && !away && (!rest || /\bLIVE\b/.test(said))) {
        const sp = span(/\d/.test(said) ? said : when);
        if (sp && !rest && !/\(/.test(said) && who.every(w => !rows[w.id])) for (const w of who) rows[w.id] = sp;
        else yes.push(word(said.replace(/ ?: ?/, ' ')) + (when && !/\d/.test(said) ? ' ' + when : ''));
      }
      else why.push(word(said));
    }
    const on = yes.length || Object.keys(rows).length, note = (on ? yes : why).join(', ').slice(0, 300);
    return { live: on || note ? { rows, note, none: !on } : undefined, att };
  }

  // month "2027-01". Returns {days: {"2027-01-01": {v, att}}, bad: ["1 Jan, heading: text"]}
  function convert(text, b, month, cfg) {
    const rows = csv(text), at = rows.findIndex(r => flat(r[0]) === 'DATE' && r.some(c => /WALK/.test(flat(c))));
    if (at < 0) throw new Error('No DATE heading');
    const ids = new Set(cfg.fields.filter(f => f.branch === b).map(f => f.id)), staff = cfg.staff.filter(s => s.branch === b && s.active !== false), seen = new Set();
    const cols = rows[at].map(h => { const k = box(flat(h), b, cfg), id = k && b + '_' + k; return id && ids.has(id) && !seen.has(id) && seen.add(id) ? id : null; });
    if (!cols.includes(b + '_W')) throw new Error('No walk-in sales heading');
    const [Y, M] = month.split('-').map(Number), last = new Date(Date.UTC(Y, M, 0)).getUTCDate(), days = {}, bad = [];
    const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    let total;
    for (const r of rows.slice(at + 1)) {
      const a = flat(r[0]);
      if (a === 'TOTAL') { total = r; break; }
      const m = /^(\d{1,2})[\/ -](\d{1,2}|[A-Z]{3})[A-Z]*(?:[\/ -](\d{2,4}))?$/.exec(a);
      if (!m) continue;
      const d = +m[1], mm = /\d/.test(m[2]) ? +m[2] : MON.indexOf(m[2]) + 1;
      if (mm !== M || d < 1 || d > last || (m[3] && +m[3] % 100 !== Y % 100)) { bad.push(a + ' is not a date in this month'); continue; }
      const v = {}, att = {};
      cols.forEach((id, i) => {
        if (!id) return;
        const k = id.slice(b.length + 1);
        if (k === 'tt' || k === 'sp') { const x = live(r[i], staff); if (x.live) v[id] = x.live; Object.assign(att, x.att); return; }
        const n = number(r[i]);
        if (n === null) bad.push(`${d}/${M} ${flat(rows[at][i])}: ${String(r[i]).trim().slice(0, 40)}`);
        else if (n !== undefined && !(n === 0 && /^(sQ|sZ|sb)$/.test(k))) v[id] = n; // broadcast sales are pre-filled with RM0.00
      });
      days[month + '-' + String(d).padStart(2, '0')] = { v, att };
    }
    // Marketplace sales are sometimes typed in the TOTAL row at month end instead of a day row.
    const end = month + '-' + last;
    if (total && days[end]) cols.forEach((id, i) => {
      if (!id || !/_(shopee|lazada|ttshop)$/.test(id) || Object.values(days).some(d => d.v[id])) return;
      const n = number(total[i]); if (n) days[end].v[id] = n;
    });
    return { days, bad };
  }
  root.Convert = { csv, number, live, convert };
  if (typeof module !== 'undefined') module.exports = root.Convert;
})(typeof self !== 'undefined' ? self : globalThis);
