import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import * as webpush from 'web-push';
import nodemailer from 'nodemailer';
import { db, one, all, run, DATA } from './db.js';
import * as team from './team.js'; import * as SEED from './seed.js';

const scrypt = promisify(crypto.scrypt), DAY = 864e5, PUB = path.join(import.meta.dirname, 'public');
const PORT = +(process.env.PORT || 3000), BASE = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const sha = s => crypto.createHash('sha256').update(s).digest('hex'), rnd = () => crypto.randomBytes(24).toString('base64url');
const must = (c, m, code = 400) => { if (!c) throw Object.assign(new Error(m), { mine: 1, code }); };
const setting = (k, make) => { const r = one('SELECT v FROM settings WHERE k=?', k); if (r) return r.v; const v = make(); run('INSERT INTO settings VALUES(?,?)', k, v); return v; };
const vapid = JSON.parse(setting('vapid', () => JSON.stringify(webpush.generateVAPIDKeys())));
webpush.setVapidDetails(BASE.startsWith('https://') ? BASE : 'https://example.com', vapid.publicKey, vapid.privateKey);
const mailer = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : process.env.SMTP_HOST ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === '1', auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined }) : null;
const FROM = process.env.MAIL_FROM || process.env.SMTP_USER;
const signup = () => process.env.SIGNUP_CODE || setting('signup', () => crypto.randomBytes(5).toString('hex'));

const invite = (t, user) => { const k = rnd(); run('INSERT INTO invites VALUES(?,?,?,?) ON CONFLICT(team,user) DO UPDATE SET token=excluded.token,exp=excluded.exp', sha(k), t, user, Date.now() + 14 * DAY); return k; };
const newTeam = (name, unit, manager, seeded, client, kind = 'staff') => { const id = Number(run('INSERT INTO teams(name,unit) VALUES(?,?)', name, unit).lastInsertRowid); run('UPDATE teams SET client=?,kind=?,shared=? WHERE id=?', client || id, kind, kind === 'doctors' ? 1 : 0, id); return { id, user: team.create(id, manager, seeded) }; };

// Pomoc awaryjna: node server.js link e-mail  → nowy link do ustawienia hasła
if (process.argv[2] === 'link') {
  const m = one('SELECT m.* FROM members m JOIN accounts a ON a.id=m.account WHERE a.email=?', String(process.argv[3]).toLowerCase());
  console.log(m ? `Link do ustawienia hasła: ${BASE}/#zaproszenie-${invite(m.team, m.user)}` : 'Nie ma takiego konta'); process.exit(0);
}
// To samo dla administratora strony: node server.js admin
if (process.argv[2] === 'admin') {
  const k = rnd(), ok = one("SELECT 1 FROM settings WHERE k='operator'"); if (ok) run('INSERT INTO resets VALUES(?,0,?)', sha(k), Date.now() + 36e5);
  console.log(ok ? `Link do nowego hasła administratora, ważny godzinę: ${BASE}/#haslo-${k}` : 'Hasło administratora nie jest jeszcze ustawione. Link startowy jest w dzienniku.'); process.exit(0);
}
if (!one('SELECT 1 FROM teams')) { const f = path.join(DATA, 'start.json'); if (fs.existsSync(f)) SEED.fill(JSON.parse(fs.readFileSync(f, 'utf8'))); const t = newTeam('Rejestracja', 'Gabinet', SEED.manager, true); newTeam('Lekarze', 'Gabinet', SEED.manager, false, t.id, 'doctors'); }
if (!one('SELECT 1 FROM members WHERE team=1') && !one('SELECT 1 FROM invites WHERE team=1 AND user=1 AND exp>?', Date.now())) console.log(`\n  Link startowy dla kierownika: ${BASE || 'http://ADRES-SERWERA:' + PORT}/#zaproszenie-${invite(1, 1)}\n`);
const opCode = one("SELECT 1 FROM settings WHERE k='operator'") ? null : setting('opcode', rnd); // ten sam po restarcie, dopóki nie ma hasła
if (opCode) console.log(`  Panel administratora (dla Ciebie), link startowy: ${BASE || 'http://ADRES-SERWERA:' + PORT}/#klienci-${opCode}\n`);
console.log(`  Kod do zakładania nowych firm: ${signup() || '(nie jest wymagany)'}\n`);

