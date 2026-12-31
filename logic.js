// Calculation rules shared by the app and the reminder script. No network access here.
(function (root) {
  const AWAY = { off: 'Off day', al: 'Annual leave', mc: 'MC', el: 'Emergency leave', ul: 'Unpaid leave', ph: 'Public holiday', event: 'Event' };
  // Still counted as working: a half day, and annual leave that is not approved yet.
  const PART = { half: 'Half day', alp: 'AL applied' };
  const HARI = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const D = s => new Date(s + 'T12:00:00Z');
  const iso = d => d.toISOString().slice(0, 10);
  const add = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const monday = s => add(s, -((D(s).getUTCDay() + 6) % 7));
  const month = s => s.slice(0, 7);
  const monthEnd = m => { const [y, n] = m.split('-').map(Number); return iso(new Date(Date.UTC(y, n, 0, 12))); };
  const range = (a, b) => { const r = []; for (let d = a; d <= b; d = add(d, 1)) r.push(d); return r; };
  const hari = s => HARI[D(s).getUTCDay()];
  const short = s => +s.slice(8) + ' ' + BULAN[+s.slice(5, 7) - 1];
  const bulan = m => BULAN[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
  const key = (d, b) => d + '_' + b;

  const blank = v => v === undefined || v === null || v === '' ||
    (typeof v === 'object' && !v.none && !v.note && !Object.values(v.rows || {}).some(r => r && r[0] && r[1]));
  const lived = v => !blank(v) && !v.none;
  const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);

  const fieldsOf = (cfg, b) => cfg.fields.filter(f => f.branch === b && f.active !== false);
  const team = (cfg, b) => cfg.staff.filter(s => s.branch === b && s.active !== false);
  const isAway = (e, id) => !!AWAY[(e && e.att && e.att[id]) || ''];
  // A box with no named owner belongs to all staff at that branch, except the manager.
  const ownersOf = (cfg, f) => {
    const t = team(cfg, f.branch);
    const o = (f.owners || []).filter(id => t.some(s => s.id === id));
    return o.length ? o : t.filter(s => !s.mgr).map(s => s.id);
  };
  const present = (cfg, f, e) => ownersOf(cfg, f).filter(id => !isAway(e, id));
  const val = (e, f) => (e && e.v ? e.v[f.id] : undefined);

  // Required boxes between two dates, for past days only.
  function boxes(cfg, get, a, b, now) {
    const out = [];
    for (const d of range(a < cfg.start ? cfg.start : a, b)) {
      if (d >= now) break;
      const last = d === monthEnd(month(d));
      for (const br of cfg.branches) {
        const e = get(d, br.id);
        for (const f of fieldsOf(cfg, br.id)) {
          const who = present(cfg, f, e);
          if (f.freq === 'daily' ? !who.length : !(f.freq === 'monthly' && last)) continue;
          out.push({ d, b: br.id, f, who: who.length ? who : ownersOf(cfg, f), ok: !blank(val(e, f)) });
        }
      }
    }
    return out;
  }

  function sales(cfg, get, a, b) {
    const r = { total: 0, branch: {}, chan: {}, day: {}, field: {} };
    for (const d of range(a, b)) for (const br of cfg.branches) {
      const e = get(d, br.id);
      for (const f of cfg.fields) {
        if (f.branch !== br.id || !f.chan) continue;
        const n = num(val(e, f)); if (!n) continue;
        r.total += n;
        r.branch[br.id] = (r.branch[br.id] || 0) + n;
        r.chan[f.chan] = (r.chan[f.chan] || 0) + n;
        r.day[d] = (r.day[d] || 0) + n;
        r.field[f.id] = (r.field[f.id] || 0) + n;
      }
    }
    return r;
  }

  // A month with no targets of its own uses the nearest earlier month's.
  function targets(cfg, m) {
    const k = Object.keys(cfg.targets).sort().filter(x => x <= m).pop();
    return (k && cfg.targets[k]) || {};
  }
  function targetSum(cfg, m) {
    const t = targets(cfg, m), r = { total: 0, branch: {}, chan: {} };
    for (const f of cfg.fields) if (f.chan && f.active !== false) {
      const n = num(t[f.id]); r.total += n;
      r.branch[f.branch] = (r.branch[f.branch] || 0) + n; r.chan[f.chan] = (r.chan[f.chan] || 0) + n;
    }
    return r;
  }

  // Done against target for one task box. A day when every owner is away counts only if the box was filled anyway.
  function work(cfg, get, f, a, b, now) {
    let done = 0, goal = 0, days = 0;
    for (const d of range(a < cfg.start ? cfg.start : a, b)) {
      if (d >= now) break;
      const e = get(d, f.branch), v = val(e, f);
      done += f.type === 'live' ? (lived(v) ? 1 : 0) : num(v);
      days++;
      if (f.freq === 'daily' && (present(cfg, f, e).length || !blank(v))) goal += f.target || 0;
    }
    if (f.freq === 'weekly') goal = Math.round((f.target || 0) * days / 7);
    return { done, goal };
  }

  // Staff sales targets. T holds "staffId|YYYY-MM": [[date saved, amount], ...]; a month without its own uses the one before.
  // A correction on the same day, or before the month starts, replaces the last figure instead of counting as a change.
  function revise(list, v, on, m) {
    const l = (list || []).slice();
    if (l.length && (l[l.length - 1][0] === on || on.slice(0, 7) < m)) l.pop();
    if ((l.length ? l[l.length - 1][1] : null) !== v) l.push([on, v]);
    return l;
  }
  function steps(T, id) {
    const out = []; let cur = null;
    for (const k of Object.keys(T).filter(k => k.startsWith(id + '|')).sort()) {
      const m = k.slice(id.length + 1), before = cur;
      (T[k] || []).forEach(([on, v], i) => { const to = v === null ? before : v; if (to !== cur) { out.push({ id, m, on, from: cur, to, mid: i > 0 }); cur = to; } });
    }
    return out;
  }
  const staffTarget = (T, id, m) => { const s = steps(T, id).filter(x => x.m <= m).pop(); return s ? s.to : null; };
  // Real changes only: setting a target for the first time is not one.
  const changes = (T, id, a, b) => steps(T, id).filter(x => x.from !== null && x.to !== null && x.m >= a && x.m <= b);
  // People with personal or bulk sales boxes. Staff who share a box are kept together, because their sales can't be told apart.
  function sellers(cfg, r) {
    let g = [];
    for (const f of cfg.fields) {
      if (!['personal', 'bulk'].includes(f.chan) || !(f.owners || []).length || (f.active === false && !r.field[f.id])) continue;
      const hit = g.filter(x => x.ids.some(i => f.owners.includes(i))), n = { b: f.branch, ids: [...new Set([...hit.flatMap(x => x.ids), ...f.owners])], fields: [...hit.flatMap(x => x.fields), f.id] };
      g = g.filter(x => !hit.includes(x)).concat(n);
    }
    return g;
  }
  const groupSales = (g, r) => g.fields.reduce((n, id) => n + (r.field[id] || 0), 0);
  // Null until everyone in the group has a target.
  const groupTarget = (T, g, m) => { const l = g.ids.map(id => staffTarget(T, id, m)); return l.includes(null) ? null : l.reduce((a, b) => a + b, 0); };

  function reminders(cfg, emails, get, now, url) {
    const mon = D(now).getUTCDay() === 1;
    const miss = boxes(cfg, get, add(now, mon ? -7 : -1), add(now, -1), now).filter(x => !x.ok);
    const out = [];
    for (const s of cfg.staff) {
      if (s.active === false || s.mgr) continue;
      const mine = miss.filter(x => x.who.includes(s.id));
      if (!mine.length) continue;
      const byDay = {};
      for (const x of mine) (byDay[x.d] = byDay[x.d] || []).push(x.f.label + (ownersOf(cfg, x.f).length > 1 ? ' (shared by team)' : ''));
      const span = mon ? 'last 7 days' : 'yesterday';
      out.push({
        id: s.id, name: s.name, to: emails[s.id] || '', count: mine.length,
        subject: `Daily report: ${mine.length} ${mine.length === 1 ? 'box' : 'boxes'} not filled in (${span})`,
        body: `Hi ${s.name},\n\nYou have ${mine.length} ${mine.length === 1 ? 'box' : 'boxes'} not filled in on the daily report (${span}):\n\n` +
          Object.entries(byDay).map(([d, l]) => `${hari(d)} ${short(d)}\n` + l.map(x => '- ' + x).join('\n')).join('\n\n') +
          `\n\nFill them in here: ${url}\n\nIf there were no sales or customers, enter 0. If you were away, mark your leave on that day.\n\nThank you.`
      });
    }
    return out;
  }

  root.Logic = { AWAY, PART, D, add, today, monday, month, monthEnd, range, hari, short, bulan, key, blank, lived, num, fieldsOf, team, isAway, ownersOf, present, val, boxes, sales, targets, targetSum, work, reminders, revise, steps, staffTarget, changes, sellers, groupSales, groupTarget };
  if (typeof module !== 'undefined') module.exports = root.Logic;
})(typeof self !== 'undefined' ? self : globalThis);
