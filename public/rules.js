// Zasady grafiku: wspólne dla serwera i przeglądarki.
export const DAY = 864e5;
export const toD = s => new Date(s + 'T00:00:00Z');
export const iso = d => d.toISOString().slice(0, 10);
export const add = (s, n) => iso(new Date(+toD(s) + n * DAY));
export const dow = s => toD(s).getUTCDay() || 7;
export const monday = s => add(s, 1 - dow(s));
export const diff = (a, b) => Math.round((toD(b) - toD(a)) / DAY);
export const range = (a, b) => { const r = []; for (let d = a; d <= b; d = add(d, 1)) r.push(d); return r; };
export const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return iso(new Date(Date.UTC(y, m, 0))); };
export const hm = m => Math.floor(m / 60) + (m % 60 ? ':' + String(m % 60).padStart(2, '0') : '');
export const span = s => `${hm(s.start)}–${hm(s.end)}`;
export const shortDate = s => `${+s.slice(8)}.${s.slice(5, 7)}`;
export const SLOT = { R: 'rano', P: 'popołudnie' };
export const DN = ['', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.', 'niedz.'];

const cache = {};
export function holidays(year) {
  if (cache[year]) return cache[year];
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = b >> 2, e = b % 4, f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  const easter = iso(new Date(Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1)));
  const o = {
    [`${year}-01-01`]: 'Nowy Rok', [`${year}-01-06`]: 'Trzech Króli', [easter]: 'Wielkanoc', [add(easter, 1)]: 'Poniedziałek Wielkanocny',
    [`${year}-05-01`]: 'Święto Pracy', [`${year}-05-03`]: 'Święto Konstytucji', [add(easter, 49)]: 'Zielone Świątki', [add(easter, 60)]: 'Boże Ciało',
    [`${year}-08-15`]: 'Wniebowzięcie NMP', [`${year}-11-01`]: 'Wszystkich Świętych', [`${year}-11-11`]: 'Święto Niepodległości',
    [`${year}-12-25`]: 'Boże Narodzenie', [`${year}-12-26`]: 'Drugi dzień świąt'
  };
  if (year >= 2025) o[`${year}-12-24`] = 'Wigilia';
  return cache[year] = o;
}
/** days: wyjątki ustawione przez administratora [{date,label,closed}] */
export function dayInfo(date, days = []) {
  const own = days.find(x => x.date === date), hol = holidays(+date.slice(0, 4))[date];
  if (own) return { closed: !!own.closed, label: own.label || hol || '', holiday: !!own.closed, own: true };
  return { closed: !!hol || (dow(date) === 7 && !days.some(x => x.date === 'sun')), label: hol || '', holiday: !!hol, own: false };
}
export const overlap = (a, b) => a.date === b.date && a.start < b.end && b.start < a.end;
export const isoWeek = d => { const t = add(monday(d), 3); return 1 + Math.floor(diff(t.slice(0, 4) + '-01-01', t) / 7); };
/** Czy osoba jest w ogóle wpisywana do grafiku. */
export const planned = u => u.max_hours > 0 || u.rotation === 'fixed';
/** Stałe godziny danej osoby w danym dniu; week: 0 = co tydzień, 1 = tygodnie nieparzyste, 2 = parzyste. */
export const fixedOn = (u, date) => u.rotation !== 'fixed' ? [] : (u.pattern || []).filter(p => p.dow === dow(date) && (!p.week || isoWeek(date) % 2 === p.week % 2));
export const spansBoth = s => s.slot === 'R' && (s.full || s.end >= 17 * 60);
export const covered = (shifts, date, room, slot) =>
  shifts.some(s => s.date === date && s.room === room && (s.slot === slot || (slot === 'P' && spansBoth(s))));
