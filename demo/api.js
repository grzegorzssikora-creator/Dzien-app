// Wersja pokazowa: odpowiada stronie tak jak serwer, ale nic nie wychodzi poza tę przeglądarkę.
import { store, save, restore, wipe } from './db.js';
import * as team from './team.js'; import * as SEED from './seed.js';
import * as R from './rules.js';
const today = () => new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' }), must = (c, m) => { if (!c) throw new Error(m); };
const T = id => store.teams.find(t => t.id === id), users = t => team.handle(t, team.firstAdmin(t), 'state', {}, { from: today(), to: today() }).state.users.filter(u => u.active);
const paused = t => { const c = T(T(t).client); return !!c.blocked || (!!c.until && c.until < today()); };
function add(name, unit, manager, seeded, client, kind = 'staff') { const id = Math.max(0, ...store.teams.map(t => t.id)) + 1; store.teams.push({ id, name, unit, kind, shared: kind === 'doctors' ? 1 : 0, client: client || id, blocked: 0, until: '', seen: '' }); return { id, user: team.create(id, manager, seeded) }; }
function fresh() {
  wipe(); const t = add('Rejestracja', 'Gabinet', SEED.manager, true); store.at = { team: null, user: 0 }; const act = (u, n, b) => team.handle(1, u, n, b), from = start();
  for (const ym of new Set([from.slice(0, 7), R.add(from, 13).slice(0, 7)])) act(t.user, 'month', { ym, on: true });
  doctors(t.id);
  const c = add('Gabinety Przykład', 'Sala', 'Marta', false); T(c.id).until = R.add(today(), 90); store.joined.push('1|' + t.user); save();
}
// Lekarze są przykładowi: nazwani specjalizacją, godziny wymyślone.
function doctors(client) {
  const l = add('Lekarze', 'Gabinet', SEED.manager, false, client, 'doctors'), act = (n, b, v) => team.handle(l.id, l.user, n, b, v); act('room', { name: '4', color: '#1f6f8b' });
  for (const [name, title, color, visit, pat] of [
    ['Internista 1', 'Internista', '#1f6f8b', 15, [[1, '1', 480, 840], [2, '1', 480, 840], [3, '1', 480, 840], [4, '1', 480, 840], [5, '1', 480, 840]]], ['Internista 2', 'Internista', '#2e7d32', 15, [[1, '1', 840, 1200], [2, '1', 840, 1200], [3, '1', 840, 1200], [4, '1', 840, 1200]]],
    ['Pediatra', 'Pediatra', '#c98a12', 15, [[1, '2', 480, 780], [3, '2', 900, 1200], [5, '2', 480, 780]]], ['Kardiolog', 'Kardiolog', '#c0322b', 20, [[2, '2', 840, 1140], [4, '2', 540, 840]]],
    ['Ortopeda', 'Ortopeda', '#5a3a2e', 15, [[1, '3', 900, 1200], [4, '3', 480, 780]]], ['Dermatolog', 'Dermatolog', '#a14fb8', 15, [[2, '3', 540, 840], [5, '3', 840, 1140, 2]]], ['Ginekolog', 'Ginekolog', '#d0578f', 20, [[3, '4', 480, 840], [5, '4', 780, 1140]]], ['Lekarz USG', 'USG', '#3f51b5', 20, [[1, '4', 540, 840], [4, '4', 840, 1140], [6, '4', 480, 780, 1]]]
  ]) { const id = act('user', { name, title, color, visit, rotation: 'fixed', max_hours: 0 }).res; act('pattern', { id, pattern: pat.map(([dow, room, start, end, week = 0]) => ({ dow, room, start, end, week })) }); }
  const v = { from: '2027-01-01', to: '2027-01-31' }, s = act('state', {}, v).state; act('bulk', { shifts: R.suggest({ ...v, users: s.users, shifts: [], leaves: [], days: [], template: [] }).added }); act('month', { ym: '2027-01', on: true });
}
export const start = () => '2027-01-11'; // pierwszy tydzień ze zdjęć
if (!restore()) fresh();
export const reset = fresh;
export const who = () => store.teams.map(t => ({ ...t, users: users(t.id) }));
export const at = () => store.at;
export function enter(t, u) { store.at = { team: t, user: u }; const k = `${t}|${u}`; if (!store.joined.includes(k)) store.joined.push(k); if (store.inv) delete store.inv[k]; save(); }
const text = (v, m) => { v = String(v || '').trim(); must(v && v.length <= 60, m); return v; };
const inv = (t, u) => { const k = `${t}|${u}`; if (!store.joined.includes(k)) (store.inv ||= {})[k] = Date.now() + 14 * R.DAY; return { token: k }; };
const routes = {
  boot: s => ({ in: true, admin: s.user === 0, paused: s.user !== 0 && paused(s.team), team: T(s.team), teams: store.teams.filter(t => t.client === T(s.team).client && (t.id === s.team || isAdm(s))), email: 'przyklad@example.com' }),
  do: (s, b) => {
    must(s.user === 0 || !paused(s.team), 'Dostęp Waszej firmy jest wstrzymany'); T(s.team).seen = today(); const r = team.handle(s.team, s.user, b.name, b.b, b.view);
    if (r.state?.me.role === 'admin') r.state.users = r.state.users.map(u => ({ ...u, email: store.joined.includes(`${s.team}|${u.id}`) ? `osoba${u.id}@example.com` : '' })); return { res: r.res, state: r.state };
  },
  day: (s, b) => store.teams.filter(t => t.client === T(s.team).client && (t.id === s.team || t.shared || (!b.as && isAdm(s)))).map(t => { const adm = !b.as && isAdm(s); return { id: t.id, name: t.name, unit: t.unit, shifts: team.dayOf(t.id, b.date, adm, adm || t.id === s.team) }; }),
  opEnter: (s, b) => { store.at = { team: b.team, user: 0 }; },
  opExit: () => { store.at = { team: null, user: 0 }; },
  invite: (s, b) => ({ token: `${s.team}|${b.id}` }),
  switch: (s, b) => { if (s.user === 0) store.at = { team: b.team, user: 0 }; else enter(b.team, team.firstAdmin(b.team)); },
  teamEdit: (s, b) => { Object.assign(T(s.team), { name: text(b.name, 'Podaj nazwę'), unit: text(b.unit, 'Podaj nazwę miejsca pracy'), shared: b.shared ? 1 : 0 }); },
  teamNew: (s, b) => { const t = add(text(b.name, 'Podaj nazwę'), text(b.unit, 'Podaj nazwę miejsca pracy'), users(s.team).find(u => u.id === (s.user || team.firstAdmin(s.team))).name, false, T(s.team).client, b.kind); if (s.user === 0) store.at = { team: t.id, user: 0 }; else enter(t.id, t.user); },
  opState: () => ({ in: true, email: 'administrator@example.com', clients: store.teams.filter(t => t.client === t.id).map(t => { const own = store.teams.filter(x => x.client === t.id), acc = store.joined.filter(j => own.some(o => j.startsWith(o.id + '|'))).length; return { ...t, paused: paused(t.id), schedules: own.length, teams: own.map(x => ({ id: x.id, name: x.name })), people: own.reduce((a, x) => a + users(x.id).length, 0), accounts: acc, started: acc > 0, seen: own.map(x => x.seen).sort().pop() }; }) }),
  opAccess: (s, b) => ({ teams: store.teams.filter(t => t.client === b.id).map(t => ({ id: t.id, name: t.name, kind: t.kind, users: team.people(t.id).map(u => ({ ...u, email: store.joined.includes(`${t.id}|${u.id}`) ? `osoba${u.id}@example.com` : '', invited: (store.inv || {})[`${t.id}|${u.id}`] || 0 })) })) }),
  opInvite: (s, b) => inv(b.team, b.user),
  opPerson: (s, b) => inv(b.team, team.handle(b.team, 0, 'user', { name: b.name, title: b.title || '', color: '#5b2a5e', visit: 0, room: '', role: b.role, ...team.NEW[b.role === 'admin' ? 'admin' : T(b.team).kind] }, { from: today(), to: today() }).res),
  opRole: (s, b) => { team.setRole(b.team, b.user, b.role); },
  opRevoke: (s, b) => { const k = `${b.team}|${b.user}`; store.joined = store.joined.filter(x => x !== k); delete (store.inv || {})[k]; team.note(b.team, `Odebrany dostęp: ${team.people(b.team).find(u => u.id === b.user).name}`); },
  opAdd: (s, b) => { const t = add(text(b.firm, 'Podaj nazwę firmy'), text(b.unit, 'Podaj nazwę miejsca pracy'), text(b.name, 'Podaj imię kierownika'), false); T(t.id).until = b.until; return { token: `${t.id}|${t.user}` }; },
  opLink: (s, b) => ({ token: `${b.id}|${team.firstAdmin(b.id)}` }),
  opEdit: (s, b) => { Object.assign(T(b.id), { blocked: b.blocked ? 1 : 0, until: b.until }); }
};
const isAdm = s => s.user === 0 || users(s.team).find(u => u.id === s.user)?.role === 'admin';
export async function api(path, b = {}) {
  must(routes[path], 'To działa dopiero na prawdziwej stronie, nie w wersji pokazowej'); const r = routes[path](store.at, structuredClone(b)); save(); return structuredClone(r ?? {});
}
