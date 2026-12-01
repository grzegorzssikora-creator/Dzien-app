/* Klubowa Wymiana – frontend (vanilla JS, routing po hashu) */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const app = $('#app');
  const state = { user: null, meta: { clubs: [], categories: [] }, club: null };

  // ---------- narzędzia ----------
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clubName = (id) => state.meta.clubs.find((c) => c.id === id)?.name || id;
  const clubTag = (id) => `<span class="tag ${esc(id)}">${esc(clubName(id))}</span>`;
  const isBiz = () => state.user?.role === 'business';
  const fmtDate = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('pl-PL') : '');

  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Wystąpił błąd.');
    return data;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.add('hidden'), 2800);
  }

  function openModal(html, onMount) {
    $('#modal-body').innerHTML = html;
    $('#modal').classList.remove('hidden');
    onMount?.($('#modal-body'));
  }
  const closeModal = () => $('#modal').classList.add('hidden');
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.classList.contains('modal-close')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  const formData = (form) => {
    const o = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') o[el.name] = el.checked;
      else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
      else o[el.name] = el.value;
    }
    return o;
  };

  function bindForm(form, handler) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = form.querySelector('.error');
      if (err) err.textContent = '';
      const btn = form.querySelector('[type=submit]');
      if (btn) btn.disabled = true;
      try { await handler(formData(form)); }
      catch (ex) { if (err) err.textContent = ex.message; else toast(ex.message); }
      finally { if (btn) btn.disabled = false; }
    });
  }

  const catOptions = (sel = '', withAll = false) =>
    (withAll ? '<option value="">Wszystkie kategorie</option>' : '<option value="">— wybierz —</option>') +
    state.meta.categories.map((c) => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const clubOptions = (sel = '', withAll = true) =>
    (withAll ? `<option value="" ${sel === '' ? 'selected' : ''}>Oba kluby</option>` : '') +
    state.meta.clubs.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

  function setTheme() {
    document.body.classList.remove('club-ruch', 'club-wisla');
    if (state.user) document.body.classList.add('club-' + state.user.club);
  }

  // ---------- nawigacja ----------
  async function renderNav() {
    const route = location.hash.split('/')[1] || '';
    const link = (href, label, extra = '') =>
      `<a href="#/${href}" class="${route === href ? 'active' : ''}">${label}${extra}</a>`;
    let html = '';
    if (!state.user) {
      html = link('firmy', 'Sponsorzy') + link('logowanie', 'Zaloguj') + link('rejestracja', 'Dołącz');
    } else {
      html += link('znizki', 'Zniżki dla kibica');
      if (isBiz()) {
        let pending = 0;
        try { pending = (await api('/proposals')).incoming.filter((p) => p.status === 'pending').length; } catch {}
        html += link('gielda', 'Giełda usług') + link('potrzeby', 'Zapotrzebowania') + link('moje', 'Moja firma') +
          link('propozycje', 'Propozycje', pending ? `<span class="badge-count">${pending}</span>` : '');
      }
      html += link('firmy', 'Sponsorzy') + link('konto', 'Moje konto') + '<button id="logout">Wyloguj</button>';
    }
    $('#nav').innerHTML = html;
    $('#logout')?.addEventListener('click', async () => {
      await api('/logout', { method: 'POST' });
      state.user = null; setTheme(); location.hash = '#/';
      toast('Wylogowano.');
    });
  }

  // ---------- widoki ----------
  async function viewHome() {
    if (state.user) { location.hash = isBiz() ? '#/gielda' : '#/znizki'; return; }
    const [ruch, wisla] = await Promise.all([api('/stats?club=ruch'), api('/stats?club=wisla')]);
    const clubCard = (id, s) => `
      <div class="club-card ${id}">
        <h2>${esc(clubName(id))}</h2>
        <div>Klubowa rodzina biznesu</div>
        <div class="stats">
          <div><b>${s.sponsors}</b>firm</div>
          <div><b>${s.offers}</b>ofert</div>
          <div><b>${s.exchanges}</b>wymian</div>
          <div><b>${s.fans}</b>kibiców</div>
        </div>
      </div>`;
    app.innerHTML = `
      <section class="hero">
        <div>
          <h1>Biznes, który wspiera klub – i siebie nawzajem</h1>
          <p class="lead">Klubowa Wymiana łączy przedsiębiorców wspierających <b>Ruch Chorzów</b> i <b>Wisłę Kraków</b>.
          Potrzebujesz wydrukować ulotki? Zamów je u firmy, która też sponsoruje Twój klub – albo wymień się usługami.
          A kibice po zalogowaniu widzą, z jakich usług sponsorów mogą skorzystać, często ze zniżką.</p>
          <ul class="steps">
            <li><b>1. Przedsiębiorca-sponsor</b> dodaje swoje usługi i zniżki dla kibiców.</li>
            <li><b>2. Zgłasza zapotrzebowanie</b> („potrzebuję 1000 ulotek”) – inne firmy z klubowej rodziny składają propozycje.</li>
            <li><b>3. Wymiana lub zlecenie</b> – usługa za usługę albo zwykła współpraca. Pieniądze zostają w rodzinie klubu.</li>
            <li><b>4. Kibic</b> loguje się, pokazuje swój kod kibica i korzysta ze zniżek – wspierając firmy, które wspierają klub.</li>
          </ul>
          <a class="btn" href="#/rejestracja">Dołącz za darmo</a>
          <a class="btn secondary" href="#/logowanie">Mam konto</a>
        </div>
        <div class="card">
          <h3>Zaloguj się</h3>
          <div id="login-box"></div>
        </div>
      </section>
      <section class="clubs">${clubCard('ruch', ruch)}${clubCard('wisla', wisla)}</section>`;
    mountLogin($('#login-box'));
  }

  function mountLogin(el) {
    el.innerHTML = `
      <form>
        <div class="field"><label>E-mail</label><input name="email" type="email" required autocomplete="username"></div>
        <div class="field"><label>Hasło</label><input name="password" type="password" required autocomplete="current-password"></div>
        <div class="error"></div>
        <button class="btn block" type="submit">Zaloguj</button>
      </form>
      <div class="demo"><b>Konta demo</b> (hasło <code>demo1234</code>):<br>
        firma Ruch: <code>drukarnia@demo.pl</code>, firma Wisła: <code>transport@demo.pl</code><br>
        kibic: <code>kibic.ruch@demo.pl</code>, <code>kibic.wisla@demo.pl</code></div>`;
    bindForm($('form', el), async (d) => {
      const { user } = await api('/login', { method: 'POST', body: d });
      state.user = user; setTheme();
      toast(`Witaj, ${user.name}!`);
      location.hash = user.role === 'business' ? '#/gielda' : '#/znizki';
    });
  }

  function viewLogin() {
    app.innerHTML = `<div class="card" style="max-width:440px;margin:0 auto"><h2>Logowanie</h2><div id="lb"></div>
      <p class="muted">Nie masz konta? <a href="#/rejestracja">Zarejestruj się</a></p></div>`;
    mountLogin($('#lb'));
  }

  function viewRegister() {
    app.innerHTML = `
      <div class="card" style="max-width:560px;margin:0 auto">
        <h2>Dołącz do Klubowej Wymiany</h2>
        <form>
          <div class="field"><label>Kim jesteś?</label>
            <div class="choice">
              <label><input type="radio" name="role" value="fan" checked><span>🧣 Kibic</span></label>
              <label><input type="radio" name="role" value="business"><span>💼 Przedsiębiorca-sponsor</span></label>
            </div></div>
          <div class="field"><label>Klub, który wspierasz</label>
            <div class="choice">
              ${state.meta.clubs.map((c, i) => `<label><input type="radio" name="club" value="${c.id}" ${i === 0 ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('')}
            </div></div>
          <div class="field"><label>Imię i nazwisko</label><input name="name" required></div>
          <div class="row2">
            <div class="field"><label>E-mail</label><input name="email" type="email" required autocomplete="username"></div>
            <div class="field"><label>Hasło (min. 8 znaków)</label><input name="password" type="password" minlength="8" required autocomplete="new-password"></div>
          </div>
          <div id="biz-fields" class="hidden">
            <div class="field"><label>Nazwa firmy</label><input name="company"></div>
            <div class="row2">
              <div class="field"><label>Branża</label><select name="industry">${catOptions()}</select></div>
              <div class="field"><label>Miasto</label><input name="city"></div>
            </div>
            <div class="field"><label>Telefon kontaktowy</label><input name="phone"></div>
            <div class="field"><label>Opis firmy</label><textarea name="description" placeholder="Czym się zajmujesz, co możesz zaoferować innym firmom i kibicom?"></textarea></div>
          </div>
          <div class="error"></div>
          <button class="btn block" type="submit">Utwórz konto</button>
        </form>
      </div>`;
    const form = $('form', app);
    const toggle = () => $('#biz-fields').classList.toggle('hidden', formData(form).role !== 'business');
    form.addEventListener('change', toggle);
    bindForm(form, async (d) => {
      const { user } = await api('/register', { method: 'POST', body: d });
      state.user = user; setTheme();
      toast('Konto utworzone. Witamy w klubowej rodzinie!');
      location.hash = user.role === 'business' ? '#/moje' : '#/znizki';
    });
  }

  function offerCard(o, { mode }) {
    const discount = o.for_fans && o.fan_discount ? `<div class="discount">🎟️ ${esc(o.fan_discount)}</div>` : '';
    const audience = [o.for_fans ? '<span class="tag">dla kibiców</span>' : '', o.for_business ? '<span class="tag">dla firm / wymiana</span>' : ''].join('');
    let actions = '';
    if (mode === 'b2b' && o.business_id !== state.user.id) actions = `<button class="btn small" data-propose-offer="${o.id}">Zaproponuj wymianę / zlecenie</button>`;
    if (mode === 'mine') actions = `<button class="btn small secondary" data-edit-offer="${o.id}">Edytuj</button><button class="btn small danger" data-del-offer="${o.id}">Usuń</button>`;
    return `<div class="card item">
      <div>${clubTag(o.club)}<span class="tag">${esc(o.category)}</span>${mode === 'mine' && !o.active ? '<span class="tag no">ukryta</span>' : ''}</div>
      <h3>${esc(o.title)}</h3>
      ${mode !== 'mine' ? `<a class="company" href="#/firma/${o.business_id}">${esc(o.company)}</a><span class="muted">${esc(o.city)}</span>` : ''}
      <div class="desc">${esc(o.description)}</div>
      ${mode === 'fans' ? discount : discount + `<div>${audience}</div>`}
      <div class="actions">${actions}</div>
    </div>`;
  }

  async function offersList(target, { audience, mode, club }) {
    const ui = $(target);
    ui.innerHTML = `
      <div class="toolbar">
        <input type="search" placeholder="Szukaj usługi lub firmy…" id="f-q">
        <select id="f-club">${clubOptions(club)}</select>
        <select id="f-cat">${catOptions('', true)}</select>
      </div>
      <div class="grid" id="list"></div>`;
    const load = async () => {
      const p = new URLSearchParams({ audience, q: $('#f-q').value, club: $('#f-club').value, category: $('#f-cat').value });
      const { offers } = await api('/offers?' + p);
      $('#list').innerHTML = offers.length ? offers.map((o) => offerCard(o, { mode })).join('')
        : '<div class="empty" style="grid-column:1/-1">Brak ofert spełniających kryteria.</div>';
    };
    let t;
    $('#f-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
    $('#f-club').addEventListener('change', load);
    $('#f-cat').addEventListener('change', load);
    ui.addEventListener('click', (e) => {
      const id = e.target.dataset.proposeOffer;
      if (id) proposeModal({ wanted_offer_id: Number(id), title: e.target.closest('.item').querySelector('h3').textContent });
    });
    await load();
  }

  async function viewFanOffers() {
    if (!requireLogin()) return;
    app.innerHTML = `
      <div class="page-head">
        <div><h1>Zniżki i usługi dla kibica</h1>
        <p class="muted">Firmy, które wspierają klub, oferują coś specjalnego dla kibiców. Pokaż swój kod kibica przy zamówieniu.</p></div>
        <div class="fan-card" style="min-width:260px"><div>Twój kod kibica</div><div class="code">${esc(state.user.fan_code)}</div><div>${esc(clubName(state.user.club))}</div></div>
      </div>
      <div id="offers"></div>`;
    await offersList('#offers', { audience: 'fans', mode: 'fans', club: state.user.club });
  }

  async function viewMarket() {
    if (!requireBiz()) return;
    app.innerHTML = `
      <div class="page-head">
        <div><h1>Giełda usług</h1>
        <p class="muted">Usługi, które firmy z klubowej rodziny oferują sobie nawzajem – za wymianę lub na preferencyjnych warunkach.</p></div>
        <a class="btn" href="#/moje">+ Dodaj swoją usługę</a>
      </div>
      <div id="offers"></div>`;
    await offersList('#offers', { audience: 'business', mode: 'b2b', club: state.user.club });
  }

  function needCard(n, mine) {
    const actions = mine
      ? `${n.status === 'open' ? `<button class="btn small secondary" data-close-need="${n.id}">Zamknij</button>` : `<button class="btn small secondary" data-open-need="${n.id}">Otwórz ponownie</button>`}
         <button class="btn small danger" data-del-need="${n.id}">Usuń</button>`
      : n.business_id !== state.user.id ? `<button class="btn small" data-respond-need="${n.id}">Mogę pomóc</button>` : '<span class="muted">Twoje zgłoszenie</span>';
    return `<div class="card item">
      <div>${clubTag(n.club)}<span class="tag">${esc(n.category)}</span>
        ${n.status === 'open' ? '<span class="tag ok">aktualne</span>' : '<span class="tag">zamknięte</span>'}</div>
      <h3>${esc(n.title)}</h3>
      ${mine ? '' : `<a class="company" href="#/firma/${n.business_id}">${esc(n.company)}</a><span class="muted">${esc(n.city)}</span>`}
      <div class="desc">${esc(n.description)}</div>
      <div class="muted" style="font-size:.85rem">Dodano ${fmtDate(n.created_at)} · propozycji: ${n.proposal_count}</div>
      <div class="actions">${actions}</div>
    </div>`;
  }

  async function viewNeeds() {
    if (!requireBiz()) return;
    app.innerHTML = `
      <div class="page-head">
        <div><h1>Zapotrzebowania firm</h1>
        <p class="muted">Inni sponsorzy szukają usług. Jeśli możesz pomóc – złóż propozycję (zlecenie lub wymiana usług).</p></div>
        <button class="btn" id="add-need">+ Czego potrzebujesz?</button>
      </div>
      <div class="toolbar">
        <input type="search" placeholder="Szukaj…" id="f-q">
        <select id="f-club">${clubOptions(state.user.club)}</select>
        <select id="f-cat">${catOptions('', true)}</select>
      </div>
      <div class="grid" id="list"></div>`;
    const load = async () => {
      const p = new URLSearchParams({ q: $('#f-q').value, club: $('#f-club').value, category: $('#f-cat').value });
      const { needs } = await api('/needs?' + p);
      $('#list').innerHTML = needs.length ? needs.map((n) => needCard(n, false)).join('')
        : '<div class="empty" style="grid-column:1/-1">Brak aktualnych zapotrzebowań.</div>';
    };
    let t;
    $('#f-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
    $('#f-club').addEventListener('change', load);
    $('#f-cat').addEventListener('change', load);
    $('#add-need').addEventListener('click', () => needModal(load));
    $('#list').addEventListener('click', (e) => {
      const id = e.target.dataset.respondNeed;
      if (id) proposeModal({ need_id: Number(id), title: e.target.closest('.item').querySelector('h3').textContent });
    });
    await load();
  }

  async function proposeModal({ need_id, wanted_offer_id, title }) {
    const { offers } = await api('/offers?mine=1');
    openModal(`
      <h2>${need_id ? 'Zaproponuj pomoc' : 'Propozycja współpracy'}</h2>
      <p class="muted">Dotyczy: <b>${esc(title)}</b></p>
      <form>
        <div class="field"><label>Co oferujesz w zamian? (opcjonalnie – wymiana usług)</label>
          <select name="offered_offer_id"><option value="">Bez wymiany – zwykłe zlecenie / wycena</option>
            ${offers.filter((o) => o.active).map((o) => `<option value="${o.id}">${esc(o.title)}</option>`).join('')}
          </select></div>
        <div class="field"><label>Wiadomość</label>
          <textarea name="message" required placeholder="Np. Wydrukujemy ulotki w 3 dni, w zamian prosimy o…"></textarea></div>
        <div class="error"></div>
        <button class="btn block" type="submit">Wyślij propozycję</button>
      </form>`, (el) => {
      bindForm($('form', el), async (d) => {
        await api('/proposals', { method: 'POST', body: { ...d, need_id, wanted_offer_id } });
        closeModal(); toast('Propozycja wysłana!');
      });
    });
  }

  function needModal(after) {
    openModal(`
      <h2>Czego potrzebujesz?</h2>
      <form>
        <div class="field"><label>Tytuł</label><input name="title" required placeholder="Np. Potrzebuję wydrukować 1000 ulotek"></div>
        <div class="field"><label>Kategoria</label><select name="category" required>${catOptions()}</select></div>
        <div class="field"><label>Szczegóły</label><textarea name="description" placeholder="Ilość, termin, oczekiwania, co możesz dać w zamian…"></textarea></div>
        <div class="error"></div>
        <button class="btn block" type="submit">Opublikuj</button>
      </form>`, (el) => {
      bindForm($('form', el), async (d) => {
        await api('/needs', { method: 'POST', body: d });
        closeModal(); toast('Zapotrzebowanie opublikowane.'); after?.();
      });
    });
  }

  function offerModal(o, after) {
    o = o || { for_fans: 1, for_business: 1, active: 1 };
    openModal(`
      <h2>${o.id ? 'Edytuj usługę' : 'Nowa usługa'}</h2>
      <form>
        <div class="field"><label>Nazwa usługi</label><input name="title" required value="${esc(o.title)}"></div>
        <div class="field"><label>Kategoria</label><select name="category" required>${catOptions(o.category)}</select></div>
        <div class="field"><label>Opis</label><textarea name="description">${esc(o.description)}</textarea></div>
        <div class="field"><label class="check"><input type="checkbox" name="for_fans" ${o.for_fans ? 'checked' : ''}> Oferta dla kibiców</label></div>
        <div class="field"><label>Zniżka dla kibiców</label><input name="fan_discount" value="${esc(o.fan_discount)}" placeholder="Np. 15% zniżki z kodem kibica"></div>
        <div class="field"><label class="check"><input type="checkbox" name="for_business" ${o.for_business ? 'checked' : ''}> Dostępna dla firm (giełda / wymiana usług)</label></div>
        <div class="field"><label class="check"><input type="checkbox" name="active" ${o.active ? 'checked' : ''}> Widoczna</label></div>
        <div class="error"></div>
        <button class="btn block" type="submit">Zapisz</button>
      </form>`, (el) => {
      bindForm($('form', el), async (d) => {
        if (o.id) await api('/offers/' + o.id, { method: 'PUT', body: d });
        else await api('/offers', { method: 'POST', body: d });
        closeModal(); toast('Zapisano.'); after?.();
      });
    });
  }

  async function viewMine() {
    if (!requireBiz()) return;
    const b = state.user.business;
    app.innerHTML = `
      <div class="page-head">
        <div><h1>${esc(b.company)}</h1><p class="muted">${clubTag(state.user.club)} ${esc(b.industry)} · ${esc(b.city)}</p></div>
        <div><a class="btn secondary" href="#/firma/${state.user.id}">Podgląd profilu</a></div>
      </div>
      <div class="tabs"><button data-tab="offers" class="active">Moje usługi</button><button data-tab="needs">Moje zapotrzebowania</button></div>
      <div id="tab"></div>`;
    let tab = 'offers';
    const load = async () => {
      document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
      if (tab === 'offers') {
        const { offers } = await api('/offers?mine=1');
        $('#tab').innerHTML = `<div class="toolbar"><button class="btn" id="add">+ Dodaj usługę</button></div>
          <div class="grid">${offers.length ? offers.map((o) => offerCard(o, { mode: 'mine' })).join('') : '<div class="empty" style="grid-column:1/-1">Dodaj pierwszą usługę – kibice i inne firmy ją zobaczą.</div>'}</div>`;
        $('#add').onclick = () => offerModal(null, load);
        $('#tab').onclick = async (e) => {
          const ed = e.target.dataset.editOffer, del = e.target.dataset.delOffer;
          if (ed) offerModal(offers.find((o) => o.id === Number(ed)), load);
          if (del && confirm('Usunąć tę usługę?')) { await api('/offers/' + del, { method: 'DELETE' }); toast('Usunięto.'); load(); }
        };
      } else {
        const { needs } = await api('/needs?mine=1');
        $('#tab').innerHTML = `<div class="toolbar"><button class="btn" id="add">+ Czego potrzebujesz?</button></div>
          <div class="grid">${needs.length ? needs.map((n) => needCard(n, true)).join('') : '<div class="empty" style="grid-column:1/-1">Brak zapotrzebowań. Potrzebujesz ulotek, strony www, transportu? Dodaj ogłoszenie.</div>'}</div>`;
        $('#add').onclick = () => needModal(load);
        $('#tab').onclick = async (e) => {
          const d = e.target.dataset;
          if (d.closeNeed) await api('/needs/' + d.closeNeed, { method: 'PUT', body: { status: 'closed' } });
          if (d.openNeed) await api('/needs/' + d.openNeed, { method: 'PUT', body: { status: 'open' } });
          if (d.delNeed) { if (!confirm('Usunąć zapotrzebowanie?')) return; await api('/needs/' + d.delNeed, { method: 'DELETE' }); }
          if (d.closeNeed || d.openNeed || d.delNeed) load();
        };
      }
    };
    document.querySelector('.tabs').addEventListener('click', (e) => { if (e.target.dataset.tab) { tab = e.target.dataset.tab; load(); } });
    await load();
  }

  async function viewProposals() {
    if (!requireBiz()) return;
    const { incoming, outgoing } = await api('/proposals');
    const statusTag = { pending: '<span class="tag warn">oczekuje</span>', accepted: '<span class="tag ok">zaakceptowana</span>', rejected: '<span class="tag no">odrzucona</span>', done: '<span class="tag ok">zrealizowana ✓</span>' };
    const card = (p, dir) => {
      const other = dir === 'in' ? { c: p.from_company, club: p.from_club, id: p.from_id, email: p.from_email, phone: p.from_phone }
        : { c: p.to_company, club: p.to_club, id: p.to_id, email: p.to_email, phone: p.to_phone };
      const subject = p.need_title ? `Zapotrzebowanie: ${p.need_title}` : p.wanted_offer_title ? `Usługa: ${p.wanted_offer_title}` : '';
      let actions = '';
      if (dir === 'in' && p.status === 'pending') actions = `<button class="btn small" data-st="accepted" data-id="${p.id}">Akceptuj</button><button class="btn small danger" data-st="rejected" data-id="${p.id}">Odrzuć</button>`;
      if (p.status === 'accepted') actions = `<button class="btn small secondary" data-st="done" data-id="${p.id}">Oznacz jako zrealizowaną</button>`;
      return `<div class="card item proposal ${p.status}">
        <div>${statusTag[p.status]} ${clubTag(other.club)}</div>
        <h3>${dir === 'in' ? 'Od' : 'Do'}: <a href="#/firma/${other.id}">${esc(other.c)}</a></h3>
        <div class="muted">${esc(subject)}</div>
        ${p.offered_offer_title ? `<div>🔁 W zamian: <b>${esc(p.offered_offer_title)}</b></div>` : ''}
        <div class="desc">„${esc(p.message)}”</div>
        ${other.email ? `<div class="contact">Kontakt: <a href="mailto:${esc(other.email)}">${esc(other.email)}</a>${other.phone ? ' · tel. ' + esc(other.phone) : ''}</div>` : ''}
        <div class="muted" style="font-size:.85rem">${fmtDate(p.created_at)}</div>
        <div class="actions">${actions}</div>
      </div>`;
    };
    app.innerHTML = `
      <h1>Propozycje wymiany i współpracy</h1>
      <p class="muted">Po akceptacji obie strony widzą swoje dane kontaktowe.</p>
      <h2>Otrzymane</h2>
      <div class="grid">${incoming.length ? incoming.map((p) => card(p, 'in')).join('') : '<div class="empty" style="grid-column:1/-1">Brak otrzymanych propozycji.</div>'}</div>
      <h2 style="margin-top:2rem">Wysłane</h2>
      <div class="grid">${outgoing.length ? outgoing.map((p) => card(p, 'out')).join('') : '<div class="empty" style="grid-column:1/-1">Nie wysłano jeszcze propozycji. Zajrzyj na <a href="#/potrzeby">Zapotrzebowania</a>.</div>'}</div>`;
    app.onclick = async (e) => {
      const { st, id } = e.target.dataset;
      if (!st) return;
      try { await api(`/proposals/${id}/status`, { method: 'POST', body: { status: st } }); toast('Zaktualizowano.'); route(); }
      catch (ex) { toast(ex.message); }
    };
  }

  async function viewBusinesses() {
    const club = state.user?.club || '';
    app.innerHTML = `
      <h1>Sponsorzy – klubowa rodzina biznesu</h1>
      <p class="muted">Firmy, które wspierają kluby. Korzystając z ich usług, wspierasz tych, którzy wspierają Twój klub.</p>
      <div class="toolbar"><select id="f-club">${clubOptions(club)}</select></div>
      <div class="grid" id="list"></div>`;
    const load = async () => {
      const { businesses } = await api('/businesses?club=' + $('#f-club').value);
      $('#list').innerHTML = businesses.length ? businesses.map((b) => `
        <div class="card item">
          <div>${clubTag(b.club)}<span class="tag">${esc(b.industry)}</span></div>
          <h3><a href="#/firma/${b.id}">${esc(b.company)}</a></h3>
          <span class="muted">${esc(b.city)}</span>
          <div class="desc">${esc(b.description)}</div>
          <div class="muted" style="font-size:.85rem">Aktywnych ofert: ${b.offer_count}</div>
        </div>`).join('') : '<div class="empty" style="grid-column:1/-1">Brak firm.</div>';
    };
    $('#f-club').addEventListener('change', load);
    await load();
  }

  async function viewBusiness(id) {
    const { business: b, offers, needs } = await api('/businesses/' + id);
    const fans = offers.filter((o) => o.for_fans);
    const b2b = offers.filter((o) => o.for_business);
    const withMeta = (o) => ({ ...o, club: b.club, company: b.company, city: b.city });
    app.innerHTML = `
      <div class="card">
        <div>${clubTag(b.club)}<span class="tag">${esc(b.industry)}</span><span class="tag">${esc(b.sponsor_level)}</span></div>
        <h1 style="margin-top:.5rem">${esc(b.company)}</h1>
        <p class="muted">${esc(b.city)}</p>
        <p>${esc(b.description)}</p>
        ${state.user ? `<p class="muted">Kontakt: ${esc(b.contact_name)}${b.phone ? ' · tel. ' + esc(b.phone) : ''}${b.website ? ` · <a href="${esc(/^https?:\/\//.test(b.website) ? b.website : 'https://' + b.website)}" target="_blank" rel="noopener noreferrer">${esc(b.website)}</a>` : ''}</p>`
          : '<p class="muted"><a href="#/logowanie">Zaloguj się</a>, aby zobaczyć dane kontaktowe i zniżki.</p>'}
      </div>
      ${state.user ? `
        <h2 style="margin-top:1.5rem">Dla kibiców</h2>
        <div class="grid">${fans.length ? fans.map((o) => offerCard(withMeta(o), { mode: 'fans' })).join('') : '<div class="empty" style="grid-column:1/-1">Brak ofert dla kibiców.</div>'}</div>
        ${isBiz() ? `
          <h2 style="margin-top:1.5rem">Dla firm (wymiana)</h2>
          <div class="grid" id="b2b">${b2b.length ? b2b.map((o) => offerCard(withMeta(o), { mode: 'b2b' })).join('') : '<div class="empty" style="grid-column:1/-1">Brak ofert B2B.</div>'}</div>
          <h2 style="margin-top:1.5rem">Czego szuka ta firma</h2>
          <div class="grid" id="nd">${needs.length ? needs.map((n) => needCard({ ...n, club: b.club, company: b.company, city: b.city, proposal_count: '–' }, false)).join('') : '<div class="empty" style="grid-column:1/-1">Brak aktualnych zapotrzebowań.</div>'}</div>` : ''}
      ` : ''}`;
    app.onclick = (e) => {
      const d = e.target.dataset;
      const title = e.target.closest('.item')?.querySelector('h3')?.textContent;
      if (d.proposeOffer) proposeModal({ wanted_offer_id: Number(d.proposeOffer), title });
      if (d.respondNeed) proposeModal({ need_id: Number(d.respondNeed), title });
    };
  }

  function viewAccount() {
    if (!requireLogin()) return;
    const u = state.user;
    const b = u.business;
    app.innerHTML = `
      <h1>Moje konto</h1>
      <div class="hero">
        <div class="card">
          <p><b>${esc(u.name)}</b><br><span class="muted">${esc(u.email)}</span></p>
          <p>Typ konta: <b>${u.role === 'business' ? 'Przedsiębiorca-sponsor' : 'Kibic'}</b></p>
          <p>Wspierany klub: ${clubTag(u.club)}</p>
          ${b ? `<h3 style="margin-top:1.5rem">Profil firmy</h3>
          <form>
            <div class="field"><label>Nazwa firmy</label><input name="company" value="${esc(b.company)}" required></div>
            <div class="row2">
              <div class="field"><label>Branża</label><select name="industry">${catOptions(b.industry)}</select></div>
              <div class="field"><label>Miasto</label><input name="city" value="${esc(b.city)}"></div>
            </div>
            <div class="row2">
              <div class="field"><label>Telefon</label><input name="phone" value="${esc(b.phone)}"></div>
              <div class="field"><label>Strona www</label><input name="website" value="${esc(b.website)}"></div>
            </div>
            <div class="field"><label>Opis</label><textarea name="description">${esc(b.description)}</textarea></div>
            <div class="error"></div>
            <button class="btn" type="submit">Zapisz profil</button>
          </form>` : ''}
        </div>
        <div>
          <div class="fan-card">
            <div>Karta kibica · ${esc(clubName(u.club))}</div>
            <div class="code">${esc(u.fan_code)}</div>
            <div>${esc(u.name)}</div>
          </div>
          <p class="muted">Pokaż ten kod u firm-sponsorów, aby skorzystać ze zniżki dla kibiców.</p>
          <a class="btn" href="#/znizki">Zobacz zniżki</a>
        </div>
      </div>`;
    const form = $('form', app);
    if (form) bindForm(form, async (d) => {
      const { user } = await api('/me/business', { method: 'PUT', body: d });
      state.user = user; toast('Profil zapisany.');
    });
  }

  function requireLogin() {
    if (state.user) return true;
    location.hash = '#/logowanie';
    return false;
  }
  function requireBiz() {
    if (!requireLogin()) return false;
    if (isBiz()) return true;
    app.innerHTML = '<div class="empty">Ta sekcja jest dostępna dla przedsiębiorców-sponsorów.</div>';
    return false;
  }

  // ---------- router ----------
  async function route() {
    const [, page = '', arg] = location.hash.split('/');
    app.onclick = null;
    window.scrollTo(0, 0);
    try {
      switch (page) {
        case '': await viewHome(); break;
        case 'logowanie': viewLogin(); break;
        case 'rejestracja': viewRegister(); break;
        case 'znizki': await viewFanOffers(); break;
        case 'gielda': await viewMarket(); break;
        case 'potrzeby': await viewNeeds(); break;
        case 'moje': await viewMine(); break;
        case 'propozycje': await viewProposals(); break;
        case 'firmy': await viewBusinesses(); break;
        case 'firma': await viewBusiness(arg); break;
        case 'konto': viewAccount(); break;
        default: app.innerHTML = '<div class="empty">Nie znaleziono strony.</div>';
      }
    } catch (e) {
      app.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
    renderNav();
  }

  window.addEventListener('hashchange', route);
  (async () => {
    const [meta, me] = await Promise.all([api('/meta'), api('/me')]);
    state.meta = meta;
    state.user = me.user;
    setTheme();
    route();
  })();
})();
