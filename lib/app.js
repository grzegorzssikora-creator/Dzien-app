'use strict';
// Logika HTTP: API JSON + serwowanie plików statycznych z /public.
const fs = require('fs');
const path = require('path');
const DB = require('./db');
const { hashPassword, verifyPassword, newToken, parseCookies, SESSION_TTL_MS } = require('./auth');
const { CLUBS, TIERS, CATEGORIES, CLUB_IDS } = require('./config');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY = 100 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- walidacja ----------
function str(v, field, { min = 0, max = 500, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, `Pole „${field}” jest wymagane.`);
    return '';
  }
  if (typeof v !== 'string') throw new HttpError(400, `Pole „${field}” ma niepoprawny format.`);
  const s = v.trim();
  if (required && s.length < Math.max(min, 1)) throw new HttpError(400, `Pole „${field}” jest za krótkie.`);
  if (s.length > max) throw new HttpError(400, `Pole „${field}” jest za długie (max ${max} znaków).`);
  return s;
}

function clubList(v) {
  const arr = Array.isArray(v) ? v : [v];
  const clubs = [...new Set(arr.filter((c) => CLUB_IDS.includes(c)))];
  if (!clubs.length) throw new HttpError(400, 'Wybierz przynajmniej jeden klub.');
  return clubs;
}

function category(v) {
  if (!CATEGORIES.includes(v)) throw new HttpError(400, 'Wybierz poprawną kategorię.');
  return v;
}

function url(v, field) {
  const s = str(v, field, { max: 300, required: false });
  if (s && !/^https?:\/\/[^\s]+$/i.test(s)) throw new HttpError(400, `Pole „${field}” musi być adresem zaczynającym się od http:// lub https://.`);
  return s;
}

function readCompany(c = {}) {
  if (!TIERS.includes(c.tier)) throw new HttpError(400, 'Wybierz poziom sponsoringu.');
  return {
    name: str(c.name, 'Nazwa firmy', { min: 2, max: 120 }),
    tier: c.tier,
    industry: category(c.industry),
    city: str(c.city, 'Miasto', { max: 80, required: false }),
    description: str(c.description, 'Opis firmy', { max: 1000, required: false }),
    phone: str(c.phone, 'Telefon', { max: 40, required: false }),
    website: url(c.website, 'Strona www'),
  };
}

// ---------- prezentacja ----------
function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    clubs: u.clubs,
    company: u.company || null,
  };
}

// Dane kontaktowe firmy widoczne dla innych zalogowanych.
// Profile „unclaimed” to prawdziwi sponsorzy dodani na podstawie publicznych komunikatów klubu;
// nie mają konta ani ofert, dopóki firma sama się nie zarejestruje.
function businessCard(u) {
  if (!u) return null;
  return {
    id: u.id,
    contactName: u.unclaimed ? null : u.name,
    email: u.unclaimed ? null : u.email,
    clubs: u.clubs,
    company: u.company,
    unclaimed: !!u.unclaimed,
    source: u.source || null,
  };
}

