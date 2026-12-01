'use strict';
// Klubowa Sieć Biznesu — frontend (vanilla JS, bez zależności).

const state = { user: null, meta: { clubs: [], tiers: [], categories: [] } };
const $app = document.getElementById('app');
const $nav = document.getElementById('nav');

// ---------- narzędzia ----------
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Wystąpił błąd.');
  return data;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 2800);
}

const modal = {
  el: document.getElementById('modal'),
  body: document.getElementById('modal-body'),
  open(html) {
    this.body.innerHTML = html;
    this.el.classList.remove('hidden');
    const first = this.body.querySelector('input, textarea, select');
    if (first) first.focus();
  },
  close() {
    this.el.classList.add('hidden');
    this.body.innerHTML = '';
  },
};
modal.el.addEventListener('click', (e) => {
  if (e.target === modal.el || e.target.classList.contains('modal-close')) modal.close();
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && modal.close());

const clubName = (id) => state.meta.clubs.find((c) => c.id === id)?.name || id;
const clubBadges = (ids = []) => ids.map((id) => `<span class="club ${esc(id)}">${esc(clubName(id))}</span>`).join('');
const catOptions = (selected = '', any = false) =>
  (any ? '<option value="">Wszystkie kategorie</option>' : '') +
  state.meta.categories.map((c) => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
const clubOptions = (selected = '', any = true) =>
  (any ? '<option value="">Wszystkie kluby</option>' : '') +
  state.meta.clubs.map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const fmtDate = (iso) => new Date(iso).toLocaleDateString('pl-PL');
const formData = (form) => Object.fromEntries(new FormData(form));

const tierBadge = (tier) => (tier ? `<span class="tier">${esc(tier)}</span>` : '');
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

function contactBlock(b) {
  if (!b) return '';
  const c = b.company || {};
  if (b.unclaimed) {
    return `<div class="contact unclaimed">
      Ta firma jeszcze nie dołączyła do platformy, więc nie ma tu jej ofert.
      Profil powstał na podstawie publicznych informacji o sponsorach klubu.
      ${safeUrl(b.source) ? `<br><a href="${esc(b.source)}" target="_blank" rel="noopener noreferrer">Źródło</a>` : ''}
    </div>`;
  }
  return `<div class="contact">
    <b>${esc(c.name)}</b>${c.city ? ' · ' + esc(c.city) : ''}<br>
    ${esc(b.contactName)} · <a href="mailto:${esc(b.email)}">${esc(b.email)}</a>
    ${c.phone ? ` · <a href="tel:${esc(c.phone.replace(/\s/g, ''))}">${esc(c.phone)}</a>` : ''}
    ${c.website && /^https?:\/\//i.test(c.website) ? `<br><a href="${esc(c.website)}" target="_blank" rel="noopener noreferrer">${esc(c.website)}</a>` : ''}
  </div>`;
}

function bindForm(form, handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.error');
    const btn = form.querySelector('button[type=submit]');
    if (err) err.textContent = '';
    btn && (btn.disabled = true);
    try {
      await handler(formData(form), form);
    } catch (ex) {
      if (err) err.textContent = ex.message;
      else toast(ex.message);
    } finally {
      btn && (btn.disabled = false);
    }
  });
}

// ---------- nawigacja ----------
function renderNav() {
  const u = state.user;
  const route = location.hash || '#/';
  const link = (href, label) => `<a href="${href}" class="${route.startsWith(href) && href !== '#/' ? 'active' : route === href ? 'active' : ''}">${label}</a>`;
  if (!u) {
    $nav.innerHTML = link('#/', 'Start') + link('#/logowanie', 'Zaloguj') + link('#/rejestracja', 'Dołącz');
    return;
  }
  let html = '';
  if (u.role === 'fan') {
    html += link('#/oferty', 'Kup u sponsorów') + link('#/firmy', 'Sponsorzy klubu');
  } else {
    html +=
      link('#/gielda', 'Giełda sponsorów') +
      link('#/potrzeby', 'Potrzeby') +
      link('#/wymiany', 'Moje wymiany') +
      link('#/moje', 'Moje ogłoszenia') +
      link('#/firmy', 'Sponsorzy') +
      link('#/oferty', 'Dla kibiców');
  }
  html += link('#/profil', 'Profil') + `<button id="logout">Wyloguj</button>`;
  $nav.innerHTML = html;
  document.getElementById('logout').onclick = async () => {
    await api('POST', '/api/logout');
    state.user = null;
    location.hash = '#/';
    toast('Wylogowano.');
  };
}

