// Logika jednego zespołu (firmy). Wszystko synchroniczne, w jednej transakcji: błąd niczego nie zapisuje.
import { db, one, all, run } from './db.js';
import * as R from './public/rules.js';
import * as SEED from './seed.js';

const ROT = ['daily', 'weekly', 'R', 'P', 'any', 'fixed'], KIND = ['Urlop', 'Dzień wolny', 'Niedostępność'];
const MON = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
/** Administrator strony: nie jest osobą z zespołu, ale ma prawa kierownika. */
const ROOT = { id: 0, name: 'Administrator', role: 'admin', active: 1 };
let team = 0, mem = {}, alerts = [], trace = new Map();
const UNDO = { shift: 'zapis zmiany', shiftDelete: 'usunięcie zmiany', bulk: 'wstawienie podpowiedzi', copyWeek: 'kopiowanie tygodnia' };

/** Wykonuje polecenie w imieniu osoby z zespołu. Zwraca wynik, świeży stan i alerty do wysłania. */
export function handle(teamId, userId, name, b, view) {
  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null; must_(route, 'Nieznane polecenie');
  return work(teamId, () => {
    const me = userId === 0 ? ROOT : T_('users').find(u => u.id === userId && u.active); must_(me, 'Nie należysz już do tego zespołu');
    must_(route[0] < 2 || me.role === 'admin', 'To może zrobić tylko kierownik');
    const res = route[2](b || {}, me);
    remember_(name, me);
    return { res: res === undefined ? null : res, state: view ? state_(view, name === 'state' && view.as && me.role === 'admin' ? { ...user_(view.as), role: 'user', preview: true } : me) : null, wrote: !!route[1], alerts };
  });
}
export function work(teamId, f) {
  team = teamId; mem = {}; alerts = []; trace = new Map(); db.exec('BEGIN IMMEDIATE');
  try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { mem = {}; }
}
export const activeUser = (teamId, id) => id === 0 ? ROOT : work(teamId, () => T_('users').find(u => u.id === id && u.active));
/** Nowy zespół; seeded = z danymi startowymi. Zwraca id kierownika. */
export function create(teamId, manager, seeded) {
  return work(teamId, () => {
    const u = put_('users', { name: manager, role: 'admin', color: '#5b2a5e', rotation: 'any', max_hours: 0, room: '', active: 1 });
    if (seeded) seed_(); else if (doc_()) for (const n of ['1', '2', '3']) put_('rooms', { name: n, color: '#1f6f8b' }); else {
      put_('rooms', { name: 'Stanowisko 1', color: '#5b2a5e' });
      for (const d of [1, 2, 3, 4, 5]) { put_('template', { room: 'Stanowisko 1', slot: 'R', dow: d, start: 480, end: 960 }); put_('template', { room: 'Stanowisko 1', slot: 'P', dow: d, start: 720, end: 1200 }); }
    }
    return u.id;
  });
}

/** Kto pracuje danego dnia. all = także nieudostępnione miesiące (kierownik); own = z dopiskami. */
export const dayOf = (teamId, date, everything, own) => work(teamId, () => { date_(date); return everything || pub_(date) ? T_('shifts').filter(s => s.date === date).sort((a, b) => a.start - b.start || a.room.localeCompare(b.room)).map(s => { const u = T_('users').find(x => x.id === s.user_id) || {}; return { name: u.name, title: u.title || '', color: u.color, visit: u.visit || 0, room: s.room, start: s.start, end: s.end, note: own ? s.note : '' }; }) : null; });
/** Same liczby dla panelu klientów, bez wglądu w grafik. */
export const firstAdmin = teamId => work(teamId, () => admins_()[0].id);
/** Osoby dla panelu administratora (bez grafiku). */
export const people = teamId => work(teamId, () => T_('users').filter(u => u.active).map(u => ({ id: u.id, name: u.name, title: u.title || '', role: u.role })));
export const setRole = (teamId, id, role) => work(teamId, () => { const u = user_(id); must_(role === 'admin' || role === 'user', 'Zła rola'); must_(u.role !== 'admin' || role === 'admin' || admins_().length > 1, 'Musi zostać przynajmniej jeden kierownik'); put_('users', Object.assign({}, u, { role })); log_(ROOT, `${role === 'admin' ? 'Nowy kierownik' : 'Już nie kierownik'}: ${u.name}`); });
export const note = (teamId, text) => work(teamId, () => log_(ROOT, text));
export const NEW = { admin: { rotation: 'any', max_hours: 0 }, staff: { rotation: 'daily', max_hours: 40 }, doctors: { rotation: 'fixed', max_hours: 0 } };
export const headcount = teamId => work(teamId, () => T_('users').filter(u => u.active).length);

