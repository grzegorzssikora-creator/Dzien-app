const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../db');
const { createApp } = require('../server');
const { seed } = require('../seed');

test('pełny przepływ: kibic, firma, zapotrzebowanie, wymiana', async () => {
  const db = openDb(':memory:');
  seed(db);
  const server = createApp(db).listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  const client = () => {
    let cookie = '';
    return async (path, method = 'GET', body) => {
      const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      return { status: r.status, data: await r.json() };
    };
  };
  try {
    const fan = client();
    assert.equal((await fan('/login', 'POST', { email: 'kibic.wisla@demo.pl', password: 'demo1234' })).status, 200);
    const fanOffers = (await fan('/offers?audience=fans&club=wisla')).data.offers;
    assert.ok(fanOffers.length > 0 && fanOffers.every((o) => o.for_fans && o.club === 'wisla'));
    assert.equal((await fan('/needs')).status, 403, 'kibic nie widzi giełdy zapotrzebowań');

    const a = client(); // software house (Ruch) potrzebuje ulotek
    await a('/login', 'POST', { email: 'it@demo.pl', password: 'demo1234' });
    const b = client(); // drukarnia (Ruch)
    await b('/login', 'POST', { email: 'drukarnia@demo.pl', password: 'demo1234' });

    const need = (await a('/needs', 'POST', { title: 'Ulotki 5000 szt.', category: 'Druk i reklama' })).data.need;
    const myOffer = (await b('/offers?mine=1')).data.offers[0];
    const prop = await b('/proposals', 'POST', { need_id: need.id, offered_offer_id: myOffer.id, message: 'Wydrukujemy!' });
    assert.equal(prop.status, 201);
    assert.equal(prop.data.proposal.to_email, null, 'kontakt ukryty przed akceptacją');
    assert.equal((await b(`/proposals/${prop.data.proposal.id}/status`, 'POST', { status: 'accepted' })).status, 400, 'nadawca nie akceptuje sam');
    const acc = await a(`/proposals/${prop.data.proposal.id}/status`, 'POST', { status: 'accepted' });
    assert.equal(acc.data.proposal.from_email, 'drukarnia@demo.pl');
    const needs = (await a('/needs?mine=1')).data.needs;
    assert.equal(needs.find((n) => n.id === need.id).status, 'closed');

    const reg = client();
    const r = await reg('/register', 'POST', { email: 'nowy@x.pl', password: 'haslo1234', name: 'Nowy', role: 'fan', club: 'ruch' });
    assert.equal(r.status, 201);
    assert.match(r.data.user.fan_code, /^RCH-/);
  } finally { server.close(); }
});