const routes = {
  '#/': viewHome,
  '#/logowanie': viewLogin,
  '#/rejestracja': viewRegister,
  '#/oferty': viewFanOffers,
  '#/firmy': viewBusinesses,
  '#/gielda': viewMarket,
  '#/potrzeby': viewNeeds,
  '#/wymiany': viewExchanges,
  '#/moje': viewMine,
  '#/profil': viewProfile,
};
const PUBLIC_ROUTES = ['#/', '#/logowanie', '#/rejestracja'];
const BUSINESS_ROUTES = ['#/gielda', '#/potrzeby', '#/wymiany', '#/moje'];

async function router() {
  let route = (location.hash || '#/').split('?')[0];
  if (!routes[route]) route = '#/';
  if (!state.user && !PUBLIC_ROUTES.includes(route)) route = '#/logowanie';
  if (state.user && PUBLIC_ROUTES.includes(route)) route = state.user.role === 'fan' ? '#/oferty' : '#/gielda';
  if (state.user?.role === 'fan' && BUSINESS_ROUTES.includes(route)) route = '#/oferty';
  if (location.hash.split('?')[0] !== route) {
    location.hash = route;
    return;
  }
  modal.close();
  renderNav();
  try {
    await routes[route]();
  } catch (e) {
    $app.innerHTML = `<div class="card error">${esc(e.message)}</div>`;
  }
}

// ---------- widoki publiczne ----------
async function viewHome() {
  const s = await api('GET', '/api/stats');
  $app.innerHTML = `
  <section class="hero">
    <div>
      <h1>Kupuj u tych, którzy sponsorują Twój klub</h1>
      <p>Wisłę Kraków sponsoruje m.in. krakowska palarnia kawy, ale większość kibiców o tym nie wie.
      Tutaj kibic po zalogowaniu widzi <b>wszystkich sponsorów swojego klubu</b> i ich produkty, a firmy-sponsorzy
      <b>handlują i wymieniają się usługami między sobą</b>. Palarnia dostarcza kawę do biura innego sponsora, a drukarnia drukuje ulotki pizzerii.</p>
      <div class="stats">
        ${s.clubs.map((c) => `<div class="stat ${esc(c.id)}"><span class="small muted">${esc(clubName(c.id))}</span>
          <b>${c.businesses}</b><span class="small">sponsorów · ${c.fanOffers} produktów dla kibiców</span></div>`).join('')}
        <div class="stat"><span class="small muted">Między sponsorami</span><b>${s.b2bOffers}</b><span class="small">ofert sponsor–sponsor · ${s.openNeeds} potrzeb</span></div>
        <div class="stat"><span class="small muted">Zrealizowane</span><b>${s.completedExchanges}</b><span class="small">wymian między firmami</span></div>
      </div>
      <p><a class="btn" href="#/rejestracja">Dołącz za darmo</a> <a class="btn secondary" href="#/logowanie">Mam konto</a></p>
    </div>
    <div class="card">
      <h2 style="margin-top:0">Jak to działa?</h2>
      <b>Dla przedsiębiorców</b>
      <ol class="steps">
        <li>Załóż profil firmy i zaznacz, który klub sponsorujesz.</li>
        <li>Dodaj produkty dla kibiców, z ceną, zniżką i linkiem do sklepu.</li>
        <li>Dodaj ofertę dla innych sponsorów, np. <i>kawa do biura</i>, za barter lub z rabatem.</li>
        <li>Potrzebujesz czegoś, np. <i>wydrukować ulotki</i>? Dodaj ogłoszenie, a inni sponsorzy zaproponują wymianę.</li>
      </ol>
      <b>Dla kibiców</b>
      <ol class="steps">
        <li>Zarejestruj się jako kibic swojego klubu.</li>
        <li>Zobacz, kto sponsoruje klub i co możesz u tych firm kupić.</li>
        <li>Kupuj u sponsorów, często ze zniżką dla kibiców.</li>
      </ol>
      <p class="small muted">Konta demo (hasło <code>demo1234</code>): kibic.wisla@demo.pl, palarnia@demo.pl, kancelaria@demo.pl</p>
    </div>
  </section>`;
}