// ----- zapis: rekordy JSON rozdzielone numerem zespołu
function T_(t) { return mem[t] = mem[t] || all('SELECT json FROM rec WHERE team=? AND tab=? ORDER BY rowid', team, t).map(r => JSON.parse(r.json)); }
function put_(t, rec) {
  const l = T_(t); if (rec.id == null) rec.id = nextId_(); const i = l.findIndex(x => x.id === rec.id); if (t === 'shifts' && !trace.has(rec.id)) trace.set(rec.id, i < 0 ? null : l[i]); if (i < 0) l.push(rec); else l[i] = rec;
  run('INSERT INTO rec(team,tab,id,json) VALUES(?,?,?,?) ON CONFLICT(team,tab,id) DO UPDATE SET json=excluded.json', team, t, String(rec.id), JSON.stringify(rec)); return rec;
}
function del_(t, f) { const l = T_(t); for (let i = l.length - 1; i >= 0; i--) if (f(l[i])) { if (t === 'shifts' && !trace.has(l[i].id)) trace.set(l[i].id, l[i]); run('DELETE FROM rec WHERE team=? AND tab=? AND id=?', team, t, String(l[i].id)); l.splice(i, 1); } }
/** Zapamiętuje stan sprzed zmian w grafiku. Inne polecenia ruszające grafik (np. zatwierdzenie) kasują historię cofania. */
function remember_(name, me) {
  if (!trace.size || name === 'undo') return;
  if (!UNDO[name]) return del_('undo', () => true);
  put_('undo', { label: UNDO[name], who: me.name, items: [...trace] }); const l = T_('undo'); if (l.length > 10) { const old = l[0].id; del_('undo', x => x.id === old); }
}
function nextId_() { return one("INSERT INTO rec(team,tab,id,json) VALUES(?,'meta','seq','1') ON CONFLICT(team,tab,id) DO UPDATE SET json=CAST(json AS INTEGER)+1 RETURNING CAST(json AS INTEGER) n", team).n; }
function seed_() {
  SEED.people.forEach(p => put_('users', { name: p[0], role: 'user', color: p[2], rotation: p[3], max_hours: p[4], room: p[5], active: 1 }));
  SEED.rooms.forEach(r => put_('rooms', { name: r[0], color: r[1] }));
  SEED.template.forEach(t => t[2].forEach(d => put_('template', { room: t[0], slot: t[1], dow: d, start: SEED.mins(t[3])[0], end: SEED.mins(t[3])[1] })));
  SEED.shifts.forEach(s => put_('shifts', { date: s.date, room: s.room, slot: s.slot, user_id: T_('users').find(u => u.name === s.who).id, start: SEED.mins(s.h)[0], end: SEED.mins(s.h)[1], full: s.full, note: s.note }));
}