export function gaps({ from, to, shifts, days, template }) {
  const out = [];
  for (const date of range(from, to)) {
    if (dayInfo(date, days).closed) continue;
    for (const t of template) if (t.dow === dow(date) && !covered(shifts, date, t.room, t.slot))
      out.push({ date, room: t.room, slot: t.slot, start: t.start, end: t.end });
  }
  return out;
}
const len = s => s.end - s.start;
const at = (date, min) => +toD(date) / 6e4 + min;
const restOk = (a, b) => { // co najmniej 11 h przerwy między zmianami w różnych dniach
  const [x, y] = a.date < b.date ? [a, b] : [b, a];
  return at(y.date, y.start) - at(x.date, x.end) >= 660;
};
/** Norma tygodnia maleje o święta wypadające od poniedziałku do soboty. */
export function weekCap(user, mon, days) {
  const n = range(mon, add(mon, 5)).filter(d => dayInfo(d, days).holiday).length;
  return { min: Math.max(0, user.max_hours * 60 * (1 - n / 5)), days: Math.max(0, 5 - n) };
}
/** Norma czasu pracy w miesiącu (minuty): dni od poniedziałku do piątku po 8 h, minus święta poza niedzielą i dni urlopu, w proporcji do etatu. */
export function monthNorm(user, ym, leaves = []) {
  const hol = d => holidays(+d.slice(0, 4))[d], ds = range(ym + '-01', monthEnd(ym)), work = ds.filter(d => dow(d) < 6 && !hol(d));
  const n = ds.filter(d => dow(d) < 6).length - ds.filter(d => hol(d) && dow(d) < 7).length, off = work.filter(d => leaves.some(l => l.user_id === user.id && l.kind === 'Urlop' && l.from <= d && d <= l.to)).length;
  return { min: Math.round(Math.max(0, n - off) * 480 * user.max_hours / 40), off };
}
/** Kto może wziąć zmianę: najpierw osoby bez przeszkód, z najmniejszą liczbą godzin w tygodniu. */
export function candidates({ shift, users, shifts, leaves, days }) {
  const rest = shifts.filter(s => s.id !== shift.id), title = (users.find(u => u.id === shift.user_id) || {}).title || '', d = shift.date;
  return users.filter(u => u.active && planned(u) && u.id !== shift.user_id).map(u => {
    const mine = rest.filter(s => s.user_id === u.id), wk = mine.filter(s => monday(s.date) === monday(d)), used = wk.reduce((a, s) => a + len(s), 0), cap = weekCap(u, monday(d), days).min, no = [], warn = [];
    if (leaves.some(l => l.user_id === u.id && l.from <= d && d <= l.to)) no.push('ma wolne');
    if (mine.some(s => overlap(s, shift))) no.push('pracuje w tym czasie'); else if (mine.some(s => s.date === d)) warn.push('ma już zmianę tego dnia');
    if (u.max_hours && mine.some(s => Math.abs(diff(s.date, d)) === 1 && !restOk(s, shift))) warn.push('mniej niż 11 godzin odpoczynku');
    if (u.max_hours && used + len(shift) > cap) warn.push(`przekroczy normę tygodnia (${hm(used + len(shift))} h)`);
    if (u.rotation === 'R' && shift.slot === 'P') warn.push('pracuje tylko rano'); if (u.rotation === 'P' && shift.slot === 'R') warn.push('pracuje tylko po południu');
    if (title && u.title !== title) warn.push(u.title ? `inna funkcja: ${u.title}` : 'inna funkcja');
    return { id: u.id, name: u.name, used, no, warn };
  }).sort((a, b) => a.no.length - b.no.length || a.warn.length - b.warn.length || a.used - b.used);
}
/** Ostrzeżenia: {idZmiany: [teksty]} */
export function warnings({ users, shifts, leaves, days, exclusive }) {
  const out = {}, put = (s, t) => { (out[s.id] = out[s.id] || []).includes(t) || out[s.id].push(t); };
  if (exclusive) { // grafik lekarzy: jeden gabinet = jedna osoba naraz
    const by = {}, nm = id => (users.find(u => u.id === id) || {}).name; for (const s of shifts) (by[s.date + '|' + s.room] = by[s.date + '|' + s.room] || []).push(s);
    for (const l of Object.values(by)) for (const a of l) for (const b of l) if (a !== b && a.user_id !== b.user_id && overlap(a, b)) put(a, `Gabinet zajęty w tym czasie: ${nm(b.user_id)}`);
  }
  for (const u of users) {
    const mine = shifts.filter(s => s.user_id === u.id).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    const week = {};
    mine.forEach((s, i) => {
      const p = mine[i - 1];
      if (p && p.date === s.date && p.end > s.start) { put(s, 'Dwie zmiany w tym samym czasie'); put(p, 'Dwie zmiany w tym samym czasie'); }
      if (u.max_hours && p && p.date !== s.date && !restOk(p, s)) put(s, 'Mniej niż 11 godzin odpoczynku po poprzedniej zmianie');
      if (u.max_hours && len(s) > 720) put(s, 'Zmiana dłuższa niż 12 godzin');
      if (leaves.some(l => l.user_id === u.id && l.from <= s.date && s.date <= l.to)) put(s, 'Ta osoba ma wtedy wolne');
      const di = dayInfo(s.date, days); if (di.closed) put(s, 'Dzień wolny' + (di.label ? `: ${di.label}` : ''));
      (week[monday(s.date)] = week[monday(s.date)] || []).push(s);
    });
    if (u.max_hours) for (const [mon, l] of Object.entries(week)) {
      const sum = l.reduce((a, s) => a + len(s), 0), cap = weekCap(u, mon, days).min;
      if (sum > cap) put(l[l.length - 1], `W tym tygodniu ${hm(sum)} h przy normie ${hm(Math.round(cap))} h`);
    }
  }
  return out;
}
// Najtańsze przypisanie wierszy do kolumn (algorytm węgierski), wiersze <= kolumny
function assign(c) {
  const n = c.length, m = c[0].length, u = Array(n + 1).fill(0), v = Array(m + 1).fill(0), p = Array(m + 1).fill(0), way = Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0; const minv = Array(m + 1).fill(Infinity), used = Array(m + 1).fill(false);
    do {
      used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) if (!used[j]) {
        const cur = c[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      j0 = j1;
    } while (p[j0]);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const res = Array(n); for (let j = 1; j <= m; j++) if (p[j]) res[p[j] - 1] = j - 1; return res;
}
/** Podpowiada obsadę pustych miejsc. mode: 'own' | 'daily' | 'weekly'. Nie rusza istniejących zmian. */
export function suggest({ from, to, users, shifts, leaves, days, template, mode = 'own' }) {
  const all = shifts.slice(), added = [], missing = [], sat = {};
  for (const date of range(from, to)) { // najpierw osoby ze stałymi godzinami
    if (dayInfo(date, days).closed) continue;
    for (const u of users) if (u.active && !leaves.some(l => l.user_id === u.id && l.from <= date && date <= l.to)) for (const p of fixedOn(u, date)) {
      const s = { date, room: p.room, slot: p.start < 720 ? 'R' : 'P', start: p.start, end: p.end, user_id: u.id, full: 0, note: '', fixed: 1, why: 'Stałe godziny' };
      if (!all.some(x => x.user_id === u.id && overlap(x, s))) { all.push(s); added.push(s); }
    }
  }
  users = users.filter(u => u.active && u.max_hours > 0 && u.rotation !== 'fixed');
  for (const s of all) if (dow(s.date) >= 6) sat[s.user_id] = (sat[s.user_id] || 0) + 1;
  const rot = u => ['R', 'P', 'any'].includes(u.rotation) || mode === 'own' ? u.rotation : mode;
  const last = (u, date) => all.filter(s => s.user_id === u.id && s.date < date).sort((a, b) => a.date.localeCompare(b.date)).pop();
  const weekPref = (u, mon) => {
    let prev = all.filter(s => s.user_id === u.id && s.date >= add(mon, -7) && s.date < mon && dow(s.date) < 6);
    if (!prev.length) return (diff('2024-01-01', mon) / 7 + u.id) % 2 ? 'R' : 'P';
    const r = prev.filter(s => s.slot === 'R').length;
    return r * 2 > prev.length ? 'P' : r * 2 < prev.length ? 'R' : last(u, mon).slot === 'R' ? 'P' : 'R';
  };
  for (let mon = monday(from); mon <= to; mon = add(mon, 7)) {
    const prefs = Object.fromEntries(users.filter(u => rot(u) === 'weekly').map(u => [u.id, weekPref(u, mon)]));
    for (const k of [5, 6, 0, 1, 2, 3, 4]) { // najpierw sobota, żeby starczyło na nią ludzi
      const date = add(mon, k); if (date < from || date > to) continue;
      const slots = gaps({ from: date, to: date, shifts: all, days, template }); if (!slots.length) continue;
      const why = {};
      const cost = slots.map((sl, si) => [...users.map(u => {
        const r = rot(u);
        if ((r === 'R' || r === 'P') && r !== sl.slot) return 1e6;
        if (leaves.some(l => l.user_id === u.id && l.from <= date && date <= l.to)) return 1e6;
        const mine = all.filter(s => s.user_id === u.id);
        if (mine.some(s => s.date === date || (Math.abs(diff(s.date, date)) === 1 && !restOk(s, sl)))) return 1e6;
        const wk = mine.filter(s => monday(s.date) === mon), used = wk.reduce((a, s) => a + len(s), 0), cap = weekCap(u, mon, days);
        if (used + len(sl) > cap.min || new Set(wk.map(s => s.date)).size >= cap.days) return 1e6;
        const prev = last(u, date), pref = k >= 5 ? null : r === 'weekly' ? prefs[u.id] : r === 'daily' && prev ? (prev.slot === 'R' ? 'P' : 'R') : null;
        const total = mine.filter(s => s.date.slice(0, 7) === date.slice(0, 7)).reduce((a, s) => a + len(s), 0) / (u.max_hours * 60);
        why[si + '_' + u.id] = k >= 5 ? `Soboty i niedziele dotąd: ${sat[u.id] || 0}` : r === 'R' || r === 'P' ? `Pracuje tylko ${r === 'R' ? 'rano' : 'po południu'}`
          : pref === sl.slot ? (r === 'weekly' ? `Ten tydzień: ${SLOT[pref]}` : `Poprzednio ${SLOT[prev.slot]}, teraz ${SLOT[pref]}`)
          : pref ? 'Poza rotacją: zabrakło innej osoby' : 'Ma wolne godziny w tym tygodniu';
        return (pref && pref !== sl.slot ? 60 : 0) + 40 * used / cap.min + 12 * total + (k >= 5 ? 25 * (sat[u.id] || 0) + (u.room ? 10 : 0) : 0)
          + (u.room ? (u.room === sl.room ? -50 : 15) : 0);
      }), ...slots.map(() => 1000)]);
      assign(cost).forEach((j, si) => {
        const sl = slots[si], u = users[j];
        if (!u || cost[si][j] >= 1e6) return missing.push(sl);
        const s = { ...sl, user_id: u.id, full: 0, note: '', why: why[si + '_' + u.id] };
        all.push(s); added.push(s); if (k >= 5) sat[u.id] = (sat[u.id] || 0) + 1;
      });
    }
  }
  const by = (a, b) => a.date.localeCompare(b.date) || a.room.localeCompare(b.room) || b.slot.localeCompare(a.slot);
  return { added: added.sort(by), missing: missing.sort(by) };
}
