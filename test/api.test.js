'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createApp } = require('../lib/app');
const { seed } = require('../lib/seed');

let server;
let base;

test.before(async () => {
  const { handler, db } = createApp({ dbFile: null });
  seed(db);
  server = http.createServer(handler);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}

const company = { name: 'Testowa Firma', tier: 'Partner biznesowy', industry: 'Druk i reklama', city: 'Chorzów' };

test('rejestracja i logowanie przedsiębiorcy', async () => {
  const c = client();
  const r = await c('POST', '/api/register', {
    email: 'nowa@firma.pl', password: 'tajnehaslo', name: 'Jan Test', role: 'business', clubs: ['ruch', 'wisla'], company,
  });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.user.clubs, ['ruch', 'wisla']);
  assert.equal(r.body.user.passwordHash, undefined);
  const me = await c('GET', '/api/me');
  assert.equal(me.body.user.email, 'nowa@firma.pl');

  const dup = await client()('POST', '/api/register', {
    email: 'nowa@firma.pl', password: 'tajnehaslo', name: 'X Y', role: 'fan', clubs: ['ruch'],
  });
  assert.equal(dup.status, 409);

  const bad = await client()('POST', '/api/login', { email: 'nowa@firma.pl', password: 'zle-haslo' });
  assert.equal(bad.status, 401);
});

test('kibic widzi tylko oferty dla kibiców swojego klubu', async () => {
  const c = client();
  await c('POST', '/api/login', { email: 'kibic.ruch@demo.pl', password: 'demo1234' });
  const r = await c('GET', '/api/offers?audience=b2b&club=wisla');
  assert.equal(r.status, 200);
  assert.ok(r.body.length > 0);
  for (const o of r.body) {
    assert.equal(o.audience, 'fans');
    assert.ok(o.business.clubs.includes('ruch'));
  }
  const needs = await c('GET', '/api/needs');
  assert.equal(needs.status, 403);
  const add = await c('POST', '/api/offers', { audience: 'fans', title: 'Xyz', category: 'Inne', benefit: '-5%' });
  assert.equal(add.status, 403);
});

test('niezalogowany nie widzi ofert', async () => {
  const r = await client()('GET', '/api/offers');
  assert.equal(r.status, 401);
});

test('pełny przepływ wymiany: potrzeba -> propozycja -> akceptacja -> realizacja', async () => {
  const pizzeria = client();
  const drukarnia = client();
  await pizzeria('POST', '/api/login', { email: 'pizzeria@demo.pl', password: 'demo1234' });
  await drukarnia('POST', '/api/login', { email: 'drukarnia@demo.pl', password: 'demo1234' });

  const need = await pizzeria('POST', '/api/needs', {
    title: 'Wydruk 5000 ulotek', category: 'Druk i reklama', inReturn: 'Catering',
  });
  assert.equal(need.status, 201);

  const self = await pizzeria('POST', '/api/exchanges', { needId: need.body.id, proposal: 'Sam sobie' });
  assert.equal(self.status, 400);

  const x = await drukarnia('POST', '/api/exchanges', { needId: need.body.id, proposal: 'Wydrukuję za catering' });
  assert.equal(x.status, 201);
  assert.equal(x.body.status, 'pending');

  // nadawca nie może sam zaakceptować
  const wrong = await drukarnia('PATCH', `/api/exchanges/${x.body.id}`, { status: 'accepted' });
  assert.equal(wrong.status, 400);

  const acc = await pizzeria('PATCH', `/api/exchanges/${x.body.id}`, { status: 'accepted', reply: 'Super!' });
  assert.equal(acc.status, 200);
  assert.equal(acc.body.status, 'accepted');

  const done = await drukarnia('PATCH', `/api/exchanges/${x.body.id}`, { status: 'done' });
  assert.equal(done.body.status, 'done');

  const list = await pizzeria('GET', '/api/exchanges');
  assert.ok(list.body.some((e) => e.id === x.body.id && e.from.company.name.includes('Drukarnia')));

  // osoba trzecia nie widzi cudzej wymiany
  const other = client();
  await other('POST', '/api/login', { email: 'kancelaria@demo.pl', password: 'demo1234' });
  const peek = await other('PATCH', `/api/exchanges/${x.body.id}`, { status: 'done' });
  assert.equal(peek.status, 404);
});

test('nie można edytować cudzej oferty', async () => {
  const a = client();
  await a('POST', '/api/login', { email: 'palarnia@demo.pl', password: 'demo1234' });
  const b = client();
  await b('POST', '/api/login', { email: 'kancelaria@demo.pl', password: 'demo1234' });
  const o = await a('POST', '/api/offers', { audience: 'fans', title: 'Rabat', category: 'Inne', benefit: '-10%' });
  assert.equal(o.status, 201);
  const del = await b('DELETE', `/api/offers/${o.body.id}`);
  assert.equal(del.status, 403);
});

test('statystyki są publiczne', async () => {
  const r = await client()('GET', '/api/stats');
  assert.equal(r.status, 200);
  assert.equal(r.body.clubs.length, 2);
});

test('kibic Wisły widzi prawdziwych sponsorów klubu (bez kontaktu) i produkty z ceną', async () => {
  const c = client();
  await c('POST', '/api/login', { email: 'kibic.wisla@demo.pl', password: 'demo1234' });
  const list = await c('GET', '/api/businesses?club=wisla');
  const kpk = list.body.find((b) => b.company.name === 'Krakowska Palarnia Kawy');
  assert.ok(kpk, 'palarnia jest na liście sponsorów');
  assert.equal(kpk.unclaimed, true);
  assert.equal(kpk.email, null);
  assert.equal(list.body[0].company.tier, 'Sponsor strategiczny');
  const offers = await c('GET', '/api/offers?q=kawa');
  assert.ok(offers.body.some((o) => o.price === '89 zł'));
});

test('niezweryfikowany profil sponsora nie pozwala się zalogować, a link zakupu musi być http(s)', async () => {
  const r = await client()('POST', '/api/login', { email: null, password: '' });
  assert.equal(r.status, 401);
  const c = client();
  await c('POST', '/api/login', { email: 'palarnia@demo.pl', password: 'demo1234' });
  const bad = await c('POST', '/api/offers', { audience: 'fans', title: 'Kawa', category: 'Inne', benefit: 'x', buyUrl: 'javascript:alert(1)' });
  assert.equal(bad.status, 400);
  const ok = await c('POST', '/api/offers', { audience: 'fans', title: 'Kawa', category: 'Inne', benefit: 'x', buyUrl: 'https://example.com/kawa' });
  assert.equal(ok.status, 201);
});