// ----- sprawdzanie danych
function must_(c, m) { if (!c) { const e = new Error(m); e.mine = 1; throw e; } }
function today_() { return new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' }); }
function txt_(v, max) { v = v == null ? '' : v; must_(typeof v === 'string', 'Złe dane'); v = v.trim(); must_(v.length <= max, 'Tekst jest za długi'); return v; }
function date_(v) { must_(typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && !isNaN(R.toD(v)) && R.iso(R.toD(v)) === v, 'Nieprawidłowa data'); return v; }
function hours_(b) { must_(Number.isInteger(b.start) && Number.isInteger(b.end) && b.start >= 0 && b.end <= 1440 && b.start < b.end, 'Koniec zmiany musi być później niż początek'); return { start: b.start, end: b.end }; }
function slot_(v) { must_(v === 'R' || v === 'P', 'Zła pora'); return v; }
function color_(v) { must_(/^#[0-9a-f]{6}$/i.test(v || ''), 'Zły kolor'); return v; }
function room_(v) { must_(T_('rooms').some(r => r.name === v), 'Nie ma takiego miejsca pracy'); return v; }
function user_(id) { const u = T_('users').find(x => x.id === id && x.active); must_(u, 'Nie ma już takiej osoby'); return u; }
function shift_(id) { const s = T_('shifts').find(x => x.id === id); must_(s, 'Tej zmiany już nie ma w grafiku'); return s; }
function name_(id) { const u = T_('users').find(x => x.id === id); return u ? u.name : '?'; }
function pub_(d) { return T_('months').some(m => m.id === d.slice(0, 7)); }
function say_(s) { return `${R.DN[R.dow(s.date)]} ${R.shortDate(s.date)}, ${place_(s.room)}, ${R.span(s)}`; }
function doc_() { return one('SELECT unit,kind FROM teams WHERE id=?', team).kind === 'doctors'; }
function place_(r) { const u = one('SELECT unit FROM teams WHERE id=?', team).unit; return /^\d/.test(r) ? `${u.toLowerCase()} ${r}` : r; }
function clean_(b) { const h = hours_(b); return { date: date_(b.date), room: room_(b.room), slot: slot_(b.slot), user_id: user_(b.user_id).id, start: h.start, end: h.end, full: b.full && b.slot === 'R' ? 1 : 0, note: txt_(b.note, 80) }; }
function log_(me, text) { const old = Date.now() - 180 * R.DAY; del_('log', x => x.created < old); put_('log', { who: me.name, text: text, created: Date.now() }); }

// ----- alerty: dzwonek na stronie, a serwer dosyła powiadomienie i e-mail
function notify_(uid, text, tab = 'grafik') {
  const old = Date.now() - 60 * R.DAY; del_('notifs', n => n.created < old);
  put_('notifs', { user_id: uid, text, tab, created: Date.now(), read: 0 }); alerts.push({ uid, text, tab });
}
function visit_(v) { v = v || 0; must_(Number.isInteger(v) && v >= 0 && v <= 240, 'Czas wizyty: od 0 do 240 minut'); return v; }
function admins_() { return T_('users').filter(u => u.active && u.role === 'admin'); }

// ----- propozycje: jeden opis skutków, używany do ostrzeżeń i do zatwierdzenia
function effect_(r) {
  const d = r.data, own = id => { const s = shift_(id); must_(s.user_id === r.user_id && JSON.stringify(snap_(s)) === JSON.stringify(d.was), 'Grafik zmienił się od wysłania propozycji'); return s; };
  if (r.type === 'leave') return { upd: [], del: T_('shifts').filter(s => s.user_id === r.user_id && s.date >= d.from && s.date <= d.to && s.date >= today_()), leave: { user_id: r.user_id, from: d.from, to: d.to, kind: d.kind } };
  if (r.type === 'give') { user_(d.to); return { upd: [Object.assign({}, own(d.shift), { user_id: d.to })], del: [] }; }
  if (r.type === 'hours') return { upd: [Object.assign({}, own(d.shift), { start: d.start, end: d.end })], del: [] };
  if (r.type === 'swap') {
    const a = own(d.shift), b = shift_(d.other); user_(d.to); must_(b.user_id === d.to && JSON.stringify(snap_(b)) === JSON.stringify(d.otherWas), 'Grafik zmienił się od wysłania propozycji');
    return { upd: [Object.assign({}, a, { user_id: b.user_id }), Object.assign({}, b, { user_id: a.user_id })], del: [] };
  }
  room_(d.room); must_(!R.covered(T_('shifts'), d.date, d.room, d.slot), 'To miejsce jest już obsadzone');
  return { upd: [{ date: d.date, room: d.room, slot: d.slot, start: d.start, end: d.end, user_id: r.user_id, full: 0, note: '' }], del: [] };
}
function snap_(s) { return [s.date, s.room, s.slot, s.start, s.end]; }
function preview_(r) {
  let e; try { e = effect_(r); } catch (x) { return { stale: x.message }; }
  const out = []; if (e.del.length) out.push('Po zatwierdzeniu znikną z grafiku zmiany: ' + e.del.map(say_).join('; '));
  if (e.upd.length) {
    const ds = e.upd.map(s => s.date).sort(), ids = e.upd.map(s => s.id), lo = R.add(ds[0], -8), hi = R.add(ds[ds.length - 1], 8);
    const base = T_('shifts').filter(s => s.date >= lo && s.date <= hi), ctx = { users: T_('users'), leaves: T_('leaves'), days: T_('days'), exclusive: doc_() };
    const flat = w => Object.keys(w).reduce((a, k) => a.concat(w[k]), []), was = flat(R.warnings(Object.assign({ shifts: base }, ctx))).length;
    const upd = e.upd.map(s => Object.assign({}, s, { id: s.id == null ? -1 : s.id })), w = R.warnings(Object.assign({ shifts: base.filter(s => !ids.includes(s.id)).concat(upd) }, ctx));
    upd.forEach(s => (w[s.id] || []).forEach(t => out.push(`${name_(s.user_id)}: ${t}`)));
    if (!out.length && flat(w).length > was) out.push('Zmiana zaburzy sąsiedni dzień albo normę tygodnia');
  }
  return { hints: out.filter((x, i) => out.indexOf(x) === i) };
}

function state_(v, me) {
  const from = date_(v.from), to = date_(v.to), adm = me.role === 'admin', td = today_(); must_(R.diff(from, to) >= 0 && R.diff(from, to) < 70, 'Zły zakres dat');
  const months = T_('months').map(m => m.id), see = s => adm || months.includes(s.date.slice(0, 7)), users = T_('users'), sh = T_('shifts');
  const lo = R.add(from, -8), hi = R.add(to, 8), wide = sh.filter(s => s.date >= lo && s.date <= hi), leaves = T_('leaves').filter(l => adm || l.user_id === me.id);
  const rank = r => r.status === 'pending' ? 0 : 1, rq = T_('requests').filter(r => adm || r.user_id === me.id).sort((a, b) => rank(a) - rank(b) || b.id - a.id).slice(0, 80);
  return {
    any: sh.length > 0, news: T_('news').slice(-10).reverse(), undo: adm && T_('undo').length ? T_('undo')[T_('undo').length - 1].label : '',
    short: adm ? R.gaps({ from: td, to: R.add(td, 13), shifts: sh, days: T_('days'), template: T_('template') }) : [], me: { id: me.id, name: me.name, role: me.role, preview: !!me.preview }, today: td, months: months, days: T_('days'), rooms: T_('rooms').slice().sort((a, b) => a.name.localeCompare(b.name)), template: T_('template'), leaves: leaves,
    users: users.map(u => adm ? u : { id: u.id, name: u.name, title: u.title, color: u.color, active: u.active, visit: u.visit, sched: R.planned(u) }),
    shifts: wide.filter(s => s.date >= from && s.date <= to && see(s)),
    warnings: adm ? R.warnings({ users: users, shifts: wide, leaves: leaves, days: T_('days'), exclusive: doc_() }) : {},
    mine: sh.filter(s => s.user_id === me.id && s.date >= td && see(s)).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start).slice(0, 40),
    requests: rq.map(r => Object.assign({ who: name_(r.user_id) }, r, adm && r.status === 'pending' ? preview_(r) : {})),
    notifs: T_('notifs').filter(n => n.user_id === me.id && !me.preview).slice(-40).reverse(), log: adm ? T_('log').slice(-60).reverse() : []
  };
}

// ----- polecenia: [poziom (1 każdy, 2 kierownik), czy zapisuje, funkcja]
const ROUTES = {
  state: [1, 0, () => { }],
  shiftsOf: [1, 0, b => T_('shifts').filter(s => s.user_id === b.id && s.date >= today_() && pub_(s.date)).sort((a, c) => a.date.localeCompare(c.date)).slice(0, 60)],
  shift: [2, 1, (b, me) => {
    const s = clean_(b), old = b.id != null ? shift_(b.id) : null; if (old) s.id = old.id; put_('shifts', s);
    if (old && pub_(old.date) && old.user_id !== s.user_id && old.user_id !== me.id) notify_(old.user_id, `Nie masz już zmiany: ${say_(old)}`);
    if (pub_(s.date) && s.user_id !== me.id && (!old || ['date', 'room', 'user_id', 'start', 'end'].some(k => old[k] !== s[k]))) notify_(s.user_id, old && old.user_id === s.user_id ? `Twoja zmiana jest teraz: ${say_(s)}` : `Masz nową zmianę: ${say_(s)}`);
    log_(me, `${old ? 'Zmiana w grafiku' : 'Nowa zmiana'}: ${name_(s.user_id)}, ${say_(s)}`);
  }],
  shiftDelete: [2, 1, (b, me) => {
    const s = shift_(b.id); del_('shifts', x => x.id === s.id); if (pub_(s.date) && s.user_id !== me.id) notify_(s.user_id, `Nie masz już zmiany: ${say_(s)}`);
    log_(me, `Usunięta zmiana: ${name_(s.user_id)}, ${say_(s)}`);
  }],
  suggest: [2, 0, b => {
    let from = date_(b.from); const to = date_(b.to), td = today_(); if (from < td) from = td; must_(from <= to, 'Wybierz okres od dziś w przód'); must_(R.diff(from, to) < 63, 'Wybierz najwyżej dwa miesiące');
    must_(['own', 'daily', 'weekly'].includes(b.mode), 'Zły tryb'); const lo = R.add(from, -35), hi = R.add(to, 8);
    return R.suggest({ from: from, to: to, mode: b.mode, users: T_('users'), shifts: T_('shifts').filter(s => s.date >= lo && s.date <= hi), leaves: T_('leaves'), days: T_('days'), template: T_('template') });
  }],
  bulk: [2, 1, (b, me) => {
    must_(Array.isArray(b.shifts) && b.shifts.length && b.shifts.length <= 600, 'Brak zmian do wstawienia'); const who = {}; let n = 0;
    b.shifts.forEach(x => { const s = clean_(x); if (x.fixed ? T_('shifts').some(o => o.user_id === s.user_id && R.overlap(o, s)) : R.covered(T_('shifts'), s.date, s.room, s.slot)) return; put_('shifts', s); n++; if (pub_(s.date)) who[s.user_id] = (who[s.user_id] || 0) + 1; });
    Object.keys(who).forEach(id => { if (+id !== me.id) notify_(+id, `Nowe zmiany w Twoim grafiku: ${who[id]}`); }); log_(me, `Wstawione podpowiedzi: ${n}`); return n;
  }],
  undo: [2, 1, (b, me) => {
    const l = T_('undo'), u = l[l.length - 1]; must_(u, 'Nie ma czego cofnąć'); const who = {};
    u.items.forEach(([id, was]) => { const now = T_('shifts').find(s => s.id === id); [now, was].forEach(s => { if (s && pub_(s.date)) who[s.user_id] = 1; }); if (was) { if (T_('users').some(x => x.id === was.user_id && x.active)) put_('shifts', was); } else del_('shifts', s => s.id === id); });
    del_('undo', x => x.id === u.id); Object.keys(who).forEach(id => { if (+id !== me.id) notify_(+id, 'Kierownik cofnął zmianę w grafiku. Sprawdź swoje godziny.'); }); log_(me, `Cofnięte: ${u.label}`); return u.label;
  }],
  copyWeek: [2, 1, (b, me) => {
    const from = R.monday(date_(b.from)), to = R.monday(date_(b.to)), n = R.diff(from, to); must_(n !== 0, 'Wybierz inny tydzień'); must_(R.add(to, 6) >= today_(), 'Ten tydzień już minął'); let k = 0, skip = 0; const who = {};
    T_('shifts').filter(s => s.date >= from && s.date <= R.add(from, 6)).forEach(s => {
      const c = Object.assign({}, s, { date: R.add(s.date, n) }), all = T_('shifts'); delete c.id;
      if (c.date < today_() || R.dayInfo(c.date, T_('days')).closed || !T_('users').some(u => u.id === c.user_id && u.active) || T_('leaves').some(l => l.user_id === c.user_id && l.from <= c.date && c.date <= l.to) || all.some(o => o.user_id === c.user_id && R.overlap(o, c)) || all.some(o => o.date === c.date && o.room === c.room && R.overlap(o, c) && o.start === c.start)) return skip++;
      put_('shifts', c); k++; if (pub_(c.date)) who[c.user_id] = (who[c.user_id] || 0) + 1;
    });
    Object.keys(who).forEach(id => { if (+id !== me.id) notify_(+id, `Nowe zmiany w Twoim grafiku: ${who[id]}`); }); log_(me, `Skopiowany tydzień ${R.shortDate(from)} na ${R.shortDate(to)}: ${k} zmian`); return { k, skip };
  }],
  candidates: [2, 0, b => { const s = shift_(b.id), lo = R.add(s.date, -8), hi = R.add(s.date, 8); return R.candidates({ shift: s, users: T_('users'), shifts: T_('shifts').filter(x => x.date >= lo && x.date <= hi), leaves: T_('leaves'), days: T_('days') }); }],
  news: [2, 1, (b, me) => { const t = txt_(b.text, 600); must_(t, 'Wpisz treść ogłoszenia'); put_('news', { text: t, who: me.name, created: Date.now() }); T_('users').filter(u => u.active && u.id !== me.id).forEach(u => notify_(u.id, `Ogłoszenie: ${t}`)); log_(me, 'Nowe ogłoszenie'); }],
  newsDelete: [2, 1, b => del_('news', n => n.id === b.id)],
  month: [2, 1, (b, me) => {
    must_(/^20\d\d-(0[1-9]|1[0-2])$/.test(b.ym || ''), 'Zły miesiąc'); const label = `${MON[+b.ym.slice(5) - 1]} ${b.ym.slice(0, 4)}`;
    if (b.on) { if (!pub_(b.ym)) { put_('months', { id: b.ym }); T_('users').filter(u => u.active && u.id !== me.id).forEach(u => notify_(u.id, `Jest grafik na ${label}`)); } } else del_('months', m => m.id === b.ym);
    log_(me, `${b.on ? 'Udostępniony' : 'Ukryty'} grafik: ${label}`);
  }],
  request: [1, 1, (b, me) => {
    must_(me.id, 'Administrator zmienia grafik bezpośrednio'); let d, t; const td = today_(); must_(T_('requests').filter(r => r.user_id === me.id && r.status === 'pending').length < 20, 'Masz już 20 oczekujących propozycji');
    const own = () => { const s = shift_(b.shift); must_(s.user_id === me.id && pub_(s.date), 'To nie jest Twoja zmiana'); must_(s.date >= td, 'Ta zmiana już minęła'); return s; };
    if (b.type === 'leave') { d = { from: date_(b.from), to: date_(b.to), kind: b.kind }; must_(d.from <= d.to && d.from >= td && R.diff(d.from, d.to) < 60, 'Sprawdź daty wolnego'); must_(KIND.includes(d.kind), 'Wybierz rodzaj'); t = `${d.kind}: ${R.shortDate(d.from)}${d.to > d.from ? '–' + R.shortDate(d.to) : ''}`; }
    else if (b.type === 'hours') { const s = own(), h = hours_(b); d = { shift: s.id, was: snap_(s), start: h.start, end: h.end }; t = `Inne godziny: ${say_(s)} → ${R.span(h)}`; }
    else if (b.type === 'give') { const s = own(), u = user_(b.to); must_(u.id !== me.id, 'Wybierz inną osobę'); d = { shift: s.id, was: snap_(s), to: u.id }; t = `Oddaje zmianę (${say_(s)}) → ${u.name}`; }
    else if (b.type === 'swap') { const s = own(), o = shift_(b.other); must_(o.user_id !== me.id && pub_(o.date) && o.date >= td, 'Tej zmiany nie można wybrać'); const u = user_(o.user_id); d = { shift: s.id, was: snap_(s), other: o.id, otherWas: snap_(o), to: u.id }; t = `Zamiana: ${say_(s)} ⇄ ${u.name}, ${say_(o)}`; }
    else if (b.type === 'take') { const h = hours_(b); d = { date: date_(b.date), room: room_(b.room), slot: slot_(b.slot), start: h.start, end: h.end }; must_(d.date >= td && pub_(d.date), 'Tego dnia nie można wybrać'); must_(!R.covered(T_('shifts'), d.date, d.room, d.slot), 'To miejsce jest już obsadzone'); t = `Chce wziąć wolne miejsce: ${say_(d)}`; }
    else must_(false, 'Zły rodzaj propozycji');
    const msg = txt_(b.msg, 500); put_('requests', { user_id: me.id, type: b.type, data: d, summary: t, msg: msg, status: 'pending', reply: '', created: Date.now() });
    admins_().forEach(a => notify_(a.id, `${me.name}: ${t}${msg ? ` („${msg}”)` : ''}`, 'propozycje'));
    if (typeof d.to === 'number' && user_(d.to).role !== 'admin') notify_(d.to, `${me.name} proponuje: ${t}. Decyduje kierownik.`);
  }],
  cancel: [1, 1, (b, me) => { const r = T_('requests').find(x => x.id === b.id && x.user_id === me.id && x.status === 'pending'); must_(r, 'Ta propozycja jest już rozpatrzona'); put_('requests', Object.assign({}, r, { status: 'cancelled' })); }],
  decide: [2, 1, (b, me) => {
    const r = T_('requests').find(x => x.id === b.id && x.status === 'pending'), reply = txt_(b.reply, 500), ok = b.ok === true; must_(r, 'Ta propozycja jest już rozpatrzona'); const others = {};
    if (ok) { const e = effect_(r), gone = e.del.map(s => s.id); if (gone.length) del_('shifts', s => gone.includes(s.id)); e.upd.forEach(s => { put_('shifts', s); if (s.user_id !== r.user_id) others[s.user_id] = 1; }); if (e.leave) put_('leaves', e.leave); }
    put_('requests', Object.assign({}, r, { status: ok ? 'approved' : 'rejected', reply: reply, by: me.name }));
    notify_(r.user_id, `${ok ? 'Zatwierdzone' : 'Odrzucone'}: ${r.summary}${reply ? `. ${reply}` : ''}`, 'propozycje');
    Object.keys(others).forEach(id => { if (+id !== me.id) notify_(+id, `Zmiana w Twoim grafiku zatwierdzona. ${name_(r.user_id)}: ${r.summary}`); });
    log_(me, `${ok ? 'Zatwierdzone' : 'Odrzucone'}: ${name_(r.user_id)}, ${r.summary}`);
  }],
  user: [2, 1, (b, me) => {
    const name = txt_(b.name, 40); must_(name, 'Podaj imię'); must_(!T_('users').some(u => u.active && u.id !== b.id && u.name.toLowerCase() === name.toLowerCase()), 'Taka osoba już jest. Dodaj literę nazwiska.');
    must_(ROT.includes(b.rotation), 'Wybierz rotację'); must_(typeof b.max_hours === 'number' && b.max_hours >= 0 && b.max_hours <= 60, 'Godziny tygodniowo: od 0 do 60');
    const old = b.id != null ? user_(b.id) : null, role = b.role === 'admin' ? 'admin' : 'user'; must_(!old || old.role !== 'admin' || role === 'admin' || admins_().length > 1, 'Musi zostać przynajmniej jeden kierownik');
    const u = put_('users', Object.assign({ active: 1 }, old, { name: name, title: txt_(b.title, 60), visit: visit_(b.visit), role: role, color: color_(b.color), rotation: b.rotation, max_hours: b.max_hours, room: b.room ? room_(b.room) : '' }));
    if (!old) log_(me, `Nowa osoba w zespole: ${name}`); return u.id;
  }],
  pattern: [2, 1, (b, me) => {
    const u = user_(b.id); must_(Array.isArray(b.pattern) && b.pattern.length <= 40, 'Złe dane');
    const l = b.pattern.map(p => { const h = hours_(p); must_(Number.isInteger(p.dow) && p.dow >= 1 && p.dow <= 7 && [0, 1, 2].includes(p.week), 'Zły dzień'); return { dow: p.dow, week: p.week, room: room_(p.room), start: h.start, end: h.end }; }).sort((x, y) => x.dow - y.dow || x.start - y.start);
    l.forEach((x, i) => l.forEach((y, j) => must_(i === j || x.dow !== y.dow || (x.week && y.week && x.week !== y.week) || x.start >= y.end || y.start >= x.end, 'Te godziny nachodzą na siebie')));
    put_('users', Object.assign({}, u, { pattern: l, rotation: 'fixed' })); log_(me, `Stałe godziny: ${u.name}`);
  }],
  userRemove: [2, 1, (b, me) => {
    const u = user_(b.id), td = today_(); must_(u.id !== me.id, 'Nie możesz usunąć siebie'); must_(u.role !== 'admin' || admins_().length > 1, 'Musi zostać przynajmniej jeden kierownik'); del_('shifts', s => s.user_id === u.id && s.date >= td);
    T_('requests').filter(r => r.user_id === u.id && r.status === 'pending').forEach(r => put_('requests', Object.assign({}, r, { status: 'cancelled' })));
    put_('users', Object.assign({}, u, { active: 0 })); log_(me, `Usunięta osoba: ${u.name}`);
  }],
  leave: [2, 1, (b, me) => { const u = user_(b.user_id), l = { user_id: u.id, from: date_(b.from), to: date_(b.to), kind: b.kind }; must_(l.from <= l.to, 'Koniec wolnego jest przed początkiem'); must_(KIND.includes(l.kind), 'Wybierz rodzaj'); put_('leaves', l); log_(me, `Wolne: ${u.name}, ${R.shortDate(l.from)}–${R.shortDate(l.to)}`); }],
  leaveDelete: [2, 1, b => del_('leaves', l => l.id === b.id)],
  day: [2, 1, b => { const d = b.date === 'sun' ? 'sun' : date_(b.date), label = txt_(b.label, 60); del_('days', x => x.date === d); put_('days', { id: d, date: d, label: label, closed: b.closed ? 1 : 0 }); }],
  dayDelete: [2, 1, b => del_('days', d => d.date === b.date)],
  template: [2, 1, b => { const r = room_(b.room), s = slot_(b.slot); must_(Number.isInteger(b.dow) && b.dow >= 1 && b.dow <= 7, 'Zły dzień'); const h = b.off ? null : hours_(b); del_('template', t => t.room === r && t.slot === s && t.dow === b.dow); if (h) put_('template', { room: r, slot: s, dow: b.dow, start: h.start, end: h.end }); }],
  room: [2, 1, b => { const n = txt_(b.name, 20); must_(n, 'Podaj nazwę'); must_(!T_('rooms').some(r => r.name === n), 'Taka nazwa już jest'); put_('rooms', { name: n, color: color_(b.color) }); }],
  roomDelete: [2, 1, b => {
    const n = room_(b.name), td = today_(); must_(!T_('shifts').some(s => s.room === n && s.date >= td), 'Są tu jeszcze zaplanowane zmiany. Najpierw je przenieś.');
    del_('template', t => t.room === n); T_('users').filter(u => (u.pattern || []).some(p => p.room === n)).forEach(u => put_('users', Object.assign({}, u, { pattern: u.pattern.filter(p => p.room !== n) }))); T_('users').filter(u => u.room === n).forEach(u => put_('users', Object.assign({}, u, { room: '' }))); del_('rooms', r => r.name === n);
  }],
  read: [1, 1, (b, me) => T_('notifs').filter(n => n.user_id === me.id && !n.read).forEach(n => put_('notifs', Object.assign({}, n, { read: 1 })))]
};