function viewLogin() {
  $app.innerHTML = `
  <div class="card" style="max-width:420px;margin:2rem auto">
    <h1>Logowanie</h1>
    <form id="f">
      <label>E-mail <input name="email" type="email" required autocomplete="email"></label>
      <label>Hasło <input name="password" type="password" required autocomplete="current-password"></label>
      <div class="error"></div>
      <button type="submit">Zaloguj</button>
      <p class="small muted">Nie masz konta? <a href="#/rejestracja">Dołącz</a></p>
    </form>
  </div>`;
  bindForm(document.getElementById('f'), async (data) => {
    const { user } = await api('POST', '/api/login', data);
    state.user = user;
    toast(`Witaj, ${user.name}!`);
    router();
  });
}

function companyFields(c = {}) {
  return `
    <label>Nazwa firmy <input name="company.name" required value="${esc(c.name)}"></label>
    <label>Poziom sponsoringu <select name="company.tier">${state.meta.tiers.map((t) => `<option ${t === c.tier ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
    <div class="row">
      <label>Branża <select name="company.industry">${catOptions(c.industry)}</select></label>
      <label>Miasto <input name="company.city" value="${esc(c.city)}"></label>
    </div>
    <label>Opis działalności <textarea name="company.description">${esc(c.description)}</textarea></label>
    <div class="row">
      <label>Telefon <input name="company.phone" value="${esc(c.phone)}"></label>
      <label>Strona www <input name="company.website" placeholder="https://" value="${esc(c.website)}"></label>
    </div>`;
}

function splitCompany(data) {
  const out = { company: {} };
  for (const [k, v] of Object.entries(data)) {
    if (k.startsWith('company.')) out.company[k.slice(8)] = v;
    else out[k] = v;
  }
  return out;
}

function viewRegister() {
  $app.innerHTML = `
  <div class="card" style="max-width:620px;margin:1rem auto">
    <h1>Dołącz do sieci</h1>
    <form id="f">
      <div>
        <b>Kim jesteś?</b>
        <div class="choice">
          <label><input type="radio" name="role" value="fan" checked> Kibic</label>
          <label><input type="radio" name="role" value="business"> Firma sponsorująca / partner klubu</label>
        </div>
      </div>
      <div>
        <b id="clubs-label">Twój klub</b>
        <div class="choice" id="clubs"></div>
      </div>
      <div class="row">
        <label>Imię i nazwisko <input name="name" required autocomplete="name"></label>
        <label>E-mail <input name="email" type="email" required autocomplete="email"></label>
      </div>
      <label>Hasło (min. 8 znaków) <input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <div id="company" class="hidden" style="display:grid;gap:.7rem">
        <h2 style="margin:.5rem 0 0">Dane firmy</h2>
        ${companyFields()}
      </div>
      <div class="error"></div>
      <button type="submit">Załóż konto</button>
    </form>
  </div>`;
  const form = document.getElementById('f');
  const renderClubs = () => {
    const business = form.role.value === 'business';
    document.getElementById('clubs-label').textContent = business ? 'Które kluby sponsorujesz?' : 'Twój klub';
    document.getElementById('clubs').innerHTML = state.meta.clubs
      .map((c, i) => `<label><input type="${business ? 'checkbox' : 'radio'}" name="clubs" value="${esc(c.id)}" ${i === 0 ? 'checked' : ''}> ${esc(c.name)}</label>`)
      .join('');
    document.getElementById('company').classList.toggle('hidden', !business);
    form.querySelectorAll('#company [required]').forEach((i) => (i.disabled = !business));
  };
  form.querySelectorAll('input[name=role]').forEach((r) => r.addEventListener('change', renderClubs));
  renderClubs();
  bindForm(form, async () => {
    const fd = new FormData(form);
    const body = splitCompany(Object.fromEntries(fd));
    body.clubs = fd.getAll('clubs');
    if (body.role !== 'business') delete body.company;
    const { user } = await api('POST', '/api/register', body);
    state.user = user;
    toast('Konto utworzone. Witaj w sieci!');
    router();
  });
}

// ---------- kibic ----------
function offerCard(o, { mine = false } = {}) {
  const fan = o.audience === 'fans';
  const canPropose = !mine && !fan && state.user.role === 'business' && o.ownerId !== state.user.id;
  return `<div class="card item">
    <div>${clubBadges(o.business?.clubs)}${tierBadge(o.business?.company?.tier)}<span class="tag">${esc(o.category)}</span>${!o.active ? '<span class="tag">nieaktywna</span>' : ''}</div>
    <h3>${esc(o.title)}</h3>
    ${o.description ? `<div class="small">${esc(o.description)}</div>` : ''}
    ${o.price ? `<div class="price">${esc(o.price)}</div>` : ''}
    ${o.benefit ? `<div class="benefit">${esc(o.benefit)}</div>` : ''}
    ${fan && o.code ? `<div class="small">Kod: <span class="code">${esc(o.code)}</span></div>` : ''}
    ${mine ? '' : contactBlock(o.business)}
    <div class="actions">
      ${!mine && safeUrl(o.buyUrl) ? `<a class="btn" href="${esc(o.buyUrl)}" target="_blank" rel="noopener noreferrer">${fan ? 'Kup u sponsora' : 'Zamów'}</a>` : ''}
      ${canPropose ? `<button data-propose-offer="${esc(o.id)}">Zaproponuj wymianę</button>` : ''}
      ${mine ? `<button class="secondary" data-toggle-offer="${esc(o.id)}" data-active="${o.active}">${o.active ? 'Wstrzymaj' : 'Aktywuj'}</button>
               <button class="danger" data-delete-offer="${esc(o.id)}">Usuń</button>` : ''}
    </div>
  </div>`;
}

async function viewFanOffers() {
  const u = state.user;
  const isFan = u.role === 'fan';
  $app.innerHTML = `
    <h1>${isFan ? `Kup u sponsorów: ${esc(clubName(u.clubs[0]))}` : 'Produkty sponsorów dla kibiców'}</h1>
    <p class="muted">${isFan
      ? 'Produkty i usługi od firm, które sponsorują Twój klub. Kupując u nich, wspierasz tych, którzy wspierają klub. <a href="#/firmy">Zobacz wszystkich sponsorów →</a>'
      : 'Tak kibice widzą produkty. Dodaj własny w zakładce „Moje ogłoszenia”.'}</p>
    <div class="toolbar">
      <input id="q" placeholder="Szukaj (np. kawa, pizza, PIT)…">
      <select id="cat">${catOptions('', true)}</select>
      ${isFan ? '' : `<select id="club">${clubOptions()}</select>`}
    </div>
    <div id="list" class="grid"></div>`;
  const load = async () => {
    const p = new URLSearchParams({ audience: 'fans', q: q.value, category: cat.value });
    if (!isFan) p.set('club', document.getElementById('club').value);
    const offers = await api('GET', '/api/offers?' + p);
    list.innerHTML = offers.length ? offers.map((o) => offerCard(o)).join('') : '<div class="empty card">Brak ofert spełniających kryteria.</div>';
  };
  const q = document.getElementById('q');
  const cat = document.getElementById('cat');
  const list = document.getElementById('list');
  q.addEventListener('input', debounce(load));
  $app.querySelectorAll('select').forEach((s) => s.addEventListener('change', load));
  await load();
}

async function viewBusinesses() {
  const u = state.user;
  const isFan = u.role === 'fan';
  $app.innerHTML = `
    <h1>${isFan ? `Sponsorzy: ${esc(clubName(u.clubs[0]))}` : 'Sponsorzy i partnerzy klubów'}</h1>
    <p class="muted">Wiesz, kto sponsoruje Twój klub? Zobacz, czym się zajmują i co możesz u nich kupić.</p>
    <div class="toolbar">
      <input id="q" placeholder="Szukaj firmy…">
      <select id="cat">${catOptions('', true)}</select>
      ${isFan ? '' : `<select id="club">${clubOptions()}</select>`}
    </div>
    <div id="list" class="grid"></div>`;
  const load = async () => {
    const p = new URLSearchParams({ q: q.value, category: cat.value, club: isFan ? u.clubs[0] : document.getElementById('club').value });
    const items = await api('GET', '/api/businesses?' + p);
    list.innerHTML = items.length
      ? items.map((b) => `<div class="card item">
          <div>${clubBadges(b.clubs)}${tierBadge(b.company.tier)}<span class="tag">${esc(b.company.industry)}</span></div>
          <h3>${esc(b.company.name)}</h3>
          ${b.company.description ? `<div class="small">${esc(b.company.description)}</div>` : ''}
          ${contactBlock(b)}
          ${b.unclaimed ? '' : `<div class="small muted">Aktywne oferty: ${b.offers}</div>`}
        </div>`).join('')
      : '<div class="empty card">Brak firm spełniających kryteria.</div>';
  };
  const q = document.getElementById('q');
  const cat = document.getElementById('cat');
  const list = document.getElementById('list');
  q.addEventListener('input', debounce(load));
  $app.querySelectorAll('select').forEach((s) => s.addEventListener('change', load));
  await load();
}

// ---------- przedsiębiorca ----------
function proposeModal({ offerId, needId, title, hint }) {
  modal.open(`
    <h2 style="margin-top:0">Propozycja wymiany</h2>
    <p class="muted small">Dotyczy: <b>${esc(title)}</b></p>
    <form id="pf">
      <label>${esc(hint)} <textarea name="proposal" required placeholder="Np. w zamian za druk ulotek oferuję catering na 20 osób…"></textarea></label>
      <div class="error"></div>
      <button type="submit">Wyślij propozycję</button>
    </form>`);
  bindForm(document.getElementById('pf'), async (data) => {
    await api('POST', '/api/exchanges', { offerId, needId, proposal: data.proposal });
    modal.close();
    toast('Propozycja wysłana. Znajdziesz ją w „Moje wymiany”.');
  });
}

async function viewMarket() {
  $app.innerHTML = `
    <h1>Giełda sponsorów</h1>
    <p class="muted">Produkty i usługi, które sponsorzy oferują sobie nawzajem, za barter lub na lepszych warunkach.</p>
    <div class="toolbar">
      <input id="q" placeholder="Szukaj usługi (np. ulotki, księgowość, transport)…">
      <select id="cat">${catOptions('', true)}</select>
      <select id="club">${clubOptions()}</select>
      <button id="add">+ Dodaj swoją usługę</button>
    </div>
    <div id="list" class="grid"></div>`;
  const q = document.getElementById('q');
  const cat = document.getElementById('cat');
  const club = document.getElementById('club');
  const list = document.getElementById('list');
  let offers = [];
  const load = async () => {
    offers = await api('GET', '/api/offers?' + new URLSearchParams({ audience: 'b2b', q: q.value, category: cat.value, club: club.value }));
    list.innerHTML = offers.length ? offers.map((o) => offerCard(o)).join('') : '<div class="empty card">Brak ofert spełniających kryteria.</div>';
  };
  list.addEventListener('click', (e) => {
    const id = e.target.dataset.proposeOffer;
    if (!id) return;
    const o = offers.find((x) => x.id === id);
    proposeModal({ offerId: id, title: `${o.title} — ${o.business.company.name}`, hint: 'Co proponujesz w zamian?' });
  });
  document.getElementById('add').onclick = () => offerModal('b2b', load);
  q.addEventListener('input', debounce(load));
  [cat, club].forEach((s) => s.addEventListener('change', load));
  await load();
}

function needCard(n, { mine = false } = {}) {
  const canHelp = !mine && n.ownerId !== state.user.id && n.open;
  return `<div class="card item">
    <div>${clubBadges(n.business?.clubs)}<span class="tag">${esc(n.category)}</span>${!n.open ? '<span class="tag">zamknięte</span>' : ''}</div>
    <h3>${esc(n.title)}</h3>
    ${n.description ? `<div class="small">${esc(n.description)}</div>` : ''}
    ${n.inReturn ? `<div class="benefit">W zamian: ${esc(n.inReturn)}</div>` : ''}
    ${mine ? '' : contactBlock(n.business)}
    <div class="small muted">Dodano ${fmtDate(n.createdAt)}</div>
    <div class="actions">
      ${canHelp ? `<button data-help="${esc(n.id)}">Mogę pomóc</button>` : ''}
      ${mine ? `<button class="secondary" data-toggle-need="${esc(n.id)}" data-open="${n.open}">${n.open ? 'Zamknij' : 'Otwórz ponownie'}</button>
               <button class="danger" data-delete-need="${esc(n.id)}">Usuń</button>` : ''}
    </div>
  </div>`;
}

async function viewNeeds() {
  $app.innerHTML = `
    <h1>Potrzeby firm</h1>
    <p class="muted">Firma potrzebuje np. wydrukować ulotki? Zaproponuj swoją usługę — wymiana barterowa lub na preferencyjnych warunkach.</p>
    <div class="toolbar">
      <input id="q" placeholder="Szukaj…">
      <select id="cat">${catOptions('', true)}</select>
      <select id="club">${clubOptions()}</select>
      <button id="add">+ Zgłoś potrzebę</button>
    </div>
    <div id="list" class="grid"></div>`;
  const q = document.getElementById('q');
  const cat = document.getElementById('cat');
  const club = document.getElementById('club');
  const list = document.getElementById('list');
  let needs = [];
  const load = async () => {
    needs = await api('GET', '/api/needs?' + new URLSearchParams({ q: q.value, category: cat.value, club: club.value }));
    list.innerHTML = needs.length ? needs.map((n) => needCard(n)).join('') : '<div class="empty card">Brak ogłoszeń.</div>';
  };
  list.addEventListener('click', (e) => {
    const id = e.target.dataset.help;
    if (!id) return;
    const n = needs.find((x) => x.id === id);
    proposeModal({ needId: id, title: `${n.title} — ${n.business.company.name}`, hint: 'Jak możesz pomóc i czego oczekujesz w zamian?' });
  });
  document.getElementById('add').onclick = () => needModal(load);
  q.addEventListener('input', debounce(load));
  [cat, club].forEach((s) => s.addEventListener('change', load));
  await load();
}

function offerModal(audience, onDone) {
  const fans = audience === 'fans';
  modal.open(`
    <h2 style="margin-top:0">${fans ? 'Nowy produkt / zniżka dla kibiców' : 'Nowa oferta dla innych sponsorów'}</h2>
    <form id="of">
      <input type="hidden" name="audience" value="${audience}">
      <label>Tytuł <input name="title" required placeholder="${fans ? 'Np. Kawa ziarnista 1 kg' : 'Np. Kawa do biura'}"></label>
      <label>Kategoria <select name="category">${catOptions(state.user.company?.industry)}</select></label>
      <label>Opis <textarea name="description"></textarea></label>
      <label>${fans ? 'Zniżka / korzyść dla kibica' : 'Warunki (barter, rabat…)'}
        <input name="benefit" ${fans ? 'required' : ''} placeholder="${fans ? 'Np. -20% po okazaniu karnetu' : 'Np. barter lub -30%'}"></label>
      <div class="row">
        <label>Cena (opcjonalnie) <input name="price" placeholder="Np. 89 zł"></label>
        ${fans ? '<label>Kod rabatowy (opcjonalnie) <input name="code" placeholder="Np. KIBIC20"></label>' : '<span></span>'}
      </div>
      <label>Link do zakupu (opcjonalnie) <input name="buyUrl" type="url" placeholder="https://twoj-sklep.pl/produkt"></label>
      <div class="error"></div>
      <button type="submit">Opublikuj</button>
    </form>`);
  bindForm(document.getElementById('of'), async (data) => {
    await api('POST', '/api/offers', data);
    modal.close();
    toast('Oferta opublikowana.');
    onDone && onDone();
  });
}

function needModal(onDone) {
  modal.open(`
    <h2 style="margin-top:0">Zgłoś potrzebę</h2>
    <form id="nf">
      <label>Czego potrzebujesz? <input name="title" required placeholder="Np. Wydruk 5000 ulotek A5"></label>
      <label>Kategoria <select name="category">${catOptions()}</select></label>
      <label>Szczegóły <textarea name="description" placeholder="Termin, ilość, wymagania…"></textarea></label>
      <label>Co możesz dać w zamian? <input name="inReturn" placeholder="Np. Twoja usługa, rabat, reklama…"></label>
      <div class="error"></div>
      <button type="submit">Opublikuj</button>
    </form>`);
  bindForm(document.getElementById('nf'), async (data) => {
    await api('POST', '/api/needs', data);
    modal.close();
    toast('Ogłoszenie opublikowane.');
    onDone && onDone();
  });
}

const STATUS = { pending: 'oczekuje', accepted: 'zaakceptowana', rejected: 'odrzucona', cancelled: 'anulowana', done: 'zrealizowana' };

async function viewExchanges() {
  $app.innerHTML = `<h1>Moje wymiany</h1>
    <div class="tabs"><button class="active" data-tab="in">Otrzymane</button><button data-tab="out">Wysłane</button></div>
    <div id="list"></div>`;
  let tab = 'in';
  const list = document.getElementById('list');
  const load = async () => {
    const all = await api('GET', '/api/exchanges');
    const me = state.user.id;
    const items = all.filter((x) => (tab === 'in' ? x.toId === me : x.fromId === me));
    list.innerHTML = items.length
      ? `<div class="grid">${items.map((x) => {
          const other = tab === 'in' ? x.from : x.to;
          const subject = x.offer ? `oferta: ${x.offer.title}` : x.need ? `potrzeba: ${x.need.title}` : '(usunięte ogłoszenie)';
          return `<div class="card item">
            <div><span class="status ${esc(x.status)}">${esc(STATUS[x.status])}</span> <span class="small muted">${fmtDate(x.updatedAt)}</span></div>
            <h3>${esc(other?.company?.name)}</h3>
            <div class="small muted">Dotyczy — ${esc(subject)}</div>
            <div><b class="small">Propozycja:</b><div class="small">${esc(x.proposal)}</div></div>
            ${x.reply ? `<div><b class="small">Odpowiedź:</b><div class="small">${esc(x.reply)}</div></div>` : ''}
            ${['accepted', 'done'].includes(x.status) || tab === 'in' ? contactBlock(other) : ''}
            <div class="actions">
              ${tab === 'in' && x.status === 'pending' ? `<button class="ok" data-act="accepted" data-id="${esc(x.id)}">Akceptuj</button>
                <button class="danger" data-act="rejected" data-id="${esc(x.id)}">Odrzuć</button>` : ''}
              ${tab === 'out' && x.status === 'pending' ? `<button class="secondary" data-act="cancelled" data-id="${esc(x.id)}">Anuluj</button>` : ''}
              ${x.status === 'accepted' ? `<button class="ok" data-act="done" data-id="${esc(x.id)}">Oznacz jako zrealizowaną</button>` : ''}
            </div>
          </div>`;
        }).join('')}</div>`
      : `<div class="empty card">${tab === 'in' ? 'Nie masz jeszcze propozycji. Dodaj usługi i potrzeby, aby inni mogli Cię znaleźć.' : 'Nie wysłałeś jeszcze propozycji. Zajrzyj na giełdę usług lub do potrzeb.'}</div>`;
  };
  $app.querySelector('.tabs').addEventListener('click', (e) => {
    if (!e.target.dataset.tab) return;
    tab = e.target.dataset.tab;
    $app.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b === e.target));
    load();
  });
  list.addEventListener('click', async (e) => {
    const { act, id } = e.target.dataset;
    if (!act) return;
    let reply;
    if (act === 'accepted' || act === 'rejected') {
      reply = prompt(act === 'accepted' ? 'Wiadomość dla partnera (opcjonalnie):' : 'Powód odrzucenia (opcjonalnie):') ?? undefined;
      if (reply === undefined) return;
    }
    try {
      await api('PATCH', '/api/exchanges/' + id, { status: act, reply });
      toast('Zaktualizowano.');
      load();
    } catch (ex) {
      toast(ex.message);
    }
  });
  await load();
}

async function viewMine() {
  $app.innerHTML = `<div id="mine"><h1>Moje ogłoszenia</h1>
    <h2>Oferty dla innych sponsorów <button class="secondary" id="add-b2b">+ Dodaj</button></h2><div id="b2b" class="grid"></div>
    <h2>Produkty dla kibiców <button class="secondary" id="add-fans">+ Dodaj</button></h2><div id="fans" class="grid"></div>
    <h2>Moje potrzeby <button class="secondary" id="add-need">+ Dodaj</button></h2><div id="needs" class="grid"></div></div>`;
  const load = async () => {
    const [offers, needs] = await Promise.all([api('GET', '/api/offers?mine=1'), api('GET', '/api/needs?mine=1')]);
    const empty = '<div class="empty card">Brak — dodaj pierwsze ogłoszenie.</div>';
    const b2b = offers.filter((o) => o.audience === 'b2b');
    const fans = offers.filter((o) => o.audience === 'fans');
    document.getElementById('b2b').innerHTML = b2b.length ? b2b.map((o) => offerCard(o, { mine: true })).join('') : empty;
    document.getElementById('fans').innerHTML = fans.length ? fans.map((o) => offerCard(o, { mine: true })).join('') : empty;
    document.getElementById('needs').innerHTML = needs.length ? needs.map((n) => needCard(n, { mine: true })).join('') : empty;
  };
  document.getElementById('add-b2b').onclick = () => offerModal('b2b', load);
  document.getElementById('add-fans').onclick = () => offerModal('fans', load);
  document.getElementById('add-need').onclick = () => needModal(load);
  document.getElementById('mine').addEventListener('click', async (e) => {
    const t = e.target.dataset;
    try {
      if (t.toggleOffer) await api('PUT', '/api/offers/' + t.toggleOffer, { active: t.active !== 'true' });
      else if (t.deleteOffer) {
        if (!confirm('Usunąć tę ofertę?')) return;
        await api('DELETE', '/api/offers/' + t.deleteOffer);
      } else if (t.toggleNeed) await api('PATCH', '/api/needs/' + t.toggleNeed, { open: t.open !== 'true' });
      else if (t.deleteNeed) {
        if (!confirm('Usunąć to ogłoszenie?')) return;
        await api('DELETE', '/api/needs/' + t.deleteNeed);
      } else return;
      toast('Zapisano.');
      load();
    } catch (ex) {
      toast(ex.message);
    }
  });
  await load();
}

function viewProfile() {
  const u = state.user;
  const business = u.role === 'business';
  $app.innerHTML = `
  <div class="card" style="max-width:620px;margin:0 auto">
    <h1>Mój profil</h1>
    <p class="muted small">${business ? 'Konto przedsiębiorcy' : 'Konto kibica'} · ${esc(u.email)}</p>
    <form id="f">
      <label>Imię i nazwisko <input name="name" required value="${esc(u.name)}"></label>
      <div><b>${business ? 'Wspierane kluby' : 'Mój klub'}</b>
        <div class="choice">${state.meta.clubs.map((c) => `<label><input type="${business ? 'checkbox' : 'radio'}" name="clubs" value="${esc(c.id)}" ${u.clubs.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>
      </div>
      ${business ? `<h2 style="margin:.5rem 0 0">Dane firmy</h2>${companyFields(u.company)}` : ''}
      <div class="error"></div>
      <button type="submit">Zapisz</button>
    </form>
  </div>`;
  const form = document.getElementById('f');
  bindForm(form, async () => {
    const fd = new FormData(form);
    const body = splitCompany(Object.fromEntries(fd));
    body.clubs = fd.getAll('clubs');
    if (!business) delete body.company;
    const { user } = await api('PUT', '/api/me', body);
    state.user = user;
    toast('Profil zapisany.');
  });
}

function debounce(fn, ms = 250) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

// ---------- start ----------
(async function init() {
  const [meta, me] = await Promise.all([api('GET', '/api/meta'), api('GET', '/api/me')]);
  state.meta = meta;
  state.user = me.user;
  window.addEventListener('hashchange', router);
  router();
})();
