// Klubowa Wymiana – serwer API + statyczny frontend
const express = require('express');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb, hashPassword, verifyPassword, newFanCode, CLUBS, CATEGORIES } = require('./db');

const SESSION_DAYS = 30;

function createApp(db) {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  // ---------- pomocnicze ----------
  const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
  const isClub = (c) => Object.hasOwn(CLUBS, c);

  function parseCookies(header = '') {
    return Object.fromEntries(
      header.split(';').map((p) => p.trim().split('=')).filter((p) => p[0])
        .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))])
    );
  }

  function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expires = Date.now() + SESSION_DAYS * 864e5;
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
    res.cookie('sid', token, { httpOnly: true, sameSite: 'lax', maxAge: SESSION_DAYS * 864e5 });
  }

  function publicUser(u) {
    if (!u) return null;
    const out = { id: u.id, email: u.email, name: u.name, role: u.role, club: u.club, fan_code: u.fan_code };
    if (u.role === 'business') {
      out.business = db.prepare('SELECT * FROM businesses WHERE user_id = ?').get(u.id) || null;
    }
    return out;
  }

  // sesja
  app.use((req, _res, next) => {
    const { sid } = parseCookies(req.headers.cookie);
    req.user = null;
    if (sid) {
      const row = db.prepare(
        'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?'
      ).get(sid, Date.now());
      if (row) { req.user = row; req.sid = sid; }
    }
    next();
  });

  const auth = (req, res, next) => (req.user ? next() : bad(res, 'Zaloguj się, aby kontynuować.', 401));
  const businessOnly = (req, res, next) =>
    req.user?.role === 'business' ? next() : bad(res, 'Ta funkcja jest dostępna tylko dla przedsiębiorców-sponsorów.', 403);

  // ---------- meta ----------
  app.get('/api/meta', (_req, res) => res.json({ clubs: Object.values(CLUBS), categories: CATEGORIES }));

  app.get('/api/stats', (req, res) => {
    const club = isClub(req.query.club) ? req.query.club : null;
    const w = club ? 'AND u.club = ?' : '';
    const p = club ? [club] : [];
    res.json({
      sponsors: db.prepare(`SELECT COUNT(*) c FROM users u WHERE role='business' ${w}`).get(...p).c,
      fans: db.prepare(`SELECT COUNT(*) c FROM users u WHERE role='fan' ${w}`).get(...p).c,
      offers: db.prepare(`SELECT COUNT(*) c FROM offers o JOIN users u ON u.id=o.business_id WHERE o.active=1 ${w}`).get(...p).c,
      openNeeds: db.prepare(`SELECT COUNT(*) c FROM needs n JOIN users u ON u.id=n.business_id WHERE n.status='open' ${w}`).get(...p).c,
      exchanges: db.prepare(`SELECT COUNT(*) c FROM proposals pr JOIN users u ON u.id=pr.from_id WHERE pr.status IN ('accepted','done') ${w}`).get(...p).c,
    });
  });

  // ---------- konto ----------
  app.post('/api/register', (req, res) => {
    const b = req.body || {};
    const email = str(b.email, 200).toLowerCase();
    const password = typeof b.password === 'string' ? b.password : '';
    const name = str(b.name, 120);
    const role = b.role === 'business' ? 'business' : b.role === 'fan' ? 'fan' : null;
    const club = b.club;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad(res, 'Podaj poprawny adres e-mail.');
    if (password.length < 8) return bad(res, 'Hasło musi mieć co najmniej 8 znaków.');
    if (!name) return bad(res, 'Podaj imię i nazwisko.');
    if (!role) return bad(res, 'Wybierz typ konta.');
    if (!isClub(club)) return bad(res, 'Wybierz klub, który wspierasz.');
    const company = str(b.company, 160);
    const industry = CATEGORIES.includes(b.industry) ? b.industry : 'Inne';
    if (role === 'business' && !company) return bad(res, 'Podaj nazwę firmy.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return bad(res, 'Konto z tym adresem e-mail już istnieje.', 409);

    const fanCode = newFanCode(club);
    const info = db.prepare(
      'INSERT INTO users (email, password_hash, name, role, club, fan_code) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(email, hashPassword(password), name, role, club, fanCode);
    const id = Number(info.lastInsertRowid);
    if (role === 'business') {
      db.prepare(
        'INSERT INTO businesses (user_id, company, industry, city, description, phone, website) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(id, company, industry, str(b.city, 80), str(b.description), str(b.phone, 40), str(b.website, 200));
    }
    startSession(res, id);
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
  });

  app.post('/api/login', (req, res) => {
    const email = str(req.body?.email, 200).toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(String(req.body?.password || ''), user.password_hash)) {
      return bad(res, 'Nieprawidłowy e-mail lub hasło.', 401);
    }
    startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  app.post('/api/logout', (req, res) => {
    if (req.sid) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sid);
    res.clearCookie('sid');
    res.json({ ok: true });
  });

  app.get('/api/me', (req, res) => res.json({ user: publicUser(req.user) }));

  app.put('/api/me/business', auth, businessOnly, (req, res) => {
    const b = req.body || {};
    const cur = db.prepare('SELECT * FROM businesses WHERE user_id = ?').get(req.user.id);
    const company = str(b.company, 160) || cur.company;
    db.prepare(
      'UPDATE businesses SET company=?, industry=?, city=?, description=?, phone=?, website=? WHERE user_id=?'
    ).run(
      company,
      CATEGORIES.includes(b.industry) ? b.industry : cur.industry,
      str(b.city, 80), str(b.description), str(b.phone, 40), str(b.website, 200),
      req.user.id
    );
    res.json({ user: publicUser(req.user) });
  });

  // ---------- firmy ----------
  app.get('/api/businesses', (req, res) => {
    const club = isClub(req.query.club) ? req.query.club : null;
    const rows = db.prepare(`
      SELECT u.id, u.club, b.company, b.industry, b.city, b.description, b.sponsor_level,
        (SELECT COUNT(*) FROM offers o WHERE o.business_id=u.id AND o.active=1) AS offer_count
      FROM users u JOIN businesses b ON b.user_id = u.id
      WHERE u.role='business' ${club ? 'AND u.club = ?' : ''}
      ORDER BY b.company COLLATE NOCASE`).all(...(club ? [club] : []));
    res.json({ businesses: rows });
  });

  app.get('/api/businesses/:id', (req, res) => {
    const row = db.prepare(`
      SELECT u.id, u.club, u.name AS contact_name, b.* FROM users u JOIN businesses b ON b.user_id=u.id
      WHERE u.id = ? AND u.role='business'`).get(Number(req.params.id));
    if (!row) return bad(res, 'Nie znaleziono firmy.', 404);
    // dane kontaktowe tylko dla zalogowanych
    if (!req.user) { row.phone = ''; row.contact_name = ''; }
    const offers = db.prepare('SELECT * FROM offers WHERE business_id=? AND active=1 ORDER BY created_at DESC').all(row.id);
    const needs = req.user?.role === 'business'
      ? db.prepare("SELECT * FROM needs WHERE business_id=? AND status='open' ORDER BY created_at DESC").all(row.id)
      : [];
    res.json({ business: row, offers, needs });
  });

  // ---------- oferty ----------
  const OFFER_SELECT = `
    SELECT o.*, u.club, b.company, b.city FROM offers o
    JOIN users u ON u.id=o.business_id JOIN businesses b ON b.user_id=u.id`;

  app.get('/api/offers', (req, res) => {
    const where = ['o.active = 1'];
    const params = [];
    if (isClub(req.query.club)) { where.push('u.club = ?'); params.push(req.query.club); }
    if (CATEGORIES.includes(req.query.category)) { where.push('o.category = ?'); params.push(req.query.category); }
    if (req.query.audience === 'fans') where.push('o.for_fans = 1');
    if (req.query.audience === 'business') where.push('o.for_business = 1');
    if (req.query.mine === '1' && req.user) {
      where.length = 0; where.push('o.business_id = ?'); params.length = 0; params.push(req.user.id);
    }
    const q = str(req.query.q, 100);
    if (q) {
      where.push('(o.title LIKE ? OR o.description LIKE ? OR b.company LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const rows = db.prepare(`${OFFER_SELECT} WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC, o.id DESC`).all(...params);
    res.json({ offers: rows });
  });

  function offerFields(b) {
    const title = str(b.title, 160);
    const category = CATEGORIES.includes(b.category) ? b.category : null;
    if (!title) return { error: 'Podaj tytuł oferty.' };
    if (!category) return { error: 'Wybierz kategorię.' };
    const forFans = b.for_fans ? 1 : 0;
    const forBusiness = b.for_business ? 1 : 0;
    if (!forFans && !forBusiness) return { error: 'Oferta musi być skierowana do kibiców lub do firm.' };
    return {
      title, category, description: str(b.description), fan_discount: str(b.fan_discount, 120),
      for_fans: forFans, for_business: forBusiness, active: b.active === false ? 0 : 1,
    };
  }

  app.post('/api/offers', auth, businessOnly, (req, res) => {
    const f = offerFields(req.body || {});
    if (f.error) return bad(res, f.error);
    const info = db.prepare(`INSERT INTO offers (business_id, title, description, category, for_fans, fan_discount, for_business, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(req.user.id, f.title, f.description, f.category, f.for_fans, f.fan_discount, f.for_business, f.active);
    res.status(201).json({ offer: db.prepare(`${OFFER_SELECT} WHERE o.id=?`).get(info.lastInsertRowid) });
  });

  function ownOr404(table, req, res) {
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(Number(req.params.id));
    if (!row || row.business_id !== req.user.id) { bad(res, 'Nie znaleziono.', 404); return null; }
    return row;
  }

  app.put('/api/offers/:id', auth, businessOnly, (req, res) => {
    if (!ownOr404('offers', req, res)) return;
    const f = offerFields(req.body || {});
    if (f.error) return bad(res, f.error);
    db.prepare(`UPDATE offers SET title=?, description=?, category=?, for_fans=?, fan_discount=?, for_business=?, active=? WHERE id=?`)
      .run(f.title, f.description, f.category, f.for_fans, f.fan_discount, f.for_business, f.active, Number(req.params.id));
    res.json({ offer: db.prepare(`${OFFER_SELECT} WHERE o.id=?`).get(Number(req.params.id)) });
  });

  app.delete('/api/offers/:id', auth, businessOnly, (req, res) => {
    if (!ownOr404('offers', req, res)) return;
    db.prepare('DELETE FROM offers WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------- potrzeby (np. „potrzebuję wydrukować ulotki”) ----------
  const NEED_SELECT = `
    SELECT n.*, u.club, b.company, b.city,
      (SELECT COUNT(*) FROM proposals p WHERE p.need_id = n.id) AS proposal_count
    FROM needs n JOIN users u ON u.id=n.business_id JOIN businesses b ON b.user_id=u.id`;

  app.get('/api/needs', auth, businessOnly, (req, res) => {
    const where = [];
    const params = [];
    if (req.query.mine === '1') { where.push('n.business_id = ?'); params.push(req.user.id); }
    else where.push("n.status = 'open'");
    if (isClub(req.query.club)) { where.push('u.club = ?'); params.push(req.query.club); }
    if (CATEGORIES.includes(req.query.category)) { where.push('n.category = ?'); params.push(req.query.category); }
    const q = str(req.query.q, 100);
    if (q) { where.push('(n.title LIKE ? OR n.description LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const rows = db.prepare(`${NEED_SELECT} WHERE ${where.join(' AND ')} ORDER BY n.created_at DESC, n.id DESC`).all(...params);
    res.json({ needs: rows });
  });

  app.post('/api/needs', auth, businessOnly, (req, res) => {
    const b = req.body || {};
    const title = str(b.title, 160);
    const category = CATEGORIES.includes(b.category) ? b.category : null;
    if (!title) return bad(res, 'Opisz krótko, czego potrzebujesz.');
    if (!category) return bad(res, 'Wybierz kategorię.');
    const info = db.prepare('INSERT INTO needs (business_id, title, description, category) VALUES (?, ?, ?, ?)')
      .run(req.user.id, title, str(b.description), category);
    res.status(201).json({ need: db.prepare(`${NEED_SELECT} WHERE n.id=?`).get(info.lastInsertRowid) });
  });

  app.put('/api/needs/:id', auth, businessOnly, (req, res) => {
    const need = ownOr404('needs', req, res);
    if (!need) return;
    const status = req.body?.status === 'closed' ? 'closed' : 'open';
    db.prepare('UPDATE needs SET status=? WHERE id=?').run(status, need.id);
    res.json({ need: db.prepare(`${NEED_SELECT} WHERE n.id=?`).get(need.id) });
  });

  app.delete('/api/needs/:id', auth, businessOnly, (req, res) => {
    if (!ownOr404('needs', req, res)) return;
    db.prepare('DELETE FROM needs WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------- propozycje wymiany / współpracy ----------
  const PROPOSAL_SELECT = `
    SELECT p.*, bf.company AS from_company, bt.company AS to_company,
      uf.club AS from_club, ut.club AS to_club,
      n.title AS need_title, wo.title AS wanted_offer_title, oo.title AS offered_offer_title,
      CASE WHEN p.status IN ('accepted','done') THEN uf.email END AS from_email,
      CASE WHEN p.status IN ('accepted','done') THEN bf.phone END AS from_phone,
      CASE WHEN p.status IN ('accepted','done') THEN ut.email END AS to_email,
      CASE WHEN p.status IN ('accepted','done') THEN bt.phone END AS to_phone
    FROM proposals p
    JOIN users uf ON uf.id=p.from_id JOIN businesses bf ON bf.user_id=p.from_id
    JOIN users ut ON ut.id=p.to_id JOIN businesses bt ON bt.user_id=p.to_id
    LEFT JOIN needs n ON n.id=p.need_id
    LEFT JOIN offers wo ON wo.id=p.wanted_offer_id
    LEFT JOIN offers oo ON oo.id=p.offered_offer_id`;

  app.get('/api/proposals', auth, businessOnly, (req, res) => {
    const incoming = db.prepare(`${PROPOSAL_SELECT} WHERE p.to_id=? ORDER BY p.updated_at DESC, p.id DESC`).all(req.user.id);
    const outgoing = db.prepare(`${PROPOSAL_SELECT} WHERE p.from_id=? ORDER BY p.updated_at DESC, p.id DESC`).all(req.user.id);
    res.json({ incoming, outgoing });
  });

  app.post('/api/proposals', auth, businessOnly, (req, res) => {
    const b = req.body || {};
    const message = str(b.message, 2000);
    if (!message) return bad(res, 'Napisz wiadomość do firmy.');
    let toId = null;
    let needId = null;
    let wantedId = null;
    if (b.need_id) {
      const need = db.prepare("SELECT * FROM needs WHERE id=? AND status='open'").get(Number(b.need_id));
      if (!need) return bad(res, 'To zapotrzebowanie jest już nieaktualne.', 404);
      toId = need.business_id; needId = need.id;
    } else if (b.wanted_offer_id) {
      const offer = db.prepare('SELECT * FROM offers WHERE id=? AND active=1 AND for_business=1').get(Number(b.wanted_offer_id));
      if (!offer) return bad(res, 'Ta oferta nie jest dostępna do wymiany.', 404);
      toId = offer.business_id; wantedId = offer.id;
    } else {
      return bad(res, 'Wskaż zapotrzebowanie lub ofertę.');
    }
    if (toId === req.user.id) return bad(res, 'Nie możesz wysłać propozycji do własnej firmy.');
    let offeredId = null;
    if (b.offered_offer_id) {
      const mine = db.prepare('SELECT * FROM offers WHERE id=? AND business_id=?').get(Number(b.offered_offer_id), req.user.id);
      if (!mine) return bad(res, 'Wybrana usługa w zamian nie należy do Twojej firmy.');
      offeredId = mine.id;
    }
    const info = db.prepare(`INSERT INTO proposals (from_id, to_id, need_id, wanted_offer_id, offered_offer_id, message)
      VALUES (?, ?, ?, ?, ?, ?)`).run(req.user.id, toId, needId, wantedId, offeredId, message);
    res.status(201).json({ proposal: db.prepare(`${PROPOSAL_SELECT} WHERE p.id=?`).get(info.lastInsertRowid) });
  });

  app.post('/api/proposals/:id/status', auth, businessOnly, (req, res) => {
    const p = db.prepare('SELECT * FROM proposals WHERE id=?').get(Number(req.params.id));
    if (!p || (p.to_id !== req.user.id && p.from_id !== req.user.id)) return bad(res, 'Nie znaleziono.', 404);
    const status = req.body?.status;
    const allowed =
      (p.to_id === req.user.id && p.status === 'pending' && ['accepted', 'rejected'].includes(status)) ||
      (p.status === 'accepted' && status === 'done');
    if (!allowed) return bad(res, 'Nie można zmienić statusu tej propozycji.');
    db.prepare("UPDATE proposals SET status=?, updated_at=datetime('now') WHERE id=?").run(status, p.id);
    if (status === 'accepted' && p.need_id) {
      db.prepare("UPDATE needs SET status='closed' WHERE id=?").run(p.need_id);
    }
    res.json({ proposal: db.prepare(`${PROPOSAL_SELECT} WHERE p.id=?`).get(p.id) });
  });

  // SPA fallback
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
  app.use('/api', (_req, res) => bad(res, 'Nie znaleziono.', 404));

  return app;
}

if (require.main === module) {
  const db = openDb();
  const userCount = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (userCount === 0 && process.env.NO_SEED !== '1') {
    require('./seed').seed(db);
    console.log('Załadowano dane demonstracyjne.');
  }
  const port = Number(process.env.PORT) || 3000;
  createApp(db).listen(port, () => console.log(`Klubowa Wymiana działa: http://localhost:${port}`));
}

module.exports = { createApp };