function createApp({ dbFile = null, publicDir = PUBLIC_DIR } = {}) {
  const db = new DB(dbFile);
  const d = db.data;

  const userById = (id) => d.users.find((u) => u.id === id);

  function currentUser(req) {
    const token = parseCookies(req.headers.cookie).session;
    if (!token) return null;
    const s = d.sessions.find((x) => x.token === token);
    if (!s) return null;
    if (s.expiresAt < Date.now()) {
      d.sessions = d.sessions.filter((x) => x !== s);
      db.save();
      return null;
    }
    return userById(s.userId) || null;
  }

  function requireUser(req) {
    const u = currentUser(req);
    if (!u) throw new HttpError(401, 'Zaloguj się, aby kontynuować.');
    return u;
  }

  function requireBusiness(req) {
    const u = requireUser(req);
    if (u.role !== 'business') throw new HttpError(403, 'Ta funkcja jest dostępna tylko dla przedsiębiorców.');
    return u;
  }

  function startSession(res, user) {
    const token = newToken();
    d.sessions.push({ token, userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
    db.save();
    res.setHeader(
      'Set-Cookie',
      `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`
    );
  }

  function matchesQuery(q, ...fields) {
    if (!q) return true;
    const needle = q.toLowerCase();
    return fields.some((f) => (f || '').toLowerCase().includes(needle));
  }

  function offerView(o) {
    return { ...o, business: businessCard(userById(o.ownerId)) };
  }

  function needView(n) {
    return { ...n, business: businessCard(userById(n.ownerId)) };
  }

  function exchangeView(x) {
    return {
      ...x,
      from: businessCard(userById(x.fromId)),
      to: businessCard(userById(x.toId)),
      offer: x.offerId ? d.offers.find((o) => o.id === x.offerId) || null : null,
      need: x.needId ? d.needs.find((n) => n.id === x.needId) || null : null,
    };
  }

  // ---------- trasy API ----------
  const routes = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp(
      '^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$'
    );
    routes.push({ method, re, keys, handler });
  };

  route('GET', '/api/meta', () => ({ clubs: CLUBS, tiers: TIERS, categories: CATEGORIES }));

  route('GET', '/api/stats', () => {
    const businesses = d.users.filter((u) => u.role === 'business');
    return {
      clubs: CLUBS.map((c) => ({
        id: c.id,
        businesses: businesses.filter((b) => b.clubs.includes(c.id)).length,
        fans: d.users.filter((u) => u.role === 'fan' && u.clubs.includes(c.id)).length,
        fanOffers: d.offers.filter(
          (o) => o.active && o.audience === 'fans' && userById(o.ownerId)?.clubs.includes(c.id)
        ).length,
      })),
      b2bOffers: d.offers.filter((o) => o.active && o.audience === 'b2b').length,
      openNeeds: d.needs.filter((n) => n.open).length,
      completedExchanges: d.exchanges.filter((x) => x.status === 'done').length,
    };
  });

  // --- konto ---
  route('POST', '/api/register', ({ body, res }) => {
    const email = str(body.email, 'E-mail', { max: 120 }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Podaj poprawny adres e-mail.');
    if (d.users.some((u) => u.email === email)) throw new HttpError(409, 'Konto z tym adresem e-mail już istnieje.');
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) throw new HttpError(400, 'Hasło musi mieć co najmniej 8 znaków.');
    const role = body.role === 'business' ? 'business' : body.role === 'fan' ? 'fan' : null;
    if (!role) throw new HttpError(400, 'Wybierz typ konta: kibic lub przedsiębiorca.');
    const clubs = clubList(body.clubs);
    if (role === 'fan' && clubs.length > 1) throw new HttpError(400, 'Kibic wybiera jeden klub.');

    const { salt, hash } = hashPassword(password);
    const user = {
      id: DB.id(),
      email,
      name: str(body.name, 'Imię i nazwisko', { min: 2, max: 80 }),
      role,
      clubs,
      company: role === 'business' ? readCompany(body.company) : null,
      salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    d.users.push(user);
    startSession(res, user);
    return { status: 201, body: { user: publicUser(user) } };
  });

  route('POST', '/api/login', ({ body, res }) => {
    const email = String(body.email || '').trim().toLowerCase();
    const user = d.users.find((u) => u.email === email);
    if (!user || user.unclaimed || !verifyPassword(String(body.password || ''), user.salt, user.passwordHash)) {
      throw new HttpError(401, 'Nieprawidłowy e-mail lub hasło.');
    }
    startSession(res, user);
    return { user: publicUser(user) };
  });

  route('POST', '/api/logout', ({ req, res }) => {
    const token = parseCookies(req.headers.cookie).session;
    d.sessions = d.sessions.filter((s) => s.token !== token);
    db.save();
    res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return { ok: true };
  });

  route('GET', '/api/me', ({ req }) => ({ user: publicUser(currentUser(req)) }));

  route('PUT', '/api/me', ({ req, body }) => {
    const u = requireUser(req);
    if (body.name !== undefined) u.name = str(body.name, 'Imię i nazwisko', { min: 2, max: 80 });
    if (body.clubs !== undefined) {
      const clubs = clubList(body.clubs);
      if (u.role === 'fan' && clubs.length > 1) throw new HttpError(400, 'Kibic wybiera jeden klub.');
      u.clubs = clubs;
    }
    if (u.role === 'business' && body.company !== undefined) u.company = readCompany(body.company);
    db.save();
    return { user: publicUser(u) };
  });

  // --- katalog firm ---
  route('GET', '/api/businesses', ({ req, query }) => {
    requireUser(req);
    return d.users
      .filter((u) => u.role === 'business')
      .filter((u) => !query.club || u.clubs.includes(query.club))
      .filter((u) => !query.category || u.company.industry === query.category)
      .filter((u) => matchesQuery(query.q, u.company.name, u.company.description, u.company.city, u.company.industry))
      .sort((a, b) => TIERS.indexOf(a.company.tier) - TIERS.indexOf(b.company.tier) || !!a.unclaimed - !!b.unclaimed)
      .map((u) => ({
        ...businessCard(u),
        offers: d.offers.filter((o) => o.ownerId === u.id && o.active).length,
      }));
  });

  // --- oferty ---
  // audience: 'b2b' (wymiana między firmami) lub 'fans' (zniżki dla kibiców)
  route('GET', '/api/offers', ({ req, query }) => {
    const u = requireUser(req);
    let audience = query.audience;
    if (u.role === 'fan') audience = 'fans'; // kibic widzi wyłącznie oferty dla kibiców
    let club = query.club;
    if (u.role === 'fan') club = u.clubs[0]; // ...swojego klubu
    return d.offers
      .filter((o) => o.active || o.ownerId === u.id)
      .filter((o) => !audience || o.audience === audience)
      .filter((o) => !query.mine || o.ownerId === u.id)
      .filter((o) => !club || userById(o.ownerId)?.clubs.includes(club))
      .filter((o) => !query.category || o.category === query.category)
      .filter((o) => matchesQuery(query.q, o.title, o.description, userById(o.ownerId)?.company?.name))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(offerView);
  });

  function readOffer(body) {
    const audience = body.audience === 'fans' ? 'fans' : body.audience === 'b2b' ? 'b2b' : null;
    if (!audience) throw new HttpError(400, 'Wybierz, dla kogo jest oferta.');
    return {
      audience,
      title: str(body.title, 'Tytuł', { min: 3, max: 120 }),
      description: str(body.description, 'Opis', { max: 1500, required: false }),
      category: category(body.category),
      benefit: str(body.benefit, audience === 'fans' ? 'Zniżka / korzyść' : 'Warunki', {
        max: 200,
        required: audience === 'fans',
      }),
      code: str(body.code, 'Kod rabatowy', { max: 40, required: false }),
      price: str(body.price, 'Cena', { max: 60, required: false }),
      buyUrl: url(body.buyUrl, 'Link do zakupu'),
    };
  }

  route('POST', '/api/offers', ({ req, body }) => {
    const u = requireBusiness(req);
    const offer = {
      id: DB.id(),
      ownerId: u.id,
      ...readOffer(body),
      active: true,
      createdAt: new Date().toISOString(),
    };
    d.offers.push(offer);
    db.save();
    return { status: 201, body: offerView(offer) };
  });

  function ownOffer(req, id) {
    const u = requireBusiness(req);
    const o = d.offers.find((x) => x.id === id);
    if (!o) throw new HttpError(404, 'Nie znaleziono oferty.');
    if (o.ownerId !== u.id) throw new HttpError(403, 'To nie jest Twoja oferta.');
    return o;
  }

  route('PUT', '/api/offers/:id', ({ req, body, params }) => {
    const o = ownOffer(req, params.id);
    Object.assign(o, readOffer({ ...o, ...body }));
    if (typeof body.active === 'boolean') o.active = body.active;
    db.save();
    return offerView(o);
  });

  route('DELETE', '/api/offers/:id', ({ req, params }) => {
    const o = ownOffer(req, params.id);
    d.offers = d.offers.filter((x) => x !== o);
    db.save();
    return { ok: true };
  });

  // --- potrzeby (np. „potrzebuję wydrukować 5000 ulotek”) ---
  route('GET', '/api/needs', ({ req, query }) => {
    const u = requireBusiness(req);
    return d.needs
      .filter((n) => n.open || n.ownerId === u.id)
      .filter((n) => !query.mine || n.ownerId === u.id)
      .filter((n) => !query.club || userById(n.ownerId)?.clubs.includes(query.club))
      .filter((n) => !query.category || n.category === query.category)
      .filter((n) => matchesQuery(query.q, n.title, n.description))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(needView);
  });

  route('POST', '/api/needs', ({ req, body }) => {
    const u = requireBusiness(req);
    const need = {
      id: DB.id(),
      ownerId: u.id,
      title: str(body.title, 'Tytuł', { min: 3, max: 120 }),
      description: str(body.description, 'Opis', { max: 1500, required: false }),
      category: category(body.category),
      inReturn: str(body.inReturn, 'Co oferujesz w zamian', { max: 300, required: false }),
      open: true,
      createdAt: new Date().toISOString(),
    };
    d.needs.push(need);
    db.save();
    return { status: 201, body: needView(need) };
  });

  route('PATCH', '/api/needs/:id', ({ req, body, params }) => {
    const u = requireBusiness(req);
    const n = d.needs.find((x) => x.id === params.id);
    if (!n) throw new HttpError(404, 'Nie znaleziono potrzeby.');
    if (n.ownerId !== u.id) throw new HttpError(403, 'To nie jest Twoje ogłoszenie.');
    if (typeof body.open === 'boolean') n.open = body.open;
    db.save();
    return needView(n);
  });

  route('DELETE', '/api/needs/:id', ({ req, params }) => {
    const u = requireBusiness(req);
    const n = d.needs.find((x) => x.id === params.id);
    if (!n) throw new HttpError(404, 'Nie znaleziono potrzeby.');
    if (n.ownerId !== u.id) throw new HttpError(403, 'To nie jest Twoje ogłoszenie.');
    d.needs = d.needs.filter((x) => x !== n);
    db.save();
    return { ok: true };
  });

  // --- propozycje wymiany między firmami ---
  route('GET', '/api/exchanges', ({ req }) => {
    const u = requireBusiness(req);
    return d.exchanges
      .filter((x) => x.fromId === u.id || x.toId === u.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(exchangeView);
  });

  route('POST', '/api/exchanges', ({ req, body }) => {
    const u = requireBusiness(req);
    let toId;
    let offerId = null;
    let needId = null;
    if (body.offerId) {
      const o = d.offers.find((x) => x.id === body.offerId && x.active && x.audience === 'b2b');
      if (!o) throw new HttpError(404, 'Oferta nie istnieje lub jest nieaktywna.');
      toId = o.ownerId;
      offerId = o.id;
    } else if (body.needId) {
      const n = d.needs.find((x) => x.id === body.needId && x.open);
      if (!n) throw new HttpError(404, 'Ogłoszenie nie istnieje lub zostało zamknięte.');
      toId = n.ownerId;
      needId = n.id;
    } else {
      throw new HttpError(400, 'Wskaż ofertę lub potrzebę, której dotyczy propozycja.');
    }
    if (toId === u.id) throw new HttpError(400, 'Nie możesz wysłać propozycji samemu sobie.');
    const dup = d.exchanges.find(
      (x) => x.fromId === u.id && x.status === 'pending' && x.offerId === offerId && x.needId === needId
    );
    if (dup) throw new HttpError(409, 'Masz już oczekującą propozycję w tej sprawie.');
    const now = new Date().toISOString();
    const x = {
      id: DB.id(),
      fromId: u.id,
      toId,
      offerId,
      needId,
      proposal: str(body.proposal, 'Co proponujesz', { min: 3, max: 1000 }),
      reply: '',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    d.exchanges.push(x);
    db.save();
    return { status: 201, body: exchangeView(x) };
  });

  // Przejścia statusów: pending -> accepted|rejected (odbiorca), pending -> cancelled (nadawca),
  // accepted -> done (dowolna strona).
  route('PATCH', '/api/exchanges/:id', ({ req, body, params }) => {
    const u = requireBusiness(req);
    const x = d.exchanges.find((e) => e.id === params.id);
    if (!x || (x.fromId !== u.id && x.toId !== u.id)) throw new HttpError(404, 'Nie znaleziono propozycji.');
    const next = body.status;
    const allowed =
      (x.status === 'pending' && ['accepted', 'rejected'].includes(next) && x.toId === u.id) ||
      (x.status === 'pending' && next === 'cancelled' && x.fromId === u.id) ||
      (x.status === 'accepted' && next === 'done');
    if (!allowed) throw new HttpError(400, 'Ta zmiana statusu nie jest możliwa.');
    x.status = next;
    if (body.reply !== undefined) x.reply = str(body.reply, 'Odpowiedź', { max: 1000, required: false });
    x.updatedAt = new Date().toISOString();
    db.save();
    return exchangeView(x);
  });

  // ---------- obsługa żądań ----------
  function send(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) {
          reject(new HttpError(413, 'Zbyt duże żądanie.'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(parsed && typeof parsed === 'object' ? parsed : {});
        } catch {
          reject(new HttpError(400, 'Niepoprawny JSON.'));
        }
      });
      req.on('error', reject);
    });
  }

  function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel === '/' || !path.extname(rel)) rel = '/index.html'; // SPA
    const file = path.normalize(path.join(publicDir, rel));
    if (!file.startsWith(publicDir + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Nie znaleziono');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  }

  async function handler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Metoda niedozwolona' });
      return serveStatic(req, res, url.pathname);
    }
    try {
      // Ochrona CSRF: żądania zmieniające dane muszą być JSON-em z tego samego źródła.
      if (req.method !== 'GET') {
        const ct = req.headers['content-type'] || '';
        if (req.headers['content-length'] !== '0' && req.headers['content-length'] && !ct.includes('application/json')) {
          throw new HttpError(415, 'Wymagany Content-Type: application/json.');
        }
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'Niedozwolone źródło żądania.');
      }
      let match = null;
      let methodMismatch = false;
      for (const r of routes) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        if (r.method !== req.method) {
          methodMismatch = true;
          continue;
        }
        const params = {};
        r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        match = { r, params };
        break;
      }
      if (!match) throw new HttpError(methodMismatch ? 405 : 404, 'Nie znaleziono.');
      const body = req.method === 'GET' ? {} : await readBody(req);
      const query = Object.fromEntries(url.searchParams);
      const out = await match.r.handler({ req, res, body, query, params: match.params });
      if (out && out.status && out.body !== undefined) {
        db.save();
        return send(res, out.status, out.body);
      }
      send(res, 200, out);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: 'Błąd serwera.' });
    }
  }

  return { handler, db };
}

module.exports = { createApp };