const hash = async p => { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + (await scrypt(p, s, 32)).toString('hex'); };
const check = async (p, h) => { const [s, k] = (h || '00:' + '00'.repeat(32)).split(':'), x = await scrypt(p, Buffer.from(s, 'hex'), 32); return crypto.timingSafeEqual(x, Buffer.from(k, 'hex')) && !!h; };
const passOf = p => { must(typeof p === 'string' && p.length >= 8 && p.length <= 200, 'Hasło musi mieć co najmniej 8 znaków'); return p; };
const mailOf = v => { v = typeof v === 'string' ? v.trim().toLowerCase() : ''; must(v.length < 120 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(v), 'Sprawdź adres e-mail'); return v; };
const text = (v, max, m) => { v = typeof v === 'string' ? v.trim() : ''; must(v && v.length <= max, m); return v; };
const tries = new Map();
function throttle(keys, max = 10) {
  const now = Date.now(); if (tries.size > 5000) for (const [k, v] of tries) if (v.t < now) tries.delete(k);
  for (const k of keys) { const v = tries.get(k); must(!v || v.t < now || v.n < max, 'Za dużo prób. Spróbuj ponownie za 15 minut.', 429); }
  for (const k of keys) { const v = tries.get(k); if (!v || v.t < now) tries.set(k, { n: 1, t: now + 9e5 }); else v.n++; }
}
const ip = rq => (process.env.TRUST_PROXY === '1' && rq.headers['x-forwarded-for']?.split(',').at(-1).trim()) || rq.socket.remoteAddress;
const sid = rq => /(?:^|;\s*)sid=([\w-]+)/.exec(rq.headers.cookie || '')?.[1];
const opSid = rq => /(?:^|;\s*)op=([\w-]+)/.exec(rq.headers.cookie || '')?.[1];
function login(c, account, t) {
  const k = rnd(), sec = c.rq.headers['x-forwarded-proto']?.split(',')[0] === 'https' ? '; Secure' : '';
  run('INSERT INTO sessions VALUES(?,?,?,?)', sha(k), account, t, Date.now() + 60 * DAY);
  c.res.setHeader('Set-Cookie', `sid=${k}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 86400}${sec}`);
}
function who(rq) {
  const o = opSid(rq), op = o && one('SELECT * FROM opsessions WHERE token=? AND exp>? AND team IS NOT NULL', sha(o), Date.now()); if (op) return { team: op.team, user: 0, account: -1, op: op.token };
  const k = sid(rq), s = k && one('SELECT s.*, m.user FROM sessions s JOIN members m ON m.account=s.account AND m.team=s.team WHERE s.token=? AND s.exp>?', sha(k), Date.now());
  return s && team.activeUser(s.team, s.user) ? s : null;
}
const teamsOf = (a, s) => s?.op ? all('SELECT * FROM teams WHERE client=(SELECT client FROM teams WHERE id=?) ORDER BY id', s.team) : all('SELECT t.* FROM members m JOIN teams t ON t.id=m.team WHERE m.account=? ORDER BY t.name', a);
const today = () => new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' });
const paused = t => { const c = one('SELECT c.* FROM teams t JOIN teams c ON c.id=t.client WHERE t.id=?', t); return !!c.blocked || (c.until && c.until < today()); };
const opened = s => must(s.op || !paused(s.team), 'Dostęp Waszej firmy jest wstrzymany', 402);
// ----- administrator strony: osobne hasło i sesja; wchodzi do dowolnego grafiku, a jego zmiany są w historii firmy
const isOp = rq => { const k = opSid(rq); return !!k && !!one('SELECT 1 FROM opsessions WHERE token=? AND exp>?', sha(k), Date.now()); };
const opLogin = c => { const k = rnd(), sec = c.rq.headers['x-forwarded-proto']?.split(',')[0] === 'https' ? '; Secure' : ''; run('INSERT INTO opsessions(token,exp) VALUES(?,?)', sha(k), Date.now() + 7 * DAY); c.res.setHeader('Set-Cookie', `op=${k}; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=${7 * 86400}${sec}`); };
const clientOf = id => { const t = Number.isInteger(id) && one('SELECT * FROM teams WHERE id=? AND client=id', id); must(t, 'Nie ma takiej firmy', 404); return t; };
const opMail = () => one("SELECT v FROM settings WHERE k='opmail'")?.v || (process.env.ADMIN_EMAIL || '').trim().toLowerCase(), setMail = v => run("INSERT INTO settings VALUES('opmail',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", mailOf(v));
const personOf = b => { must(Number.isInteger(b.team) && Number.isInteger(b.user) && one('SELECT 1 FROM teams WHERE id=?', b.team), 'Złe dane'); const u = team.people(b.team).find(x => x.id === b.user); must(u, 'Nie ma takiej osoby', 404); return u; };
const untilOf = v => { must(v === '' || (typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && !isNaN(new Date(v))), 'Nieprawidłowa data'); return v; };
const admin = s => must(team.activeUser(s.team, s.user).role === 'admin', 'To może zrobić tylko kierownik', 403);

