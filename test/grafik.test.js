import test from 'node:test'; import assert from 'node:assert/strict'; import { spawn, execFileSync } from 'node:child_process'; import net from 'node:net'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as R from '../public/rules.js';
const users = Array.from({ length: 9 }, (_, i) => ({ id: i + 1, name: 'U' + i, active: 1, max_hours: 40, rotation: 'daily', room: '' }));
const template = []; for (const d of [1, 2, 3, 4, 5]) for (const r of ['1', '2', '3']) { template.push({ room: r, slot: 'R', dow: d, start: 420, end: 900 }, { room: r, slot: 'P', dow: d, start: 720, end: 1200 }); }
template.push({ room: '1', slot: 'R', dow: 6, start: 450, end: 840 });
const go = (o = {}) => R.suggest({ from: '2027-02-01', to: '2027-02-28', users, shifts: [], leaves: [], days: [], template, ...o });
test('święta', () => { const h = R.holidays(2027); for (const d of ['2027-01-06', '2027-03-28', '2027-03-29', '2027-05-16', '2027-05-27', '2027-12-24']) assert.ok(h[d], d); assert.equal(R.dayInfo('2027-01-10').closed, true); assert.equal(R.dayInfo('2027-01-06', [{ date: '2027-01-06', closed: 0 }]).closed, false); });
test('podpowiedź trzyma zasady', () => {
  for (const mode of ['daily', 'weekly']) { const leaves = [{ user_id: 1, from: '2027-02-08', to: '2027-02-12' }], r = go({ mode, users: users.map(u => ({ ...u, rotation: mode })), leaves }); assert.equal(r.missing.length, 0); const s = r.added.map((x, id) => ({ ...x, id })); assert.deepEqual(R.warnings({ users, shifts: s, leaves, days: [] }), {}); }
});
test('co dzień na zmianę i co tydzień na zmianę', () => {
  const share = (mode) => { const r = go({ users: users.map(u => ({ ...u, rotation: mode })) }); let ok = 0, n = 0; for (const u of users) { const l = r.added.filter(s => s.user_id === u.id && R.dow(s.date) < 6); l.slice(1).forEach((s, i) => { const same = s.slot === l[i].slot; if (mode === 'daily') { n++; ok += !same; } else if (R.monday(s.date) === R.monday(l[i].date)) { n++; ok += same; } }); } return ok / n; };
  const d = share('daily'), w = share('weekly'); console.log('zgodność z rotacją', d.toFixed(2), w.toFixed(2)); assert.ok(d > .85 && w > .85);
});
test('norma miesiąca i zastępstwo', () => {
  const u = { id: 1, max_hours: 40 }; assert.equal(R.monthNorm(u, '2027-01').min, 152 * 60); assert.equal(R.monthNorm(u, '2027-05').min, 144 * 60); assert.equal(R.monthNorm(u, '2027-01', [{ user_id: 1, kind: 'Urlop', from: '2027-01-04', to: '2027-01-10' }]).min, 120 * 60);
  const s = { id: 1, user_id: 1, date: '2027-02-02', slot: 'R', room: '1', start: 420, end: 900 }, o = { ...s, id: 2, user_id: 2 }, n = { ...s, id: 3, user_id: 3, date: '2027-02-01', start: 780, end: 1260 };
  const c = R.candidates({ shift: s, users, shifts: [s, o, n], leaves: [{ user_id: 4, from: '2027-02-02', to: '2027-02-02' }], days: [] }), g = i => c.find(x => x.id === i); assert.ok(g(2).no.length && g(4).no.length && g(3).warn.length && !g(5).warn.length && !g(5).no.length); assert.equal(c[0].no.length + c[0].warn.length, 0); assert.ok(!g(1));
});
test('konta, uprawnienia, propozycje, oddzielenie firm', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-')), P = 3999, base = `http://localhost:${P}`; let out = '';
  const p = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: P, DATA_DIR: dir, SIGNUP_CODE: 'kod' }, cwd: path.join(import.meta.dirname, '..') }); p.stdout.on('data', x => out += x); p.stderr.on('data', x => { if (!/Experimental|trace-warn/.test(x)) console.log(String(x)); }); t.after(() => p.kill());
  for (let i = 0; i < 50 && !out.includes('działa'); i++) await new Promise(r => setTimeout(r, 100));
  const cl = () => { let ck = ''; const f = async (u, b = {}, hd = { 'X-Grafik': '1' }) => { const r = await fetch(`${base}/api/${u}`, { method: 'POST', headers: { cookie: ck, ...hd }, body: JSON.stringify(b) }); const c = r.headers.get('set-cookie'); if (c) ck = c.split(';')[0]; return { s: r.status, ...(await r.json()) }; }; f.do = (name, b, view = { from: '2027-01-11', to: '2027-01-24' }) => f('do', { name, b, view }); return f; };
  const A = cl(), E = cl(), K = cl(), X = cl(), tok = /zaproszenie-([\w-]+)/.exec(out)[1];
  assert.equal((await A('do', { name: 'state' })).s, 401); assert.equal((await A('boot', {}, {})).s, 403);
  assert.equal((await A('accept', { token: tok, email: 'a@x.pl', password: 'haslo1234' })).s, 200); assert.equal((await X('accept', { token: tok, email: 'z@x.pl', password: 'haslo1234' })).s, 404);
  let st = (await A.do('state')).state; assert.equal(st.shifts.length, 80); const id = n => st.users.find(u => u.name === n).id;
  for (const [c, n] of [[E, 'Osoba A'], [K, 'Osoba C']]) { const i = await A('invite', { id: id(n) }); assert.equal((await c('accept', { token: i.token, email: (n === 'Osoba A' ? 'a.a' : 'c.c') + '@x.pl', password: 'haslo1234' })).s, 200); }
  assert.equal((await E.do('state')).state.shifts.length, 0, 'ukryty miesiąc'); await A.do('month', { ym: '2027-01', on: true });
  let e = (await E.do('state')).state; assert.equal(e.shifts.length, 80); assert.ok(e.notifs.length); assert.ok(!('email' in e.users[0]) && !('max_hours' in e.users[0]));
  for (const n of ['shift', 'shiftDelete', 'bulk', 'decide', 'user', 'suggest', 'template', 'month']) assert.match((await E.do(n, {})).error, /kierownik/); assert.equal((await E('invite', { id: id('Kierownik') })).s, 403);
  const mine = e.mine[0], other = e.shifts.find(s => s.user_id === id('Osoba C') && s.date === '2027-01-13'); assert.ok((await E.do('request', { type: 'give', shift: other.id, to: id('Osoba E') })).error);
  await E.do('request', { type: 'swap', shift: mine.id, other: other.id, msg: 'pls' }); await E.do('request', { type: 'leave', from: '2027-01-20', to: '2027-01-21', kind: 'Urlop' });
  st = (await A.do('state')).state; let pend = st.requests.filter(r => r.status === 'pending'); assert.equal(pend.length, 2); assert.equal(st.notifs.filter(n => !n.read).length, 2); assert.ok((await K.do('state')).state.requests.length === 0); assert.ok((await E.do('decide', { id: pend[0].id, ok: true })).error);
  const sw = pend.find(r => r.type === 'swap'), lv = pend.find(r => r.type === 'leave'); assert.match(lv.hints[0], /znikną/);
  st = (await A.do('decide', { id: sw.id, ok: true })).state; assert.equal(st.shifts.find(s => s.id === mine.id).user_id, id('Osoba C')); assert.equal(st.shifts.find(s => s.id === other.id).user_id, id('Osoba A')); assert.ok((await A.do('decide', { id: sw.id, ok: true })).error);
  st = (await A.do('decide', { id: lv.id, ok: true })).state; assert.ok(!st.shifts.some(s => s.user_id === id('Osoba A') && s.date >= '2027-01-20' && s.date <= '2027-01-21'));
  const g = (await A.do('suggest', { from: '2027-01-11', to: '2027-02-28', mode: 'own' })).res; console.log('podpowiedź dla zespołu:', g.added.length, 'zmian, bez obsady', g.missing.length); const b = await A.do('bulk', { shifts: g.added }); assert.equal(b.res, g.added.length);
  assert.equal((await X('signup', { firm: 'B', name: 'Jan', email: 'j@x.pl', password: 'haslo1234', code: 'zly' })).s, 403); assert.equal((await X('signup', { firm: 'B', name: 'Jan', email: 'j@x.pl', password: 'haslo1234', code: 'kod' })).s, 200);
  let x = (await X.do('state')).state; assert.equal(x.shifts.length, 0); assert.equal(x.users.length, 1); assert.equal((await X('switch', { team: 1 })).s, 403); assert.ok((await X.do('shiftDelete', { id: mine.id })).error);
  assert.equal((await A('teamNew', { name: 'Lekarze', unit: 'Gabinet' })).s, 200); assert.equal((await A('boot')).teams.length, 3); assert.equal((await A.do('state')).state.shifts.length, 0); assert.equal((await A('switch', { team: 1 })).s, 200);
  // cofanie, kopiowanie, zastępstwo, ogłoszenia
  const list = async () => JSON.stringify((await A.do('state', {}, { from: '2027-01-11', to: '2027-02-28' })).state.shifts.map(s => [s.id, s.user_id, s.date, s.start]).sort((a, b) => a[0] - b[0])), b0 = await list(), sh0 = JSON.parse(b0);
  await A.do('shiftDelete', { id: sh0[0][0] }); assert.notEqual(await list(), b0); assert.equal((await A.do('undo', {})).res, 'usunięcie zmiany'); assert.equal(await list(), b0);
  const cw = await A.do('copyWeek', { from: '2027-01-18', to: '2027-03-01' }); assert.ok(cw.res.k > 30); assert.equal((await A.do('copyWeek', { from: '2027-01-18', to: '2027-03-01' })).res.k, 0); await A.do('undo', {}); assert.equal((await A.do('state', {}, { from: '2027-03-01', to: '2027-03-07' })).state.shifts.length, 0);
  assert.ok((await A.do('candidates', { id: sh0[0][0] })).res.length > 5); for (const n of ['undo', 'copyWeek', 'news', 'candidates']) assert.match((await K.do(n, {})).error, /kierownik/);
  await A.do('news', { text: 'Zebranie' }); const kn = (await K.do('state')).state; assert.equal(kn.news[0].text, 'Zebranie'); assert.match(kn.notifs[0].text, /Zebranie/); assert.equal(kn.short.length, 0); assert.equal((await X.do('state')).state.news.length, 0);
  // lekarze: stałe godziny, zajęty gabinet, widok dnia
  const L = (await A('boot')).teams.find(t => t.name === 'Lekarze' && t.kind === 'doctors'); await A('switch', { team: L.id }); let d = (await A.do('state')).state; assert.equal(d.template.length, 0);
  const D1 = (await A.do('user', { name: 'Kardio', title: 'Kardiolog', rotation: 'fixed', max_hours: 0, color: '#112233', visit: 20 })).res, D2 = (await A.do('user', { name: 'Orto', rotation: 'fixed', max_hours: 0, color: '#112233' })).res;
  assert.ok((await A.do('pattern', { id: D1, pattern: [{ dow: 1, week: 0, room: '1', start: 480, end: 720 }, { dow: 1, week: 1, room: '2', start: 700, end: 900 }] })).error);
  await A.do('pattern', { id: D1, pattern: [{ dow: 1, week: 0, room: '1', start: 480, end: 720 }, { dow: 3, week: 2, room: '1', start: 900, end: 1140 }] }); await A.do('pattern', { id: D2, pattern: [{ dow: 1, week: 0, room: '1', start: 700, end: 900 }] });
  const dg = (await A.do('suggest', { from: '2027-01-01', to: '2027-01-31', mode: 'own' })).res.added; assert.deepEqual(dg.filter(s => s.user_id === D1).map(s => s.date), ['2027-01-04', '2027-01-11', '2027-01-13', '2027-01-18', '2027-01-25', '2027-01-27']);
  d = await A.do('bulk', { shifts: dg }); assert.equal(d.res, dg.length); assert.match(JSON.stringify(d.state.warnings), /Gabinet zajęty/); assert.equal((await A.do('bulk', { shifts: dg })).res, 0);
  const dk = async () => { const { s, ...r } = await K('day', { date: '2027-01-11' }); return Object.values(r); }; let kd = await dk(); assert.deepEqual(kd.map(x => x.name), ['Rejestracja', 'Lekarze']); assert.equal(kd[1].shifts, null); await A.do('month', { ym: '2027-01', on: true }); kd = await dk(); assert.equal(kd[1].shifts.length, 2);
  await A('teamEdit', { name: 'Lekarze', unit: 'Gabinet', shared: false }); assert.equal((await dk()).length, 1); assert.equal((await X('day', { date: '2027-01-11' }))[0].shifts.length, 0); await A('switch', { team: 1 });
  // właściciel strony i wstrzymanie firmy
  const O = cl(), oc = /klienci-([\w-]+)/.exec(out)[1]; assert.equal((await A('opAdd', {})).s, 403); assert.equal((await A('opState')).clients.length, 0); assert.equal((await O('opSetup', { code: 'zle', password: 'haslo1234' })).s, 403);
  assert.equal((await O('opSetup', { code: oc, password: 'haslo1234' })).s, 200); assert.equal((await X('opSetup', { code: oc, password: 'haslo1234' })).s, 409); assert.equal((await O('do', { name: 'state' })).s, 401);
  const N = cl(), nk = await O('opAdd', { firm: 'C', name: 'Jan', unit: 'Sala', until: '' }); assert.equal((await N('accept', { token: nk.token, email: 'o@x.pl', password: 'haslo1234' })).s, 200);
  const cs = (await O('opState')).clients; assert.equal(cs.length, 3); const c1 = cs.find(x => x.id === 1); assert.equal(c1.schedules, 3); assert.equal((await O('opLink', { id: 1 })).s, 409);
  assert.equal((await A('opEnter', { team: 1 })).s, 403); await O('opEnter', { team: 1 }); const ad = await O.do('state'); assert.equal(ad.state.me.name, 'Administrator'); assert.equal((await O('boot')).teams.length, 3);
  const ad2 = await O.do('shift', { ...ad.state.shifts[0], note: 'adm' }); assert.equal(ad2.state.log[0].who, 'Administrator'); assert.ok((await O.do('request', { type: 'leave' })).error); assert.equal((await O('password', { old: 'x', password: 'haslo12345' })).s, 400); await O('opExit'); assert.equal((await O.do('state')).s, 401);
  await O('opEdit', { id: 1, blocked: 1, until: '' }); assert.equal((await A.do('state')).s, 402); assert.equal((await A('invite', { id: 2 })).s, 402); assert.equal((await N.do('state')).s, 200); assert.equal((await A('boot')).paused, true);
  await O('opEdit', { id: 1, blocked: 0, until: '2020-01-01' }); assert.equal((await A.do('state')).s, 402); await O('opEdit', { id: 1, blocked: 0, until: '' });
  // dostępy z panelu administratora
  for (const n of ['opAccess', 'opInvite', 'opPerson', 'opRole', 'opRevoke', 'opPassword']) assert.equal((await A(n, { id: 1, team: 1, user: 2 })).s, 403);
  const acc = async () => (await O('opAccess', { id: 1 })).teams[0].users, ku = id('Osoba C'); assert.equal((await acc()).find(u => u.id === ku).email, 'c.c@x.pl');
  const np = await O('opPerson', { team: 1, name: 'Nowa', role: 'user' }), Q = cl(); assert.ok((await acc()).find(u => u.name === 'Nowa').invited); assert.equal((await Q('accept', { token: np.token, email: 'q@x.pl', password: 'haslo1234' })).s, 200); assert.equal((await Q.do('state')).s, 200);
  const qu = (await acc()).find(u => u.name === 'Nowa').id; await O('opRole', { team: 1, user: qu, role: 'admin' }); assert.equal((await Q.do('state')).state.me.role, 'admin'); await O('opRole', { team: 1, user: qu, role: 'user' }); assert.equal((await O('opRole', { team: 1, user: 1, role: 'user' })).s, 400);
  const old = await O('opInvite', { team: 1, user: qu }); await O('opRevoke', { team: 1, user: qu }); assert.equal((await Q.do('state')).s, 401); assert.equal((await Q('login', { email: 'q@x.pl', password: 'haslo1234' })).s, 403); assert.equal((await Q('accept', { token: old.token, email: 'q@x.pl', password: 'haslo1234' })).s, 404); assert.equal((await K.do('state')).s, 200);
  assert.equal((await O('opInvite', { team: 1, user: 9999 })).s, 404); assert.equal((await O('opPassword', { old: 'zle', password: 'haslo9999' })).s, 403); assert.equal((await O('opPassword', { old: 'haslo1234', password: 'haslo9999' })).s, 200); assert.equal((await O('opAccess', { id: 1 })).s, 200);
  const Z = cl(); assert.equal((await O('opState')).email, ''); assert.equal((await O('opPassword', { old: 'haslo9999', email: 'Szef@x.pl' })).s, 200); assert.equal((await O('opState')).email, 'szef@x.pl'); assert.equal((await A('opState')).email, '');
  assert.equal((await Z('login', { email: 'szef@x.pl', password: 'zle12345' })).s, 401); const zl = await Z('login', { email: 'szef@x.pl', password: 'haslo9999' }); assert.equal(zl.op, true); assert.equal((await Z('opAccess', { id: 1 })).s, 200); assert.ok(!(await A('login', { email: 'a@x.pl', password: 'haslo1234' })).op);
  const pv = (await A.do('state', {}, { from: '2027-01-11', to: '2027-01-24', as: id('Osoba C') })).state; assert.equal(pv.me.role, 'user'); assert.ok(!('max_hours' in pv.users[0]) && pv.notifs.length === 0); assert.equal((await K.do('state', {}, { from: '2027-01-11', to: '2027-01-24', as: 1 })).state.me.name, 'Osoba C');
  await A.do('userRemove', { id: id('Osoba A') }); assert.equal((await E('boot')).in, false); assert.equal((await E('login', { email: 'a.a@x.pl', password: 'haslo1234' })).s, 403);
  assert.ok(!/undefined/.test(JSON.stringify((await A.do('state')).state)));
});
test('nie pamiętam hasła', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-')), mails = [], cwd = path.join(import.meta.dirname, '..');
  const smtp = net.createServer(s => { let data = null, buf = ''; s.write('220 x\r\n'); s.on('error', () => { }); s.on('data', x => { buf += x; for (let i; (i = buf.indexOf('\r\n')) >= 0;) { const l = buf.slice(0, i); buf = buf.slice(i + 2);
    if (data) { if (l === '.') { mails.push(data.join('\n')); data = null; s.write('250 ok\r\n'); } else data.push(l); } else if (/^DATA/i.test(l)) { data = []; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n'); else s.write('250 ok\r\n'); } }); });
  await new Promise(r => smtp.listen(0, '127.0.0.1', r)); t.after(() => smtp.close());
  const run = async (port, env, d = dir) => { let out = ''; const p = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: port, DATA_DIR: d, PUBLIC_URL: `http://localhost:${port}`, ...env }, cwd }); p.stdout.on('data', x => out += x); p.stderr.on('data', x => { if (!/Experimental|trace-warn/.test(x)) console.log(String(x)); }); t.after(() => p.kill()); for (let i = 0; i < 50 && !out.includes('działa'); i++) await new Promise(r => setTimeout(r, 100)); return { out }; };
  const cl = port => { let ck = ''; return async (u, b = {}) => { const r = await fetch(`http://localhost:${port}/api/${u}`, { method: 'POST', headers: { cookie: ck, 'X-Grafik': '1' }, body: JSON.stringify(b) }), c = r.headers.get('set-cookie'); if (c) ck = c.split(';')[0]; return { s: r.status, ...(await r.json()) }; }; };
  const mail = async n => { for (let i = 0; i < 50 && mails.length < n; i++) await new Promise(r => setTimeout(r, 50)); assert.equal(mails.length, n); const m = mails.at(-1), body = m.slice(m.indexOf('\n\n') + 2), txt = /base64/i.test(m) ? Buffer.from(body, 'base64').toString() : body.replace(/=\n/g, ''); return { m, tok: /#haslo-([\w-]{32})/.exec(txt)[1] }; };
  const { out } = await run(3998, { SMTP_HOST: '127.0.0.1', SMTP_PORT: smtp.address().port, MAIL_FROM: 'grafik@x.pl', ADMIN_EMAIL: 'Szef@x.pl' });
  const O = cl(3998), A = cl(3998), X = cl(3998), code = /klienci-([\w-]+)/.exec(out)[1], inv = /zaproszenie-([\w-]+)/.exec(out)[1];
  assert.equal((await X('forgot', { email: 'szef@x.pl' })).s, 200); // hasła jeszcze nie ma, więc nie ma czego zmieniać
  assert.equal((await O('opSetup', { code, password: 'stare1234' })).s, 200); assert.equal((await A('accept', { token: inv, email: 'a@x.pl', password: 'haslo1234' })).s, 200);
  // obcy adres: ta sama odpowiedź i żadnego listu
  assert.deepEqual(await X('forgot', { email: 'obcy@x.pl' }), await X('forgot', { email: 'szef@x.pl' }));
  const one = await mail(1); assert.match(one.m, /To: szef@x\.pl/i); assert.deepEqual(await X('resetInfo', { token: one.tok }), { s: 200, op: true });
  assert.equal((await X('reset', { token: one.tok, password: 'krotkie' })).s, 400); assert.equal((await X('reset', { token: 'zly', password: 'nowe12345' })).s, 404);
  assert.equal((await X('reset', { token: one.tok, password: 'nowe12345' })).op, true); assert.equal((await X('opState')).in, true); assert.equal((await O('opState')).in, false, 'stara sesja wylogowana');
  assert.equal((await O('reset', { token: one.tok, password: 'inne12345' })).s, 404, 'link działa raz'); assert.equal((await O('opLogin', { password: 'stare1234' })).s, 401); assert.equal((await O('login', { email: 'szef@x.pl', password: 'nowe12345' })).op, true);
  // zwykłe konto
  const K = cl(3998); await K('forgot', { email: 'A@x.pl' }); const two = await mail(2); assert.equal((await K('resetInfo', { token: two.tok })).op, false); assert.equal((await K('reset', { token: two.tok, password: 'nowe54321' })).s, 200);
  assert.equal((await K('boot')).in, true); assert.equal((await K('opState')).in, false); assert.equal((await A('boot')).in, false); assert.equal((await A('login', { email: 'a@x.pl', password: 'haslo1234' })).s, 401);
  // zmiana hasła kasuje wysłane wcześniej linki, a czwarta prośba o ten sam adres jest odrzucana
  await X('forgot', { email: 'szef@x.pl' }); const three = await mail(3); assert.equal((await O('opPassword', { old: 'nowe12345', password: 'trzecie123' })).s, 200); assert.equal((await X('resetInfo', { token: three.tok })).s, 404); assert.equal((await X('forgot', { email: 'szef@x.pl' })).s, 429);
  // awaryjnie z serwera
  const cli = execFileSync(process.execPath, ['server.js', 'admin'], { env: { ...process.env, DATA_DIR: dir, PUBLIC_URL: 'http://localhost:3998' }, cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); assert.equal((await X('reset', { token: /#haslo-([\w-]{32})/.exec(cli)[1], password: 'czwarte123' })).op, true);
  // bez poczty
  await run(3997, { SMTP_HOST: '', SMTP_URL: '' }, fs.mkdtempSync(path.join(os.tmpdir(), 'gr-'))); assert.match((await cl(3997)('forgot', { email: 'szef@x.pl' })).error, /nie wysyła/);
});