// ----- na żywo, powiadomienia przeglądarki, e-mail
const live = new Map();
const poke = t => { for (const [r, x] of live) if (x === t) r.write('data: 1\n\n'); };
const pushHost = /^(fcm\.googleapis\.com|android\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/;
function deliver(t, alerts) {
  const firm = one('SELECT name FROM teams WHERE id=?', t)?.name;
  for (const a of alerts) {
    const m = one('SELECT a.* FROM members m JOIN accounts a ON a.id=m.account WHERE m.team=? AND m.user=?', t, a.uid); if (!m) continue;
    for (const p of all('SELECT * FROM push WHERE account=?', m.id)) webpush.sendNotification(JSON.parse(p.sub), JSON.stringify({ title: firm, text: a.text, tab: a.tab }), { TTL: 86400, timeout: 10000 })
      .catch(e => { if (e.statusCode === 404 || e.statusCode === 410) run('DELETE FROM push WHERE endpoint=?', p.endpoint); else console.error('Powiadomienie nie wyszło:', e.statusCode || e.message); });
    mailer?.sendMail({ from: FROM, to: m.email, subject: 'Grafik: ' + a.text.replace(/\s+/g, ' ').slice(0, 90), text: `${a.text}\n\nOtwórz grafik: ${BASE}/#${a.tab}` }).catch(e => console.error('E-mail nie wyszedł:', e.message));
  }
}
const invited = k => { const i = typeof k === 'string' && one('SELECT * FROM invites WHERE token=? AND exp>?', sha(k), Date.now()), u = i && team.activeUser(i.team, i.user); must(u, 'Zaproszenie wygasło lub zostało już użyte. Poproś kierownika o nowe.', 404); return { ...i, u }; };

// ----- „Nie pamiętam hasła”: jednorazowy link na e-mail, ważny godzinę; konto 0 to administrator strony
const teamOf = a => all('SELECT * FROM members WHERE account=?', a).find(m => team.activeUser(m.team, m.user))?.team;
const resetOf = k => { const r = typeof k === 'string' && one('SELECT * FROM resets WHERE token=? AND exp>?', sha(k), Date.now()); must(r && (!r.account || teamOf(r.account)), 'Link wygasł lub został już użyty. Poproś o nowy.', 404); return r; };
function sendReset(email, account) {
  const k = rnd(); run('INSERT INTO resets VALUES(?,?,?)', sha(k), account, Date.now() + 36e5);
  mailer.sendMail({ from: FROM, to: email, subject: account ? 'Grafik: nowe hasło' : 'Grafik: nowe hasło administratora', text: `Ktoś, zapewne Ty, poprosił o nowe hasło${account ? ' do Grafiku' : ' do panelu administratora Grafiku'}.\n\nUstaw je tutaj: ${BASE}/#haslo-${k}\n\nLink działa raz, przez godzinę. Nikomu go nie wysyłaj. Jeśli to nie Ty, zignoruj tę wiadomość, hasło się nie zmieni.` })
    .catch(e => console.error('E-mail z linkiem do hasła nie wyszedł:', e.message));
}

// [0 każdy, 1 zalogowany, 2 właściciel strony; funkcja]
const routes = {
  boot: [0, c => c.s ? { in: true, admin: !!c.s.op, paused: !c.s.op && paused(c.s.team), vapid: vapid.publicKey, team: one('SELECT * FROM teams WHERE id=?', c.s.team), teams: teamsOf(c.s.account, c.s), email: one('SELECT email FROM accounts WHERE id=?', c.s.account)?.email || '' } : { in: false, code: !!signup() }],
  invited: [0, c => { throttle(['v' + ip(c.rq)], 60); const i = invited(c.b.token); return { name: i.u.name, team: one('SELECT name FROM teams WHERE id=?', i.team).name, email: one('SELECT a.email FROM members m JOIN accounts a ON a.id=m.account WHERE m.team=? AND m.user=?', i.team, i.user)?.email }; }],
  accept: [0, async c => {
    throttle(['a' + ip(c.rq)], 30); invited(c.b.token); const p = passOf(c.b.password), h = await hash(p);
    const email = mailOf(c.b.email), pre = one('SELECT * FROM accounts WHERE email=?', email), okOld = await check(p, pre?.pass);
    const i = invited(c.b.token), mine = one('SELECT m.account, a.email FROM members m JOIN accounts a ON a.id=m.account WHERE m.team=? AND m.user=?', i.team, i.user); let id;
    if (mine) { // nowe hasło do istniejącego konta
      must(email === mine.email, 'To zaproszenie jest dla innego adresu e-mail', 403);
      must(okOld || teamsOf(mine.account).length === 1, 'To konto należy też do innej firmy. Podaj dotychczasowe hasło.', 403);
      id = mine.account; if (!okOld) { run('UPDATE accounts SET pass=? WHERE id=?', h, id); run('DELETE FROM sessions WHERE account=?', id); }
    } else {
      const acc = one('SELECT * FROM accounts WHERE email=?', email);
      must(!acc || okOld, 'Masz już konto na ten e-mail. Podaj hasło do niego.', 403);
      id = acc ? acc.id : Number(run('INSERT INTO accounts(email,pass) VALUES(?,?)', email, h).lastInsertRowid);
      must(!one('SELECT 1 FROM members WHERE account=? AND team=?', id, i.team), 'Ten e-mail jest już używany w tym zespole', 409);
      // pierwszy kierownik firmy dostaje od razu wszystkie przygotowane grafiki
      if (i.u.role === 'admin' && !one('SELECT 1 FROM members m JOIN teams t ON t.id=m.team WHERE t.client=?', i.team)) for (const t of all('SELECT id FROM teams WHERE client=? AND id<>?', i.team, i.team)) run('INSERT INTO members VALUES(?,?,?)', id, t.id, team.firstAdmin(t.id));
      run('INSERT INTO members VALUES(?,?,?)', id, i.team, i.user);
    }
    run('DELETE FROM invites WHERE token=?', i.token); login(c, id, i.team); poke(i.team);
  }],
  login: [0, async c => {
    const email = mailOf(c.b.email), k = ['l' + email + ip(c.rq), 'i' + ip(c.rq)]; throttle(k, 12); must(typeof c.b.password === 'string' && c.b.password.length <= 200, 'Podaj hasło');
    if (email === opMail() && await check(c.b.password, one("SELECT v FROM settings WHERE k='operator'")?.v)) { k.forEach(x => tries.delete(x)); opLogin(c); return { op: true }; }
    const a = one('SELECT * FROM accounts WHERE email=?', email); must(await check(c.b.password, a?.pass), 'Zły e-mail lub hasło', 401); k.forEach(x => tries.delete(x));
    const t = all('SELECT * FROM members WHERE account=?', a.id).find(m => team.activeUser(m.team, m.user)); must(t, 'To konto nie należy już do żadnego zespołu', 403); login(c, a.id, t.team);
  }],
  forgot: [0, c => { // odpowiedź jest zawsze taka sama, żeby nie zdradzać, kto ma konto
    const email = mailOf(c.b.email); throttle(['f' + ip(c.rq)]); throttle(['F' + email], 3); must(mailer && BASE, 'Ta strona nie wysyła jeszcze e-maili. O nowy link poproś kierownika.', 503);
    if (email === opMail() && one("SELECT 1 FROM settings WHERE k='operator'")) sendReset(email, 0);
    const a = one('SELECT id FROM accounts WHERE email=?', email); if (a && teamOf(a.id)) sendReset(email, a.id);
  }],
  resetInfo: [0, c => { throttle(['v' + ip(c.rq)], 60); return { op: !resetOf(c.b.token).account }; }],
  reset: [0, async c => {
    throttle(['a' + ip(c.rq)], 30); resetOf(c.b.token); const h = await hash(passOf(c.b.password)), { account: a } = resetOf(c.b.token); run('DELETE FROM resets WHERE account=?', a);
    if (!a) { run("UPDATE settings SET v=? WHERE k='operator'", h); run('DELETE FROM opsessions'); tries.delete('o' + ip(c.rq)); opLogin(c); return { op: true }; }
    run('UPDATE accounts SET pass=? WHERE id=?', h, a); run('DELETE FROM sessions WHERE account=?', a); login(c, a, teamOf(a));
  }],
  signup: [0, async c => {
    throttle(['s' + ip(c.rq)]); must(!signup() || (typeof c.b.code === 'string' && sha(c.b.code.trim()) === sha(signup())), 'Nieprawidłowy kod', 403);
    const firm = text(c.b.firm, 60, 'Podaj nazwę firmy'), name = text(c.b.name, 40, 'Podaj swoje imię'), email = mailOf(c.b.email), p = passOf(c.b.password), h = await hash(p);
    let a = one('SELECT * FROM accounts WHERE email=?', email); if (a) must(await check(p, a.pass), 'Masz już konto na ten e-mail. Podaj hasło do niego.', 403);
    const id = a ? a.id : Number(run('INSERT INTO accounts(email,pass) VALUES(?,?)', email, h).lastInsertRowid), t = newTeam(firm, 'Stanowisko', name, false);
    run('INSERT INTO members VALUES(?,?,?)', id, t.id, t.user); login(c, id, t.id);
  }],
  teamNew: [1, c => { // kolejny grafik tego samego kierownika, np. Lekarze
    admin(c.s); opened(c.s); must(teamsOf(c.s.account, c.s).length < 20, 'Masz już 20 grafików');
    const t = newTeam(text(c.b.name, 60, 'Podaj nazwę grafiku'), text(c.b.unit, 20, 'Podaj nazwę miejsca pracy'), team.activeUser(c.s.team, c.s.user || team.firstAdmin(c.s.team)).name, false, one('SELECT client FROM teams WHERE id=?', c.s.team).client, c.b.kind === 'doctors' ? 'doctors' : 'staff');
    const acc = c.s.op ? one('SELECT account FROM members WHERE team=? AND user=?', c.s.team, team.firstAdmin(c.s.team))?.account : c.s.account; if (acc) run('INSERT INTO members VALUES(?,?,?)', acc, t.id, t.user);
    if (c.s.op) run('UPDATE opsessions SET team=? WHERE token=?', t.id, c.s.op); else run('UPDATE sessions SET team=? WHERE token=?', t.id, c.s.token);
  }],
  logout: [1, c => { must(!c.s.op, 'Wyjdź najpierw do panelu administratora'); run('DELETE FROM sessions WHERE token=?', c.s.token); if (typeof c.b.endpoint === 'string') run('DELETE FROM push WHERE endpoint=? AND account=?', c.b.endpoint, c.s.account); c.res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; Max-Age=0'); }],
  switch: [1, c => { must(teamsOf(c.s.account, c.s).some(t => t.id === c.b.team), 'Nie należysz do tego zespołu', 403); if (c.s.op) return void run('UPDATE opsessions SET team=? WHERE token=?', c.b.team, c.s.op); run('UPDATE sessions SET team=? WHERE token=?', c.b.team, c.s.token); }],
  password: [1, async c => { must(!c.s.op, 'Tu nie zmienisz hasła administratora');
    throttle(['p' + c.s.account]); const a = one('SELECT * FROM accounts WHERE id=?', c.s.account); must(typeof c.b.old === 'string' && await check(c.b.old, a.pass), 'Obecne hasło się nie zgadza', 403);
    run('UPDATE accounts SET pass=? WHERE id=?', await hash(passOf(c.b.password)), a.id); run('DELETE FROM resets WHERE account=?', a.id); run('DELETE FROM sessions WHERE account=?', a.id); login(c, a.id, c.s.team);
  }],
  teamEdit: [1, c => { admin(c.s); opened(c.s); run('UPDATE teams SET name=?,unit=?,shared=? WHERE id=?', text(c.b.name, 60, 'Podaj nazwę'), text(c.b.unit, 20, 'Podaj nazwę miejsca pracy, np. Gabinet'), c.b.shared ? 1 : 0, c.s.team); }],
  invite: [1, c => { admin(c.s); opened(c.s); must(Number.isInteger(c.b.id) && team.activeUser(c.s.team, c.b.id), 'Nie ma takiej osoby', 404); return { token: invite(c.s.team, c.b.id) }; }],
  push: [1, c => { must(!c.s.op, 'Powiadomienia włączysz na koncie kierownika');
    const s = c.b.sub; let u; try { u = new URL(s.endpoint); } catch { must(0, 'Złe dane'); }
    must(u.protocol === 'https:' && !u.port && pushHost.test(u.hostname) && typeof s.keys?.p256dh === 'string' && typeof s.keys?.auth === 'string', 'Ta przeglądarka nie obsługuje powiadomień');
    run('INSERT OR REPLACE INTO push VALUES(?,?,?)', s.endpoint, c.s.account, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }));
  }],
  opState: [0, c => ({ setup: !one("SELECT 1 FROM settings WHERE k='operator'"), in: isOp(c.rq), email: isOp(c.rq) ? opMail() : '', today: today(), clients: isOp(c.rq) ? all('SELECT * FROM teams WHERE client=id ORDER BY name COLLATE NOCASE').map(t => {
    const own = all('SELECT id,name,seen FROM teams WHERE client=? ORDER BY id', t.id); let people = 0, accounts = 0; for (const x of own) { people += team.headcount(x.id); accounts += one('SELECT count(*) n FROM members WHERE team=?', x.id).n; }
    return { id: t.id, name: t.name, blocked: t.blocked, until: t.until, paused: paused(t.id), schedules: own.length, teams: own.map(x => ({ id: x.id, name: x.name })), people, accounts, seen: own.map(x => x.seen).sort().pop(), started: !!one('SELECT 1 FROM members WHERE team=?', t.id) };
  }) : [] })],
  opSetup: [0, async c => {
    throttle(['o' + ip(c.rq)]); must(opCode && typeof c.b.code === 'string' && sha(c.b.code) === sha(opCode), 'Ten link startowy już nie działa', 403);
    if (c.b.email) mailOf(c.b.email); const h = await hash(passOf(c.b.password)); must(run("INSERT OR IGNORE INTO settings VALUES('operator',?)", h).changes, 'Hasło jest już ustawione', 409); if (c.b.email) setMail(c.b.email); run("DELETE FROM settings WHERE k='opcode'"); opLogin(c);
  }],
  opLogin: [0, async c => {
    const k = ['o' + ip(c.rq)]; throttle(k); must(typeof c.b.password === 'string' && c.b.password.length <= 200 && await check(c.b.password, one("SELECT v FROM settings WHERE k='operator'")?.v), 'Złe hasło', 401); tries.delete(k[0]); opLogin(c);
  }],
  opLogout: [2, c => { run('DELETE FROM opsessions WHERE token=?', sha(opSid(c.rq))); c.res.setHeader('Set-Cookie', 'op=; Path=/api/; HttpOnly; Max-Age=0'); }],
  opEnter: [2, c => { must(Number.isInteger(c.b.team) && one('SELECT 1 FROM teams WHERE id=?', c.b.team), 'Nie ma takiego grafiku', 404); run('UPDATE opsessions SET team=? WHERE token=?', c.b.team, sha(opSid(c.rq))); }],
  opExit: [2, c => { run('UPDATE opsessions SET team=NULL WHERE token=?', sha(opSid(c.rq))); }],
  opPassword: [2, async c => {
    throttle(['o' + ip(c.rq)]); must(typeof c.b.old === 'string' && c.b.old.length <= 200 && await check(c.b.old, one("SELECT v FROM settings WHERE k='operator'")?.v), 'Obecne hasło się nie zgadza', 403);
    const h = c.b.password ? await hash(passOf(c.b.password)) : null; if (c.b.email) setMail(c.b.email); run('DELETE FROM resets WHERE account=0');
    if (h) { run("UPDATE settings SET v=? WHERE k='operator'", h); run('DELETE FROM opsessions'); opLogin(c); }
  }],
  opAccess: [2, c => { const t = clientOf(c.b.id); return { teams: all('SELECT id,name,kind FROM teams WHERE client=? ORDER BY id', t.id).map(x => { // kto ma dostęp do grafików firmy
    const m = Object.fromEntries(all('SELECT m.user, a.email FROM members m JOIN accounts a ON a.id=m.account WHERE m.team=?', x.id).map(r => [r.user, r.email])), i = Object.fromEntries(all('SELECT user, exp FROM invites WHERE team=? AND exp>?', x.id, Date.now()).map(r => [r.user, r.exp]));
    return { ...x, users: team.people(x.id).map(u => ({ ...u, email: m[u.id] || '', invited: i[u.id] || 0 })) };
  }) }; }],
  opInvite: [2, c => { const u = personOf(c.b); return { token: invite(c.b.team, u.id) }; }],
  opPerson: [2, c => {
    must(Number.isInteger(c.b.team), 'Złe dane'); const t = one('SELECT kind FROM teams WHERE id=?', c.b.team); must(t, 'Nie ma takiego grafiku', 404); const role = c.b.role === 'admin' ? 'admin' : 'user';
    const id = team.handle(c.b.team, 0, 'user', { name: c.b.name, title: c.b.title || '', color: '#5b2a5e', visit: 0, room: '', role, ...team.NEW[role === 'admin' ? 'admin' : t.kind] }).res; poke(c.b.team); return { token: invite(c.b.team, id) };
  }],
  opRole: [2, c => { const u = personOf(c.b); team.setRole(c.b.team, u.id, c.b.role); poke(c.b.team); }],
  opRevoke: [2, c => {
    const u = personOf(c.b), m = one('SELECT account FROM members WHERE team=? AND user=?', c.b.team, u.id); run('DELETE FROM invites WHERE team=? AND user=?', c.b.team, u.id);
    if (m) { run('DELETE FROM members WHERE team=? AND user=?', c.b.team, u.id); run('DELETE FROM sessions WHERE account=? AND team=?', m.account, c.b.team); if (!one('SELECT 1 FROM members WHERE account=?', m.account)) run('DELETE FROM push WHERE account=?', m.account); }
    team.note(c.b.team, `Odebrany dostęp: ${u.name}`); poke(c.b.team);
  }],
  opAdd: [2, c => { const t = newTeam(text(c.b.firm, 60, 'Podaj nazwę firmy'), text(c.b.unit, 20, 'Podaj nazwę miejsca pracy'), text(c.b.name, 40, 'Podaj imię kierownika'), false); run('UPDATE teams SET until=? WHERE id=?', untilOf(c.b.until), t.id); return { token: invite(t.id, t.user) }; }],
  opLink: [2, c => { const t = clientOf(c.b.id); must(!one('SELECT 1 FROM members WHERE team=?', t.id), 'Ta firma ma już konto. Nowy link wystawia jej kierownik.', 409); return { token: invite(t.id, team.firstAdmin(t.id)) }; }],
  opEdit: [2, c => { const t = clientOf(c.b.id); run('UPDATE teams SET blocked=?,until=? WHERE id=?', c.b.blocked ? 1 : 0, untilOf(c.b.until), t.id); for (const x of all('SELECT id FROM teams WHERE client=?', t.id)) poke(x.id); }],
  day: [1, c => { // własny grafik + grafiki tej samej firmy, które są udostępnione lub do których należy ta osoba
    opened(c.s); const me = one('SELECT client FROM teams WHERE id=?', c.s.team).client;
    return all('SELECT * FROM teams WHERE client=? ORDER BY id', me).flatMap(t => {
      const m = one('SELECT user FROM members WHERE team=? AND account=?', t.id, c.s.account), u = m && team.activeUser(t.id, m.user), adm = !c.b.as && (!!c.s.op || u?.role === 'admin');
      return t.id === c.s.team || t.shared || (u && !c.b.as) ? [{ id: t.id, name: t.name, unit: t.unit, shifts: team.dayOf(t.id, c.b.date, adm, t.id === c.s.team || adm) }] : [];
    });
  }],
  do: [1, c => {
    opened(c.s); if (!c.s.op) run('UPDATE teams SET seen=? WHERE id=? AND seen<>?', today(), c.s.team, today());
    must(typeof c.b.name === 'string', 'Złe dane'); const r = team.handle(c.s.team, c.s.user, c.b.name, c.b.b, c.b.view), t = c.s.team;
    if (c.b.name === 'userRemove') { run('DELETE FROM members WHERE team=? AND user=?', t, c.b.b.id); run('DELETE FROM invites WHERE team=? AND user=?', t, c.b.b.id); }
    if (r.wrote) { poke(t); deliver(t, r.alerts); }
    if (r.state?.me.role === 'admin') { const m = Object.fromEntries(all('SELECT m.user, a.email FROM members m JOIN accounts a ON a.id=m.account WHERE m.team=?', t).map(x => [x.user, x.email])); r.state.users = r.state.users.map(u => ({ ...u, email: m[u.id] || '' })); }
    return { res: r.res, state: r.state };
  }]
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const files = new Map(fs.readdirSync(PUB).map(f => ['/' + f, path.join(PUB, f)])); files.set('/', path.join(PUB, 'index.html'));
async function body(rq) { let n = 0; const a = []; for await (const x of rq) { n += x.length; must(n < 3e5, 'Za dużo danych', 413); a.push(x); } let o; try { o = JSON.parse(Buffer.concat(a).toString() || '{}'); } catch { } must(o && typeof o === 'object' && !Array.isArray(o), 'Złe dane'); return o; }

const server = http.createServer(async (rq, res) => {
  const H = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
  for (const k in H) res.setHeader(k, H[k]);
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o ?? {})); };
  try {
    const p = new URL(rq.url, 'http://x').pathname, f = files.get(p);
    if (rq.method === 'GET' && f) { res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': f.endsWith('.woff2') ? 'max-age=31536000' : 'no-cache' }); return fs.createReadStream(f).pipe(res); }
    if (rq.method === 'GET' && p === '/api/health') { one('SELECT 1 FROM teams LIMIT 1'); return json(200, { ok: true }); }
    if (rq.method === 'GET' && p === '/api/events') {
      const s = who(rq); must(s, 'Zaloguj się', 401); opened(s); res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); res.write(':ok\n\n');
      live.set(res, s.team); rq.on('close', () => live.delete(res)); return;
    }
    const n = p.startsWith('/api/') ? p.slice(5) : '', rt = rq.method === 'POST' && Object.hasOwn(routes, n) ? routes[n] : null; must(rt, 'Nie ma takiej strony', 404);
    must(rq.headers['x-grafik'] === '1', 'Odrzucone', 403); // obce strony nie mogą dodać tego nagłówka
    const b = await body(rq), s = who(rq); must(rt[0] !== 1 || s, 'Zaloguj się', 401); must(rt[0] !== 2 || isOp(rq), 'Zaloguj się do panelu administratora', 403);
    json(200, await rt[1]({ rq, res, b, s }));
  } catch (e) { if (!e.mine) console.error(e); if (!res.headersSent) json(e.mine ? e.code || 400 : 500, { error: e.mine ? e.message : 'Coś poszło nie tak po stronie serwera' }); else res.end(); }
});
setInterval(() => { for (const r of live.keys()) r.write(':\n\n'); }, 25000).unref();
function daily() { // kopia bazy raz dziennie, 14 ostatnich
  try {
    const dir = path.join(DATA, 'kopie'), f = path.join(dir, `grafik-${new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' })}.db`); fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(f)) db.prepare('VACUUM INTO ?').run(f);
    for (const x of fs.readdirSync(dir).filter(x => /^grafik-.*\.db$/.test(x)).sort().slice(0, -14)) fs.unlinkSync(path.join(dir, x));
    run('DELETE FROM sessions WHERE exp<?', Date.now()); run('DELETE FROM invites WHERE exp<?', Date.now()); run('DELETE FROM resets WHERE exp<?', Date.now()); run('DELETE FROM opsessions WHERE exp<?', Date.now());
  } catch (e) { console.error('Kopia bazy się nie udała:', e.message); }
}
daily(); setInterval(daily, 36e5).unref();
server.listen(PORT, () => console.log(`  Grafik działa na porcie ${PORT}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { db.close(); process.exit(0); });
