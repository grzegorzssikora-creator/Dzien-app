import * as R from './rules.js';
const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg');
/** Tworzy element; tekst zawsze trafia jako tekst, nigdy jako HTML. */
function h(tag, p, ...kids) {
  const [t, ...cl] = tag.split('.'), e = document.createElement(t); if (cl.length) e.className = cl.join(' ');
  for (const [k, v] of Object.entries(p || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'c') e.style.setProperty('--c', v); else if (k === 'k') e.style.setProperty('--k', v);
    else if (k === 'cls') v.split(' ').filter(Boolean).forEach(x => e.classList.add(x)); else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x != null && x !== false)); return e;
}
const MOG = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const MON = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'], ym = d => d.slice(0, 7), ymName = m => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
const ROT = { daily: 'Co dzień na zmianę: rano, potem popołudnie', weekly: 'Co tydzień na zmianę', R: 'Tylko rano', P: 'Tylko popołudnia', any: 'Bez reguły', fixed: 'Stałe dni i godziny' };
const KIND = ['Urlop', 'Dzień wolny', 'Niedostępność'], ST = { pending: 'Czeka na decyzję', approved: 'Zatwierdzone', rejected: 'Odrzucone', cancelled: 'Wycofane' };
const COLORS = ['#c0322b', '#2e7d32', '#3f7fb5', '#c98a12', '#7b2d8e', '#0b7a75', '#a878dd', '#5a3a2e', '#d0578f', '#7a9e35'];
let rota = false, as = 0, B, S, G = null, tab = 'grafik', cur = null, sel = null, only = 0, DAY = null, people2 = false, es;
const adm = () => S.me.role === 'admin', U = id => S.users.find(u => u.id === id) || { name: '?', color: '#888' }, people = () => S.users.filter(u => u.active), workers = () => people().filter(u => planned(u) || S.shifts.some(s => s.user_id === u.id));
const local = () => new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' });

let tt; const toast = (m, bad) => { const t = $('#toast'); t.textContent = m; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(tt); tt = setTimeout(() => t.className = '', bad ? 6000 : 3000); };
async function api(path, b = {}) {
  $('#busy').className = 'on';
  try {
    let r; try { r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Grafik': '1' }, body: JSON.stringify(b) }); } catch { throw new Error('Brak połączenia z serwerem'); }
    const j = await r.json().catch(() => ({ error: 'Serwer nie odpowiada poprawnie' })); if (r.status === 401 && B?.in) { location.reload(); }
    if (!r.ok) throw new Error(j.error || 'Coś poszło nie tak'); return j;
  } finally { $('#busy').className = ''; }
}
const view = () => ({ ...span(), ...(as ? { as } : {}) }), span = () => tab === 'miesiac' || tab === 'raport' ? { from: R.monday(ym(cur) + '-01'), to: R.add(R.monday(R.monthEnd(ym(cur))), 6) } : { from: R.monday(cur), to: R.add(R.monday(cur), 6) };
async function act(name, b, ok) { if (as) throw new Error('To tylko podgląd. Tutaj nic nie zostanie wysłane.'); const r = await api('do', { name, b, view: view() }); S = r.state; render(); if (ok) toast(ok); return r.res; }
const load = async () => { S = (await api('do', { name: 'state', view: view() })).state; await loadDay(); render(); }, loadDay = async () => { if (tab === 'dzis') DAY = Object.values(await api('day', { date: cur, ...(as ? { as } : {}) })); };
const planned = u => u.sched ?? R.planned(u), doc = () => B.team.kind === 'doctors';
/** Czy osoba pasuje do filtra: numer osoby albo „s:specjalizacja”. */
const hit = id => !only || (typeof only === 'string' ? U(id).title === only.slice(2) : only === id);
const go = f => f().catch(e => toast(e.message, 1));

// ----- okna
function open(title, ...kids) { dlg.replaceChildren(h('div.f', null, h('h2', null, title), ...kids)); if (!dlg.open) dlg.showModal(); }
const close = () => dlg.close();
dlg.addEventListener('click', e => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } });
const F = (label, input) => h('label', null, label, input), inp = (name, value = '', p = {}) => h('input', { name, value, ...p }), chk = (name, label, on) => { const i = h('input', { type: 'checkbox', name }); i.checked = !!on; return h('label.c', null, i, label); };
const pick = (name, opts, v, p) => { const s = h('select', { name, ...p }, opts.map(([k, t]) => h('option', { value: k }, t))); if (v != null) s.value = v; return s; };
const time = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, mins = t => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
const hours = (s, e) => h('div.two', null, F('Od', inp('start', time(s), { type: 'time', required: true })), F('Do', inp('end', time(e), { type: 'time', required: true })));
function form(kids, send, submit, extra) {
  const pw = [kids].flat(9).flatMap(k => k?.querySelectorAll ? [...k.querySelectorAll('[type=password]')] : []), eye = pw.length > 0 && h('label.c', null, h('input', { type: 'checkbox', onchange: e => pw.forEach(i => { i.type = e.target.checked ? 'text' : 'password'; }) }), 'Pokaż hasło');
  const err = h('p.err', { role: 'alert' }), btn = h('button.b.p', null, submit);
  return h('form', { onsubmit: async e => { e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)); f.querySelectorAll('[type=checkbox][name]').forEach(x => d[x.name] = x.checked); if (d.start && d.end) { d.start = mins(d.start); d.end = mins(d.end) || 1440; } err.textContent = ''; btn.disabled = true; try { await send(d); } catch (x) { err.textContent = x.message; } btn.disabled = false; } }, kids, eye, err, h('div.end', null, extra, btn));
}
const cancelB = () => h('button.b', { type: 'button', onclick: close }, 'Anuluj');
function confirmD(title, text, label, f) { open(title, h('p', null, text), form([], async () => { await f(); close(); }, label, cancelB())); }

// ----- zmiana: dodawanie i edycja przez kierownika
const tpl = (room, slot, date) => S.template.find(t => t.room === room && t.slot === slot && t.dow === R.dow(date)) || S.template.find(t => t.room === room && t.slot === slot) || (slot === 'R' ? { start: 420, end: 900 } : { start: 720, end: 1200 });
const busyWhy = (u, date, id) => S.leaves.some(l => l.user_id === u.id && l.from <= date && date <= l.to) ? ' (wolne)' : S.shifts.some(s => s.user_id === u.id && s.date === date && s.id !== id) ? ' (ma już zmianę)' : '';
const roomsOpt = () => S.rooms.map(r => [r.name, `${B.team.unit} ${r.name}`.replace(new RegExp(`^${B.team.unit.replace(/\W/g, '.')} ${B.team.unit.replace(/\W/g, '.')}`), B.team.unit)]);
async function findSub(s) {
  const l = (await api('do', { name: 'candidates', b: { id: s.id } })).res, row = c => h('div.li', null, h('div.grow', null, h('b', null, c.name), h('div.sm.mut', null, [...c.no, ...c.warn].join(', ') || 'może przyjść, bez uwag', `. W tym tygodniu: ${R.hm(c.used)} h`)), !c.no.length && h('button.b.sm', { cls: c.warn.length ? '' : 'p', onclick: () => go(async () => { await act('shift', { ...s, user_id: c.id }, `Zastępstwo: ${c.name}`); close(); }) }, 'Wybierz'));
  open(`Zastępstwo za: ${U(s.user_id).name}`, h('p', null, day(s)), l.length ? h('div', null, l.map(row)) : h('p.mut', null, 'W zespole nie ma nikogo innego.'), h('div.end', null, h('button.b', { onclick: () => editShift(s) }, 'Wróć')));
}
function copyD() {
  const m = R.monday(cur), o = Array.from({ length: 9 }, (_, i) => R.add(m, 7 * (i + 1))).map(d => [d, `${R.shortDate(d)}–${R.shortDate(R.add(d, 6))}`]);
  open('Kopiuj tydzień', h('p', null, `Skopiuje zmiany z tygodnia ${R.shortDate(m)}–${R.shortDate(R.add(m, 6))}. Pominie święta, osoby na wolnym i miejsca już zajęte.`), form([F('Na tydzień', pick('to', o))], async d => { const r = await act('copyWeek', { from: m, to: d.to }); close(); cur = d.to; sel = null; await load(); toast(`Skopiowane: ${r.k}${r.skip ? `, pominięte: ${r.skip}` : ''}`); }, 'Kopiuj', cancelB()));
}
const newsD = () => open('Nowe ogłoszenie', form([F('Treść', h('textarea', { name: 'text', rows: 4, maxlength: 600, required: true }))], async d => { await act('news', d, 'Ogłoszenie wysłane do zespołu'); close(); }, 'Wyślij do zespołu', cancelB()));
/** Ogłoszenia z ostatnich dwóch tygodni. */
const newsV = n => S.news.filter(x => Date.now() - x.created < 14 * R.DAY).slice(0, n).map(x => h('div.note.news', null, h('span.grow', null, h('b', null, 'Ogłoszenie. '), x.text, h('span.sm.mut', null, ` ${x.who}, ${new Date(x.created).toLocaleDateString('pl', { day: 'numeric', month: 'long' })}`)), adm() && h('button.b', { onclick: () => go(() => act('newsDelete', { id: x.id }, 'Ogłoszenie usunięte')) }, 'Usuń')));
const shortD = () => open('Miejsca bez obsady', h('p.mut', null, 'Najbliższe 14 dni. Kliknij, żeby kogoś wpisać.'), h('div', null, S.short.slice(0, 60).map(g => h('div.li', null, h('span.grow', null, day(g)), h('button.b.sm', { onclick: () => editShift({ ...g }) }, 'Wpisz osobę')))), S.short.length > 60 && h('p.mut', null, `I jeszcze ${S.short.length - 60}.`), h('div.end', null, h('button.b', { onclick: close }, 'Zamknij')));
function editShift(s) {
  const t = s.id ? s : { ...tpl(s.room, s.slot, s.date), ...s };
  if (!people().length) return;
  open(s.id ? 'Zmiana' : 'Nowa zmiana', s.id && S.warnings[s.id] && h('div.hint', null, S.warnings[s.id].join('. ')), s.id && s.date >= S.today && h('button.b', { type: 'button', onclick: () => go(() => findSub(s)) }, 'Znajdź zastępstwo'), form([
    F('Osoba', pick('user_id', people().sort((a, b) => (a.max_hours === 0) - (b.max_hours === 0)).map(u => [u.id, u.name + busyWhy(u, s.date, s.id)]), s.user_id)),
    h('div.two', null, F('Dzień', inp('date', s.date, { type: 'date', required: true })), F(B.team.unit, pick('room', roomsOpt(), s.room))),
    F('Pora', pick('slot', [['R', 'Rano'], ['P', 'Popołudnie']], s.slot)), hours(t.start, t.end),
    F('Dopisek (np. rozliczenia)', inp('note', s.note || '', { maxlength: 80 })), chk('full', 'Zajmuje też popołudnie', s.full)
  ], async d => { await act('shift', { ...d, id: s.id, user_id: +d.user_id }, 'Zapisane'); close(); }, 'Zapisz',
    s.id ? h('button.b.del', { type: 'button', onclick: () => go(async () => { await act('shiftDelete', { id: s.id }, 'Zmiana usunięta'); close(); }) }, 'Usuń zmianę') : cancelB()));
}
function editGhost(g) {
  open('Podpowiedziana zmiana', h('p', null, `${R.DN[R.dow(g.date)]} ${R.shortDate(g.date)}, ${g.room}, ${R.span(g)}`), h('p.mut', null, g.why), form([F('Osoba', pick('user_id', people().map(u => [u.id, u.name + busyWhy(u, g.date) + (G.added.some(x => x !== g && x.date === g.date && x.user_id === u.id) ? ' (już podpowiedziana tego dnia)' : '')]), g.user_id))],
    async d => { if (g.user_id !== +d.user_id) { g.user_id = +d.user_id; g.why = 'Wybrane ręcznie'; } render(); close(); }, 'Zostaw', h('button.b.del', { type: 'button', onclick: () => { G.added = G.added.filter(x => x !== g); render(); close(); } }, 'Odrzuć tę')));
}
function askSuggest() {
  const m = ym(cur), nx = ym(R.add(R.monthEnd(m), 1)), mon = R.monday(cur);
  open('Podpowiedz grafik', h('p.mut', null, doc() ? 'Wpisze lekarzy według ich stałych godzin przyjęć. Pominie święta i osoby na wolnym.' : 'Uzupełni tylko puste miejsca. Pominie święta i osoby na wolnym, zachowa 11 godzin odpoczynku i normę tygodnia.'), form([
    F('Okres', pick('p', [['w', `Tydzień ${R.shortDate(mon)}–${R.shortDate(R.add(mon, 6))}`], ['m', ymName(m)], ['n', ymName(nx)]], tab === 'miesiac' ? 'm' : 'w')),
    !doc() && F('Jak zmieniać rano i popołudnie', pick('mode', [['own', 'Według ustawień każdej osoby'], ['daily', 'Wszyscy co dzień na zmianę'], ['weekly', 'Wszyscy co tydzień na zmianę']]))
  ], async d => {
    const [from, to] = d.p === 'w' ? [mon, R.add(mon, 6)] : d.p === 'm' ? [m + '-01', R.monthEnd(m)] : [nx + '-01', R.monthEnd(nx)];
    const r = (await api('do', { name: 'suggest', b: { from, to, mode: d.mode || 'own' } })).res;
    if (!r.added.length) { toast(doc() ? 'Nic do wpisania. Sprawdź, czy lekarze mają ustawione godziny przyjęć.' : r.missing.length ? 'Nie ma kogo wstawić: wszyscy są zajęci lub mają pełną normę' : 'W tym okresie nie ma pustych miejsc'); return close(); }
    G = r; if (d.p === 'n') cur = r.added[0].date; close(); await load();
  }, 'Pokaż propozycję', cancelB()));
}

// ----- propozycje pracownika
const send = (b, m = 'Wysłane do kierownika') => act('request', b, m).then(close), msgF = () => F('Wiadomość (niewymagana)', h('textarea', { name: 'msg', rows: 2, maxlength: 500 }));
const day = s => `${R.DN[R.dow(s.date)]} ${R.shortDate(s.date)}, ${s.room}, ${R.span(s)}`;
function askLeave() { open('Poproś o wolne', form([F('Rodzaj', pick('kind', KIND.map(k => [k, k]))), h('div.two', null, F('Od', inp('from', S.today, { type: 'date', min: S.today, required: true })), F('Do', inp('to', S.today, { type: 'date', min: S.today, required: true }))), msgF()], d => send({ ...d, type: 'leave' }), 'Wyślij', cancelB())); }
function askMine(s) {
  const others = people().filter(u => u.id !== S.me.id && planned(u)), box = h('div.f');
  const show = async k => {
    if (k === 'hours') return box.replaceChildren(form([hours(s.start, s.end), msgF()], d => send({ ...d, type: 'hours', shift: s.id }), 'Wyślij', cancelB()));
    if (k === 'give') return box.replaceChildren(form([F('Komu', pick('to', others.map(u => [u.id, u.name]))), msgF()], d => send({ ...d, to: +d.to, type: 'give', shift: s.id }), 'Wyślij', cancelB()));
    const list = pick('other', [], null, { required: true }), fill = async id => { const l = (await api('do', { name: 'shiftsOf', b: { id: +id } })).res; list.replaceChildren(...l.map(x => h('option', { value: x.id }, day(x)))); if (!l.length) list.append(h('option', { value: '' }, 'Brak zaplanowanych zmian')); };
    const w = pick('w', others.map(u => [u.id, u.name]), null, { onchange: e => go(() => fill(e.target.value)) }); box.replaceChildren(form([F('Z kim', w), F('Za którą zmianę', list), msgF()], d => send({ type: 'swap', shift: s.id, other: +d.other, msg: d.msg }), 'Wyślij', cancelB())); if (others[0]) await fill(others[0].id);
  };
  open('Twoja zmiana', h('p', null, day(s)), F('Co proponujesz', pick('k', [['swap', 'Zamianę z inną osobą'], ['give', 'Oddanie zmiany'], ['hours', 'Inne godziny']], 'swap', { onchange: e => go(() => show(e.target.value)) })), box); go(() => show('swap'));
}
function askSwapWith(o) {
  const m = S.mine.filter(s => s.id !== o.id); if (!m.length) return toast('Nie masz zmiany, którą można zamienić');
  open(`Zamiana z: ${U(o.user_id).name}`, h('p', null, day(o)), form([F('Oddaję w zamian', pick('shift', m.map(s => [s.id, day(s)]))), msgF()], d => send({ type: 'swap', shift: +d.shift, other: o.id, msg: d.msg }), 'Wyślij', cancelB()));
}
const askTake = g => open('Weź wolne miejsce', h('p', null, `${R.DN[R.dow(g.date)]} ${R.shortDate(g.date)}, ${g.room}, ${R.SLOT[g.slot]}`), form([hours(g.start, g.end), msgF()], d => send({ ...d, type: 'take', date: g.date, room: g.room, slot: g.slot }), 'Zgłoś się', cancelB()));

// ----- widok tygodnia
/** Specjalizacja, o ile nie powtarza imienia. */
const extra = u => u.title && !u.name.includes(u.title) ? u.title : '';
function chip(s, cont, place) {
  const u = U(s.user_id), g = !s.id, w = !cont && !g && S.warnings[s.id], mine = !adm() && s.user_id === S.me.id;
  const e = h('button.chip', { type: 'button', c: u.color, cls: `${g ? 'ghost' : ''} ${mine ? 'me' : ''} ${w ? 'warn' : ''} ${cont ? 'cont' : ''} ${hit(s.user_id) ? '' : 'dim'}`, title: g ? s.why : w ? w.join('. ') : null, draggable: adm() && !g && !cont ? 'true' : null,
    onclick: () => g ? editGhost(s) : adm() ? editShift(s) : s.date < S.today ? toast('Ta zmiana już minęła') : mine ? askMine(s) : askSwapWith(s), ondragstart: e => { e.dataTransfer.setData('text/plain', s.id); e.dataTransfer.effectAllowed = 'move'; } },
    h('b', null, place ? (/^\d/.test(s.room) ? `${B.team.unit} ${s.room}` : s.room) : u.name), doc() && !place && extra(u) && h('i', null, u.title), h('span', null, cont ? `do ${R.hm(s.end)}` : R.span(s)), u.visit > 0 && h('i', null, `Wizyty: ${Math.floor((s.end - s.start) / u.visit)}`), s.note && !cont && h('i', null, s.note), w && h('span.w', null, w.length > 1 ? `Uwagi: ${w.length}` : w[0]));
  return e;
}
/** Kalendarz do wyboru dnia na telefonie: kolor pokazuje zmianę wybranej lub zalogowanej osoby. */
function dayPicker(ds, mo) {
  const id = only && typeof only === 'number' ? only : adm() ? 0 : S.me.id;
  return h('div.days', null, ds.map((d, i) => { const s = id && S.shifts.find(x => x.date === d && x.user_id === id); return h('button', { type: 'button', cls: `${R.dayInfo(d, S.days).closed ? 'off' : ''} ${mo && ym(d) !== ym(cur) ? 'out' : ''} ${s ? s.slot : ''}`, 'aria-pressed': String(d === sel), 'aria-label': `${R.DN[R.dow(d)]} ${R.shortDate(d)}`, onclick: () => { sel = d; render(); } }, i < 7 && R.DN[R.dow(d)], h('b', null, +d.slice(8))); }));
}
/** Miesiąc w tym samym układzie co tydzień: tydzień pod tygodniem. */
function weeks() {
  const v = view(), mo = tab === 'miesiac', ds = R.range(v.from, v.to), inM = d => !mo || ym(d) === ym(cur), out = [];
  if (!sel || !ds.includes(sel) || !inM(sel)) sel = ds.includes(S.today) && inM(S.today) ? S.today : ds.find(d => inM(d) && !R.dayInfo(d, S.days).closed) || ds.find(inM);
  for (let f = v.from; f <= v.to; f = R.add(f, 7)) out.push(weekTable(f, R.add(f, 6), inM));
  return [dayPicker(ds, mo), h('div', { cls: mo ? 'month' : '' }, out), adm() && h('p.sm.mut', null, people2 ? 'Kliknij zmianę, aby ją zmienić, albo puste pole, aby dodać nową.' : 'Kliknij zmianę, aby ją zmienić, albo przeciągnij ją w inne miejsce.')];
}
function weekTable(from, to, inM) {
  const v = { from, to }, ds = R.range(from, to), info = Object.fromEntries(ds.map(d => [d, R.dayInfo(d, S.days)])), all = [...S.shifts, ...(G ? G.added.filter(g => g.date >= v.from && g.date <= v.to) : [])];
  const can = d => adm() || (S.months.includes(ym(d)) && d >= S.today);
  const holes = R.gaps({ ...v, shifts: all, days: S.days, template: S.template }), cls = d => `${info[d].closed ? 'off' : ''} ${d === sel ? 'sel' : ''} ${inM(d) ? '' : 'out'}`;
  const cell = (d, r, sl) => {
    const l = all.filter(s => s.date === d && s.room === r.name && s.slot === sl), c = sl === 'P' ? all.filter(s => s.date === d && s.room === r.name && s.slot === 'R' && s.full) : [], g = holes.find(x => x.date === d && x.room === r.name && x.slot === sl);
    return h('td', { 'data-d': d, cls: cls(d), ...(adm() ? { ondragover: e => { e.preventDefault(); e.currentTarget.classList.add('over'); }, ondragleave: e => e.currentTarget.classList.remove('over'), ondrop: e => { e.preventDefault(); e.currentTarget.classList.remove('over'); const s = S.shifts.find(x => x.id === +e.dataTransfer.getData('text/plain')); if (!s || (s.date === d && s.room === r.name && s.slot === sl)) return; const t = s.slot === sl ? s : tpl(r.name, sl, d); go(() => act('shift', { ...s, date: d, room: r.name, slot: sl, start: t.start, end: t.end, full: s.slot === sl && s.full }, 'Przeniesione')); } } : {}) },
      l.map(s => chip(s)), c.map(s => chip(s, 1)), g && can(d) ? h('button.gap', { type: 'button', onclick: () => adm() ? editShift({ ...g }) : askTake(g) }, 'Brak osoby', h('br'), R.span(g)) : adm() && !l.length && !c.length && h('button.plus', { type: 'button', 'aria-label': `Dodaj zmianę: ${r.name}, ${R.SLOT[sl]}, ${R.shortDate(d)}`, onclick: () => editShift({ date: d, room: r.name, slot: sl }) }, '+'));
  };
  const byPerson = () => workers().filter(u => hit(u.id)).map(u => h('tr.who', { c: u.color }, h('th.rm.long', { colspan: 2, scope: 'row' }, u.name, extra(u) && h('span.sm.mut', null, u.title)), ds.map(d => { const l = all.filter(s => s.date === d && s.user_id === u.id).sort((a, b) => a.start - b.start), lv = S.leaves.find(x => x.user_id === u.id && x.from <= d && d <= x.to);
    return h('td', { 'data-d': d, cls: cls(d) }, l.map(s => { const c = chip(s, 0, 1); c.classList.add(s.slot); return c; }), lv && h('span.lv', null, lv.kind), adm() && !l.length && !lv && h('button.plus', { type: 'button', 'aria-label': `Dodaj zmianę: ${u.name}, ${R.shortDate(d)}`, onclick: () => editShift({ date: d, room: u.room || S.rooms[0].name, slot: u.rotation === 'P' ? 'P' : 'R', user_id: u.id }) }, '+')); })));
  return h('div.scroll.wkw', { cls: ds.includes(sel) ? 'has' : '' }, h('table.wk', null, h('colgroup', null, h('col.r'), h('col.s'), ds.map(d => h('col.d', { cls: info[d].closed && !info[d].label && !all.some(s => s.date === d) ? 'nar' : '' }))),
      h('thead', null, h('tr', null, people2 ? h('th', { colspan: 2 }, doc() ? 'Lekarz' : 'Osoba') : [h('th', null, B.team.unit), h('th')], ds.map(d => h('th', { 'data-d': d, cls: `${cls(d)} ${d === S.today ? 'today' : ''}` }, h('b', null, +d.slice(8)), `${R.DN[R.dow(d)]} `, info[d].label && h('span.hol', null, info[d].label))))),
      h('tbody', null, people2 ? byPerson() : S.rooms.flatMap(r => ['R', 'P'].map(sl => h('tr', { cls: sl }, sl === 'R' && (() => { const t = h('th.rm', { rowspan: 2, scope: 'rowgroup', cls: r.name.length > 5 ? 'long' : '' }, r.name); t.style.color = r.color; return t; })(), h('th.sl', { title: R.SLOT[sl] }, sl === 'R' ? 'rano' : 'pop.'), ds.map(d => cell(d, r, sl))))))));
}
// ----- widok miesiąca: rotacja osób
function month() {
  const ds = R.range(ym(cur) + '-01', R.monthEnd(ym(cur))), all = [...S.shifts, ...(G ? G.added : [])].filter(s => ym(s.date) === ym(cur));
  return [h('div.scroll', null, h('table.mo', null, h('thead', null, h('tr', null, h('th.nm', null, ''), ds.map(d => h('th', { cls: R.dayInfo(d, S.days).closed ? 'off' : '', title: R.dayInfo(d, S.days).label }, +d.slice(8), h('small', null, R.DN[R.dow(d)].slice(0, 2)))), ['Godz.', 'Rano', 'Pop.', 'Sob./nd.'].map(t => h('th.sum', null, t)))),
    h('tbody', null, workers().map(u => {
      const m = all.filter(s => s.user_id === u.id);
      return h('tr', null, h('th.nm', { scope: 'row', c: u.color }, u.name), ds.map(d => { const l = m.filter(s => s.date === d), s = l[0], lv = S.leaves.find(x => x.user_id === u.id && x.from <= d && d <= x.to);
        return h('td', { cls: R.dayInfo(d, S.days).closed ? 'off' : '' }, s ? h('button.q', { type: 'button', cls: `${s.full ? 'F' : s.slot} ${l.some(x => S.warnings[x.id]) ? 'warn' : ''}`, title: l.map(x => `${x.room}, ${R.span(x)}${x.note ? ', ' + x.note : ''}${S.warnings[x.id] ? '. ' + S.warnings[x.id].join('. ') : ''}`).join(' | '), onclick: () => !s.id ? editGhost(s) : adm() ? editShift(s) : (location.hash = 'grafik', cur = d, go(load)) }, s.room.length > 4 ? (s.slot === 'R' ? 'R' : 'P') : s.room) : lv && h('span.q.L', { title: lv.kind }, 'W')); }),
        [R.hm(m.reduce((a, s) => a + s.end - s.start, 0)), m.filter(s => s.slot === 'R').length, m.filter(s => s.slot === 'P').length, m.filter(s => R.dow(s.date) > 5).length].map(x => h('td.sum', null, String(x))));
    })))), h('div.key', null, h('span', { k: 'var(--am2)' }, 'rano'), h('span', { k: 'var(--pm2)' }, 'popołudnie'), h('span', { k: '#f1ebf2' }, 'dzień wolny'), adm() && h('span', { k: 'var(--hot)' }, 'obwódka: uwaga do zmiany'))];
}
/** Pierwsze kroki nowej firmy; znika, gdy wszystko zrobione. */
function steps() {
  const L = [['Dodaj osoby do zespołu', people().some(planned), () => location.hash = 'zespol'], doc() ? ['Ustaw godziny przyjęć lekarzy', people().some(u => u.pattern?.length), () => location.hash = 'zespol'] : ['Ustaw miejsca pracy i godziny', S.rooms.some(r => r.name !== 'Stanowisko 1'), () => location.hash = 'ustawienia'], ['Ułóż grafik lub kliknij „Podpowiedz grafik”', S.any, askSuggest], ['Udostępnij miesiąc zespołowi', S.months.length > 0, () => location.hash = 'miesiac'], ['Zaproś osoby linkiem', people().filter(u => u.email).length > 1, () => location.hash = 'zespol']];
  if (L.slice(0, 4).every(x => x[1])) return null; const next = L.findIndex(x => !x[1]);
  return h('div.steps', null, h('h2', null, 'Pierwsze kroki'), h('ol', null, L.map(([t, done, f], i) => h('li', { cls: done ? 'done' : '' }, h('span.grow', null, t, done && ' (gotowe)'), !done && h('button.b', { cls: i === next ? 'p' : '', onclick: f }, 'Przejdź')))));
}
function schedule() {
  const mo = tab === 'miesiac', v = view(), m = ym(cur), step = n => { cur = mo ? (n > 0 ? R.add(R.monthEnd(m), 1) : R.add(m + '-01', -1)) : R.add(cur, 7 * n); go(load); };
  const mons = mo ? [m] : [...new Set([ym(v.from), ym(v.to)])], hidden = mons.filter(x => !S.months.includes(x)), title = mo ? ymName(m) : `${+v.from.slice(8)}${ym(v.from) !== ym(v.to) ? ' ' + MOG[+v.from.slice(5, 7) - 1] : ''}–${+v.to.slice(8)} ${MOG[+v.to.slice(5, 7) - 1]} ${v.to.slice(0, 4)}`;
  const warn = S.shifts.filter(s => S.warnings[s.id]).length, pend = adm() ? S.requests.filter(r => r.status === 'pending').length : 0;
  return [h('div.top', null, h('h1', null, title), h('button.b.ico', { onclick: () => step(-1), 'aria-label': 'Wcześniej' }, '‹'), h('button.b', { onclick: () => { cur = S.today; sel = null; go(load); } }, 'Dziś'), h('button.b.ico', { onclick: () => step(1), 'aria-label': 'Później' }, '›'),
    mo && h('div.seg', { role: 'group', 'aria-label': 'Rodzaj widoku' }, [['Grafik', false], ['Rotacja', true]].map(([t, x]) => h('button', { type: 'button', 'aria-pressed': String(rota === x), onclick: () => { rota = x; render(); } }, t))),
    !(mo && rota) && h('div.seg', { role: 'group', 'aria-label': 'Układ' }, [['Miejsca', false], [doc() ? 'Lekarze' : 'Osoby', true]].map(([t, x]) => h('button', { type: 'button', 'aria-pressed': String(people2 === x), onclick: () => { people2 = x; render(); } }, t))),
    !(mo && rota) && (() => { const sp = [...new Set(workers().map(u => u.title).filter(Boolean))].sort(), s = pick('who', [[0, 'Wszyscy'], ...sp.map(t => ['s:' + t, `Tylko: ${t}`]), ...workers().map(u => [u.id, u.name])], only, { 'aria-label': 'Wyróżnij osobę', onchange: e => { only = e.target.value.startsWith('s:') ? e.target.value : +e.target.value; render(); } }); s.classList.add('b'); s.style.width = 'auto'; return s; })(),
    h('button.b', { onclick: () => print() }, 'Drukuj'), adm() ? h('button.b.p', { onclick: askSuggest }, 'Podpowiedz grafik') : h('button.b.p', { onclick: askLeave }, 'Poproś o wolne')),
    newsV(1), adm() && !mo && !G && steps(),
    adm() && !G && h('div.tools', null, S.undo && h('button.b.sm', { onclick: () => go(() => act('undo', {}, `Cofnięte: ${S.undo}`)) }, `Cofnij: ${S.undo}`), !mo && S.shifts.length > 0 && h('button.b.sm', { onclick: copyD }, 'Kopiuj tydzień'), S.short.length > 0 && h('button.b.sm.del', { onclick: shortD }, `Bez obsady w 14 dni: ${S.short.length}`)),
    pend > 0 && h('div.note.hot', null, h('b.grow', null, `Propozycje czekające na Twoją decyzję: ${pend}`), h('a.b', { href: '#propozycje' }, 'Zobacz')),
    G && h('div.note.am', null, h('span.grow', null, h('b', null, `Podpowiedziane zmiany: ${G.added.length}. `), G.missing.length ? `Miejsca bez obsady: ${G.missing.length}, bo nikt nie mieści się w normie godzin i odpoczynku.` : 'Wszystkie miejsca obsadzone.', ' Kliknij zmianę z przerywaną ramką, żeby ją poprawić.'), h('button.b', { onclick: () => { G = null; render(); } }, 'Odrzuć'), h('button.b.p', { onclick: () => go(async () => { const l = G.added.map(({ why, ...s }) => s); const g = G; G = null; try { const n = await act('bulk', { shifts: l }); toast(`Wstawione zmiany: ${n}`); } catch (e) { G = g; render(); throw e; } }) }, 'Wstaw do grafiku')),
    adm() && hidden.map(x => h('div.note', null, h('span.grow', null, `Zespół jeszcze nie widzi grafiku na ${ymName(x)}.`), h('button.b.p', { onclick: () => go(() => act('month', { ym: x, on: true }, 'Zespół widzi już grafik')) }, 'Udostępnij zespołowi'))),
    adm() && !hidden.length && mo && h('div.note', null, h('span.grow', null, 'Zespół widzi ten miesiąc.'), h('button.b', { onclick: () => go(() => act('month', { ym: m, on: false }, 'Miesiąc ukryty')) }, 'Ukryj')),
    adm() && warn > 0 && h('div.note.hot', null, h('span.grow', null, `Zmiany z uwagami w tym widoku: ${warn}. Są obwiedzione na czerwono.`)),
    !adm() && hidden.map(x => h('div.note', null, `Grafik na ${ymName(x)} jest jeszcze w przygotowaniu.`)),
    !adm() && !mo && S.mine.length > 0 && h('div.mine', { 'aria-label': 'Twoje najbliższe zmiany' }, S.mine.slice(0, 6).map(s => h('button', { cls: s.slot, onclick: () => askMine(s) }, `${R.DN[R.dow(s.date)]} ${R.shortDate(s.date)}`, h('b', null, R.span(s)), s.room))),
    mo && rota ? month() : weeks()];
}
// ----- propozycje
function requests() {
  const card = r => h('div.card', { cls: r.status === 'pending' ? 'wait' : '' }, h('div.row', null, h('h3.grow', null, adm() ? `${r.who}: ${r.summary}` : r.summary), h('span.st', { cls: r.status }, ST[r.status])),
    r.msg && h('p', null, `„${r.msg}”`), r.reply && h('p.mut', null, `Odpowiedź: ${r.reply}`), r.stale && h('ul', null, h('li', null, `${r.stale}. Tej propozycji nie można już zatwierdzić.`)), r.hints?.length > 0 && h('ul', null, r.hints.map(x => h('li', null, x))),
    h('p.mut.sm', null, new Date(r.created).toLocaleString('pl', { dateStyle: 'medium', timeStyle: 'short' })),
    r.status === 'pending' && (adm() ? (() => { const i = inp('r', '', { placeholder: 'Odpowiedź (niewymagana)', maxlength: 500, 'aria-label': 'Odpowiedź', id: 'odp' + r.id }); const d = ok => go(() => act('decide', { id: r.id, ok, reply: i.value }, ok ? 'Zatwierdzone, grafik zaktualizowany' : 'Odrzucone')); i.classList.add('grow'); i.style.flexBasis = '220px'; i.style.width = 'auto'; const p = h('div.row', null, i, h('button.b', { onclick: () => d(false) }, 'Odrzuć'), !r.stale && h('button.b.ok', { onclick: () => d(true) }, 'Zatwierdź')); p.style.marginTop = '12px'; return p; })()
      : h('p', null, h('button.b', { onclick: () => go(() => act('cancel', { id: r.id }, 'Wycofane')) }, 'Wycofaj'))));
  return [h('div.top', null, h('h1', null, 'Propozycje'), !adm() && h('button.b.p', { onclick: askLeave }, 'Poproś o wolne')), !adm() && h('div.note', null, 'Zamianę, oddanie zmiany lub inne godziny zgłosisz, klikając zmianę w grafiku.'),
    S.requests.length ? h('div.list', null, S.requests.map(card)) : h('p.mut', null, adm() ? 'Nie ma żadnych propozycji. Gdy ktoś coś zgłosi, zobaczysz to tutaj.' : 'Nie masz jeszcze żadnych propozycji.')];
}
// ----- zespół
function editUser(u) {
  open(u ? u.name : 'Nowa osoba', form([
    h('div.two', null, F('Imię', inp('name', u?.name, { required: true, maxlength: 40 })), F('Funkcja lub specjalizacja', inp('title', u?.title || '', { maxlength: 60 }))),
    F('Rotacja', pick('rotation', Object.entries(ROT), u?.rotation || (doc() ? 'fixed' : 'daily'))), h('div.two', null, F('Godzin w tygodniu', inp('max_hours', u?.max_hours ?? (doc() ? 0 : 40), { type: 'number', min: 0, max: 60, step: 0.5, required: true })), F('Stałe miejsce', pick('room', [['', 'Dowolne'], ...roomsOpt()], u?.room || ''))),
    doc() && F('Czas jednej wizyty w minutach (0: nie licz)', inp('visit', u ? u.visit || 0 : 20, { type: 'number', min: 0, max: 240 })), doc() && h('p.sm.mut', null, '0 godzin w tygodniu oznacza brak normy, na przykład przy kontrakcie.'),
    F('Kolor', inp('color', u?.color || COLORS[S.users.length % COLORS.length], { type: 'color' })), chk('role', 'Kierownik: może zmieniać grafik i zatwierdzać', u?.role === 'admin')
  ], async d => { const id = await act('user', { ...d, id: u?.id, visit: d.visit == null ? u?.visit || 0 : +d.visit, max_hours: +d.max_hours, role: d.role ? 'admin' : 'user' }, 'Zapisane'); if (u) close(); else if (d.rotation === 'fixed') patternD(S.users.find(x => x.id === id)); else await inviteD(S.users.find(x => x.id === id)); }, 'Zapisz',
    u && u.id !== S.me.id ? h('button.b.del', { type: 'button', onclick: () => confirmD(`Usunąć: ${u.name}?`, 'Przyszłe zmiany tej osoby znikną z grafiku, a jej konto przestanie działać w tym zespole. Przeszłe zmiany zostaną.', 'Usuń', () => act('userRemove', { id: u.id }, 'Usunięte')) }, 'Usuń z zespołu') : cancelB()));
}
async function inviteD(u) {
  const { token } = await api('invite', { id: u.id });
  linkD(u.email ? `Nowe hasło: ${u.name}` : `Zaproszenie: ${u.name}`, `Wyślij ten link tylko tej osobie. Ustawi sobie ${u.email ? 'nowe hasło' : 'e-mail i hasło'}. Link działa raz, przez 14 dni.`, token);
}
function linkD(title, txt, token) {
  const link = `${location.origin}/#zaproszenie-${token}`, i = inp('link', link, { readonly: true, onfocus: e => e.target.select() });
  open(title, h('p', null, txt), F('Link', i), h('div.end', null, h('button.b', { onclick: close }, 'Zamknij'), h('button.b.p', { onclick: async () => { try { await navigator.clipboard.writeText(link); } catch { i.focus(); i.select(); document.execCommand('copy'); } toast('Link skopiowany'); } }, 'Kopiuj link')));
}
const leaveD = u => open(`Wolne: ${u.name}`, form([F('Rodzaj', pick('kind', KIND.map(k => [k, k]))), h('div.two', null, F('Od', inp('from', S.today, { type: 'date', required: true })), F('Do', inp('to', S.today, { type: 'date', required: true })))], async d => { await act('leave', { ...d, user_id: u.id }, 'Zapisane'); close(); }, 'Zapisz', cancelB()));
/** Stałe godziny osoby, np. godziny przyjęć lekarza. */
function patternD(u) {
  let P = structuredClone(u.pattern || []); const WK = ['co tydzień', 'tygodnie nieparzyste', 'tygodnie parzyste'];
  const save = async p => { await act('pattern', { id: u.id, pattern: p }, 'Zapisane'); patternD(U(u.id)); };
  open(`Stałe godziny: ${u.name}`, P.length ? h('div', null, P.map((p, i) => h('div.li', null, h('span.grow', null, h('b', null, `${R.DN[p.dow]} ${R.span(p)}`), h('div.sm.mut', null, `${p.room}, ${WK[p.week]}`)), h('button.b.sm', { onclick: () => go(() => save(P.filter((_, j) => j !== i))) }, 'Usuń')))) : h('p.mut', null, 'Nie ma jeszcze żadnych godzin. Dodaj pierwsze poniżej.'),
    form([h('div.two', null, F('Dzień', pick('dow', [1, 2, 3, 4, 5, 6, 7].map(d => [d, R.DN[d]]))), F(B.team.unit, pick('room', roomsOpt(), u.room || P.at(-1)?.room || S.rooms[0].name))), hours(480, 720), F('Jak często', pick('week', WK.map((t, i) => [i, t]), 0))], d => save([...P, { dow: +d.dow, week: +d.week, room: d.room, start: d.start, end: d.end }]), 'Dodaj godziny', h('button.b', { type: 'button', onclick: close }, 'Gotowe')),
    P.length > 0 && h('p.sm.mut', null, 'Aby wpisać te godziny do grafiku, kliknij „Podpowiedz grafik”. Już wpisane zmiany się nie zmienią.'));
}
// ----- widok dnia: wszystkie grafiki firmy razem
function today() {
  const now = new Date().toLocaleTimeString('pl', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }), t = mins(now), isT = cur === S.today, L = DAY || [], every = L.flatMap(x => x.shifts || []), lo = Math.min(420, ...every.map(s => s.start)), hi = Math.max(1200, ...every.map(s => s.end)), lo2 = Math.floor(lo / 60) * 60, hi2 = Math.ceil(hi / 60) * 60, pc = m => (m - lo2) / (hi2 - lo2) * 100 + '%', step = n => { cur = R.add(cur, n); go(load); }, info = R.dayInfo(cur, S.days);
  const ticks = []; for (let m = lo2; m <= hi2; m += 120) ticks.push(m); const at = (e, l, w) => { e.style.left = pc(l); if (w) e.style.width = (w - l) / (hi2 - lo2) * 100 + '%'; return e; };
  return [h('div.top', null, h('h1', null, `${['', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'][R.dow(cur)]}, ${+cur.slice(8)} ${MOG[+cur.slice(5, 7) - 1]}`), h('button.b.ico', { onclick: () => step(-1), 'aria-label': 'Dzień wcześniej' }, '‹'), h('button.b', { onclick: () => { cur = S.today; go(load); } }, 'Dziś'), h('button.b.ico', { onclick: () => step(1), 'aria-label': 'Dzień później' }, '›'), (() => { const i = inp('dzien', cur, { type: 'date', 'aria-label': 'Wybierz dzień', onchange: e => { if (e.target.value) { cur = e.target.value; go(load); } } }); i.style.width = '170px'; return i; })()),
    newsV(5), adm() && h('div.tools', null, h('button.b.sm', { onclick: newsD }, 'Dodaj ogłoszenie')),
    info.closed && h('div.note.hot', null, `Dzień wolny${info.label ? ': ' + info.label : ''}`),
    L.map(x => h('section.day', null, h('div.row', null, h('h2.grow', null, x.name), x.shifts?.length > 0 && h('span.mut', null, isT ? `Teraz w pracy: ${x.shifts.filter(s => s.start <= t && t < s.end).length} z ${x.shifts.length}` : `Osoby: ${new Set(x.shifts.map(s => s.name)).size}`)),
      x.shifts === null ? h('p.mut', null, 'Grafik na ten miesiąc jest jeszcze w przygotowaniu.') : !x.shifts.length ? h('p.mut', null, 'Nikt nie jest wpisany na ten dzień.') : h('div.tl', null, h('div.ax', { 'aria-hidden': 'true' }, ticks.map(m => at(h('span', null, R.hm(m)), m))), x.shifts.map(s => h('div.tr', { cls: isT && s.start <= t && t < s.end ? 'now' : '' }, h('div', null, h('b', null, s.name), h('div.sm.mut', null, [extra(s), `${/^\d/.test(s.room) ? x.unit.toLowerCase() + ' ' : ''}${s.room}`].filter(Boolean).join(', '))), h('div.tk', null, isT && t > lo2 && t < hi2 && at(h('i.nw'), t), at(h('span.br', { c: s.color }, R.span(s), s.note && ` ${s.note}`), s.start, s.end)))))))];
}
// ----- raport godzin
function report() {
  const m = ym(cur), y = m.slice(0, 4), step = n => { cur = n > 0 ? R.add(R.monthEnd(m), 1) : R.add(m + '-01', -1); go(load); }, sum = (l, f) => l.reduce((a, s) => a + f(s), 0);
  const rows = workers().map(u => { const l = S.shifts.filter(s => s.user_id === u.id && ym(s.date) === m), n = R.monthNorm(u, m, S.leaves), work = sum(l, s => s.end - s.start);
    return { u, work, norm: n.min, R: l.filter(s => s.slot === 'R').length, P: l.filter(s => s.slot === 'P').length, W: l.filter(s => R.dow(s.date) > 5).length, v: u.visit ? sum(l, s => Math.floor((s.end - s.start) / u.visit)) : 0, off: Array.from({ length: 12 }, (_, i) => R.monthNorm(u, `${y}-${String(i + 1).padStart(2, '0')}`, S.leaves).off).reduce((a, b) => a + b, 0) }; });
  const top = Math.max(1, ...rows.map(r => Math.max(r.work, r.norm))), d = r => r.work - r.norm, sg = v => (v > 0 ? '+' : v < 0 ? '−' : '') + R.hm(Math.abs(v)), head = ['Osoba', 'Godziny', 'Norma', 'Różnica', 'Rano', 'Popołudnia', 'Soboty i niedziele', `Urlop w ${y}`, ...(doc() ? ['Wizyty'] : [])];
  const cells = r => [r.u.name, R.hm(r.work), r.norm ? R.hm(r.norm) : 'brak', r.norm ? sg(d(r)) : '', r.R, r.P, r.W, r.off, ...(doc() ? [r.v] : [])];
  return [h('div.top', null, h('h1', null, `Raport: ${ymName(m)}`), h('button.b.ico', { onclick: () => step(-1), 'aria-label': 'Wcześniej' }, '‹'), h('button.b.ico', { onclick: () => step(1), 'aria-label': 'Później' }, '›'), h('button.b.p', { onclick: () => go(async () => { const safe = x => /^[=+@-]/.test(x) && !/^[+−]?\d/.test(x) ? "'" + x : x; try { await navigator.clipboard.writeText([head, ...rows.map(cells)].map(r => r.map(x => safe(String(x))).join('\t')).join('\n')); } catch { throw new Error('Przeglądarka nie pozwoliła skopiować'); } toast('Skopiowane. Wklej w Excelu.'); }) }, 'Kopiuj do Excela')),
    h('p.mut', null, 'Norma: dni robocze po 8 godzin, bez świąt i dni urlopu, w proporcji do etatu. Kreska na pasku pokazuje normę.'),
    h('div.rep', null, rows.map(r => { const bar = h('i', { c: r.u.color }), mk = r.norm ? h('em') : null; bar.style.width = r.work / top * 100 + '%'; if (mk) mk.style.left = r.norm / top * 100 + '%';
      return h('div.rr', null, h('b', null, r.u.name), h('div.rb', { 'aria-hidden': 'true' }, bar, mk), h('div.rn', null, h('b', null, `${R.hm(r.work)} h`), r.norm > 0 && h('span', { cls: d(r) > 0 ? 'over' : '' }, ` z ${R.hm(r.norm)} (${sg(d(r))})`)), h('div.sm.mut', null, [`rano ${r.R}`, `popołudnia ${r.P}`, `soboty i niedziele ${r.W}`, `urlop w ${y}: ${r.off} dni`, r.v && `wizyty ${r.v}`].filter(Boolean).join(', '))); }))];
}
function teamV() {
  return [h('div.top', null, h('h1', null, 'Zespół'), h('button.b.p', { onclick: () => editUser() }, 'Dodaj osobę')), h('div.ppl', null, people().map(u => h('div.per', null,
    h('div.row', null, h('span.dot', { c: u.color }, u.name[0]), h('div.grow', null, h('h3', null, u.name), h('div.sm.mut', null, [u.title, u.role === 'admin' && 'Kierownik'].filter(Boolean).join(', ')))),
    h('div.sm', null, u.max_hours && u.rotation !== 'fixed' ? `${ROT[u.rotation]}. ${String(u.max_hours).replace('.', ',')} h w tygodniu${u.room ? `, stałe miejsce: ${u.room}` : ''}.` : u.rotation === 'fixed' ? `${ROT.fixed}: ${u.pattern?.length ? u.pattern.map(p => `${R.DN[p.dow]} ${R.span(p)}${p.week ? (p.week === 1 ? ' (nieparz.)' : ' (parz.)') : ''}`).join(', ') : 'jeszcze nieustawione'}.` : 'Bez zmian w grafiku.'), u.rotation === 'fixed' && h('button.b.sm', { cls: u.pattern?.length ? '' : 'p', onclick: () => patternD(u) }, doc() ? 'Godziny przyjęć' : 'Ustaw stałe godziny'),
    S.leaves.filter(l => l.user_id === u.id && l.to >= S.today).map(l => h('div.row.sm', null, h('span.grow', null, `${l.kind}: ${R.shortDate(l.from)}${l.to > l.from ? '–' + R.shortDate(l.to) : ''}`), h('button.b.sm', { onclick: () => go(() => act('leaveDelete', { id: l.id }, 'Wolne usunięte')) }, 'Usuń'))),
    h('div.sm.mut', null, u.email || 'Nie ma jeszcze konta'), h('div.row', null, h('button.b.sm', { onclick: () => editUser(u) }, 'Edytuj'), h('button.b.sm', { onclick: () => leaveD(u) }, 'Wpisz wolne'), u.id !== S.me.id && h('button.b.sm', { onclick: () => { as = u.id; only = 0; tab = 'grafik'; history.replaceState(null, '', '#grafik'); go(load); } }, 'Podgląd'), u.id !== S.me.id && h('button.b.sm', { onclick: () => go(() => inviteD(u)) }, u.email ? 'Nowe hasło' : 'Zaproś')))))];
}
// ----- ustawienia
function settings() {
  const y = +S.today.slice(0, 4), sun = S.days.some(d => d.date === 'sun'), hol = [...Object.entries(R.holidays(y)), ...Object.entries(R.holidays(y + 1))].filter(([d]) => d >= S.today && !S.days.some(x => x.date === d)).sort().slice(0, 14);
  const editT = (r, sl, dw, t) => open(`${r.name}, ${R.SLOT[sl]}, ${R.DN[dw]}`, form([hours(t?.start ?? tpl(r.name, sl, '2024-01-01').start, t?.end ?? tpl(r.name, sl, '2024-01-01').end)], async d => { await act('template', { room: r.name, slot: sl, dow: dw, start: d.start, end: d.end }, 'Zapisane'); close(); }, 'Potrzebna osoba', t ? h('button.b.del', { type: 'button', onclick: () => go(async () => { await act('template', { room: r.name, slot: sl, dow: dw, off: true }, 'Zapisane'); close(); }) }, 'Nikt niepotrzebny') : cancelB()));
  const dayD = () => open('Dodaj wyjątek', form([F('Dzień', inp('date', S.today, { type: 'date', required: true })), F('Opis', inp('label', '', { maxlength: 60, placeholder: 'np. inwentaryzacja' })), F('Tego dnia', pick('closed', [['1', 'mamy wolne'], ['0', 'pracujemy mimo święta']]))], async d => { await act('day', { ...d, closed: d.closed === '1' }, 'Zapisane'); close(); }, 'Zapisz', cancelB()));
  const dw = sun ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6];
  return [h('div.top', null, h('h1', null, 'Ustawienia')),
    h('section', null, h('h2', null, doc() ? 'Gabinety i dyżury do obsadzenia' : 'Kiedy i gdzie potrzebne są osoby'), h('p.mut', null, doc() ? 'Godziny przyjęć ustawiasz przy lekarzu w zakładce „Zespół”. Tutaj możesz dodatkowo zaznaczyć miejsca, które zawsze muszą być obsadzone.' : 'Z tego korzysta podpowiadanie grafiku. Kliknij pole, aby ustawić godziny.'), h('div.scroll', null, h('table.tp', null, h('thead', null, h('tr', null, h('th', null, B.team.unit), dw.map(d => h('th', null, R.DN[d])))), h('tbody', null, S.rooms.flatMap(r => ['R', 'P'].map(sl => h('tr', null, h('th', null, `${r.name}, ${R.SLOT[sl]}`), dw.map(d => { const t = S.template.find(x => x.room === r.name && x.slot === sl && x.dow === d); return h('td', null, h('button', { cls: t ? 'on ' + sl : '', onclick: () => editT(r, sl, d, t) }, t ? R.span(t) : 'nikt')); }))))))),
      h('div.row', { style: null }, h('button.b', { onclick: () => open('Nowe miejsce pracy', form([F('Nazwa lub numer', inp('name', '', { required: true, maxlength: 20 })), F('Kolor', inp('color', '#5b2a5e', { type: 'color' }))], async d => { await act('room', d, 'Dodane'); close(); }, 'Dodaj', cancelB())) }, 'Dodaj miejsce'), S.rooms.length > 1 && h('button.b', { onclick: () => open('Usuń miejsce pracy', form([F('Które', pick('name', roomsOpt()))], async d => { await act('roomDelete', d, 'Usunięte'); close(); }, 'Usuń', cancelB())) }, 'Usuń miejsce'))),
    h('section', null, h('h2', null, 'Dni wolne'), h('p.mut', null, 'Niedziele i polskie święta są wolne automatycznie. Możesz dodać własny dzień wolny albo zaznaczyć, że w święto pracujecie.'),
      S.days.filter(d => d.date !== 'sun').sort((a, b) => a.date.localeCompare(b.date)).map(d => h('div.li', null, h('b', null, `${R.shortDate(d.date)}.${d.date.slice(0, 4)}`), h('span.grow', null, `${d.label || 'Wyjątek'}: ${d.closed ? 'wolne' : 'pracujemy'}`), h('button.b.sm', { onclick: () => go(() => act('dayDelete', { date: d.date }, 'Usunięte')) }, 'Usuń'))),
      hol.map(([d, n]) => h('div.li', null, h('b', null, `${R.shortDate(d)}.${d.slice(0, 4)}`), h('span.grow', null, `${n}${R.dow(d) === 6 ? ' (sobota: pracownikom na etacie należy się inny dzień wolny)' : ''}`), h('button.b.sm', { onclick: () => go(() => act('day', { date: d, label: n, closed: false }, 'Ten dzień jest pracujący')) }, 'Pracujemy'))),
      h('div.row', null, h('button.b', { onclick: dayD }, 'Dodaj wyjątek'), h('button.b', { onclick: () => go(() => sun ? act('dayDelete', { date: 'sun' }, 'Niedziele są wolne') : act('day', { date: 'sun', closed: false, label: '' }, 'Niedziele są pracujące')) }, sun ? 'Nie pracujemy w niedziele' : 'Pracujemy w niedziele'))),
    h('section', null, h('h2', null, 'Grafiki'), h('p.mut', null, 'Możesz prowadzić kilka osobnych grafików, na przykład dla rejestracji i dla lekarzy. Każdy ma własny zespół i ustawienia. Przełączasz je na górze strony.'),
      h('div.row', null, h('button.b', { onclick: () => open('Nazwa grafiku', form([F('Nazwa', inp('name', B.team.name, { required: true, maxlength: 60 })), F('Miejsce pracy nazywa się', inp('unit', B.team.unit, { required: true, maxlength: 20 })), chk('shared', 'Inne zespoły firmy widzą ten grafik w widoku „Dziś”', B.team.shared)], async d => { await api('teamEdit', d); await boot(); close(); }, 'Zapisz', cancelB())) }, 'Nazwa i widoczność'),
        h('button.b', { onclick: () => open('Nowy grafik', form([F('Nazwa', inp('name', '', { required: true, maxlength: 60, placeholder: 'np. Lekarze' })), F('Rodzaj', pick('kind', [['staff', 'Zmiany rano i po południu'], ['doctors', 'Lekarze: stałe godziny przyjęć']])), F('Miejsce pracy nazywa się', inp('unit', B.team.unit, { required: true, maxlength: 20 }))], async d => { await api('teamNew', d); location.hash = 'zespol'; G = null; only = 0; await boot(); close(); }, 'Utwórz', cancelB())) }, 'Dodaj nowy grafik'))),
    h('section', null, h('h2', null, 'Ostatnie zmiany'), S.log.length ? S.log.slice(0, 25).map(l => h('div.li.sm', null, h('span.mut', null, new Date(l.created).toLocaleString('pl', { dateStyle: 'short', timeStyle: 'short' })), h('span.grow', null, `${l.who}: ${l.text}`))) : h('p.mut', null, 'Jeszcze nic się nie zmieniło.'))];
}
// ----- dzwonek i konto
// ----- instalacja jako ikona na telefonie lub komputerze
let ask = null;
const web = () => 'serviceWorker' in navigator && isSecureContext, installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (web()) navigator.serviceWorker.register('sw.js').catch(() => { });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; }); addEventListener('appinstalled', () => { ask = null; document.querySelectorAll('.inst').forEach(b => { b.hidden = true; }); toast('Ikona „Grafik” jest gotowa'); });
const installB = cls => web() && h('button', { type: 'button', cls: 'inst ' + cls, hidden: installed() ? true : null, onclick: () => go(install) }, 'Zainstaluj');
async function install() {
  if (ask) { const a = ask; ask = null; await a.prompt(); return; }
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  open('Zainstaluj Grafik', h('ol', null, (ios ? ['Otwórz tę stronę w Safari.', 'Dotknij przycisku udostępniania (kwadrat ze strzałką w górę).', 'Wybierz „Do ekranu początkowego”, a potem „Dodaj”.', 'Otwórz Grafik z nowej ikony i zaloguj się.'] : ['Otwórz tę stronę w Chrome.', 'Otwórz menu przeglądarki (trzy kropki).', 'Wybierz „Zainstaluj aplikację” albo „Dodaj do ekranu głównego”.']).map(t => h('li', null, t))), h('div.end', null, h('button.b', { onclick: close }, 'Zamknij')));
}
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && isSecureContext;
async function pushOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Powiadomienia są zablokowane w ustawieniach przeglądarki');
  const r = await navigator.serviceWorker.ready, raw = atob(B.vapid.replace(/-/g, '+').replace(/_/g, '/')), sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) });
  await api('push', { sub: sub.toJSON() }); toast('Powiadomienia włączone na tym urządzeniu');
}
const mySub = async () => pushOK() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;
async function bell() {
  if (as) return toast('Powiadomienia widzi tylko ta osoba'); const list = S.notifs, on = await mySub().catch(() => null);
  open('Powiadomienia', !on && (pushOK() ? h('button.b.p', { onclick: () => go(async () => { await pushOn(); close(); }) }, 'Włącz na tym urządzeniu') : h('p.mut.sm', null, isSecureContext ? 'Na iPhonie najpierw dodaj tę stronę do ekranu początkowego i otwórz ją stamtąd. Wtedy będzie można włączyć powiadomienia.' : 'Powiadomienia na telefon zadziałają, gdy strona będzie miała adres https.')),
    list.length ? list.map(n => h('div', null, h(n.read ? 'span' : 'b', null, n.text), h('div.sm.mut', null, new Date(n.created).toLocaleString('pl', { dateStyle: 'medium', timeStyle: 'short' })))) : h('p.mut', null, 'Nie ma nowych powiadomień.'), h('div.end', null, h('button.b', { onclick: close }, 'Zamknij')));
  if (list.some(n => !n.read)) go(() => act('read', {}));
}
function account() {
  open('Konto', h('p', null, `${S.me.name}, ${B.email}`), form([F('Obecne hasło', inp('old', '', { type: 'password', autocomplete: 'current-password', required: true })), F('Nowe hasło (co najmniej 8 znaków)', inp('password', '', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true }))], async d => { await api('password', d); close(); toast('Hasło zmienione'); listen(); }, 'Zmień hasło', h('button.b', { type: 'button', onclick: () => go(async () => { const s = await mySub().catch(() => null); await api('logout', { endpoint: s?.endpoint }); await s?.unsubscribe(); location.hash = ''; location.reload(); }) }, 'Wyloguj')));
}
// ----- ekran wejścia
function auth(kind, inv, typed) {
  const pic = h('div.pic', null, h('h1', null, inv?.team || 'Grafik, który sam pilnuje rotacji'), h('div.rot', { 'aria-hidden': 'true' }, 'RPRPRPRPRPRPRPR'.split('').map(x => h('i', { cls: x }))));
  const pw = (l, a) => F(l, inp('password', '', { type: 'password', autocomplete: a, required: true, minlength: a === 'new-password' ? 8 : null })), mail = v => F('E-mail', inp('email', v || '', { type: 'email', autocomplete: 'username', required: true, readonly: v ? true : null }));
  const link = (t, k) => h('button.b', { type: 'button', onclick: () => auth(k) }, t), done = async () => { history.replaceState(null, '', '/'); await boot(); };
  const f = kind === 'invite' ? form([h('h2', null, `Cześć, ${inv.name}!`), h('p.mut', null, inv.email ? 'Ustaw nowe hasło.' : 'Podaj e-mail i wymyśl hasło. Jeśli masz już tu konto, wpisz swoje dotychczasowe hasło.'), mail(inv.email), pw('Hasło (co najmniej 8 znaków)', 'new-password')], async d => { await api('accept', { ...d, token: inv.token }); await done(); }, 'Wejdź do grafiku')
    : kind === 'forgot' ? form([h('h2', null, 'Nie pamiętam hasła'), h('p.mut', null, 'Wpisz e-mail, którym się logujesz. Wyślemy na niego link do ustawienia nowego hasła.'), F('E-mail', inp('email', typed || '', { type: 'email', autocomplete: 'username', required: true }))], async d => { await api('forgot', d); auth('sent', null, d.email.trim()); }, 'Wyślij link', link('Wróć do logowania', 'login'))
    : kind === 'sent' ? h('form', { onsubmit: e => e.preventDefault() }, h('h2', null, 'Sprawdź pocztę'), h('p', null, `Jeśli ${typed} ma tu konto, za chwilę przyjdzie link do ustawienia nowego hasła. Działa raz, przez godzinę.`), h('p.mut', null, 'Nic nie przyszło? Zajrzyj do spamu albo poproś kierownika o nowy link.'), h('div.end', null, link('Wróć do logowania', 'login')))
    : kind === 'reset' ? form([h('h2', null, inv.op ? 'Nowe hasło administratora' : 'Nowe hasło'), h('p.mut', null, 'Po zapisaniu wejdziesz od razu. Na innych urządzeniach trzeba będzie zalogować się ponownie.'), pw('Nowe hasło (co najmniej 8 znaków)', 'new-password')], async d => { if ((await api('reset', { ...d, token: inv.token })).op) { history.replaceState(null, '', '#klienci'); return clients(); } await done(); }, 'Zapisz hasło')
    : kind === 'signup' ? form([h('h2', null, 'Nowa firma'), F('Nazwa firmy', inp('firm', '', { required: true, maxlength: 60 })), F('Twoje imię', inp('name', '', { required: true, maxlength: 40 })), mail(), pw('Hasło (co najmniej 8 znaków)', 'new-password'), B.code && F('Kod dostępu', inp('code', '', { required: true, autocomplete: 'off' }))], async d => { await api('signup', d); await done(); }, 'Załóż', link('Mam już konto', 'login'))
      : form([h('h2', null, 'Zaloguj się'), mail(), pw('Hasło', 'current-password'), h('div', null, h('button.b.sm', { type: 'button', onclick: () => auth('forgot', null, f.elements.email.value) }, 'Nie pamiętam hasła'))], async d => { if ((await api('login', d)).op) { history.replaceState(null, '', '#klienci'); return clients(); } await done(); }, 'Zaloguj', [link('Nowa firma', 'signup'), installB('b')]);
  if (kind === 'login') f.append(h('p.adml', null, h('button.b', { type: 'button', onclick: () => { location.hash = 'klienci'; } }, 'Wejdź jako administrator')));
  app.replaceChildren(h('div.auth', null, pic, f)); f.querySelector('input:not([readonly])')?.focus();
}
const TABS = { dzis: ['Dziś', today], grafik: ['Tydzień', schedule], miesiac: ['Miesiąc', schedule], propozycje: ['Propozycje', requests], zespol: ['Zespół', teamV, 1], raport: ['Raport', report, 1], ustawienia: ['Ustawienia', settings, 1] };
function render() {
  if (!adm() && TABS[tab][2]) tab = 'grafik';
  const keep = document.activeElement?.id, typed = Object.fromEntries([...app.querySelectorAll('main input[id]')].map(i => [i.id, i.value])), sc = app.querySelector('.scroll')?.scrollLeft || 0;
  const un = S.notifs.filter(n => !n.read).length, pend = S.requests.filter(r => r.status === 'pending').length; document.title = `${adm() && pend ? `(${pend}) ` : un ? `(${un}) ` : ''}Grafik`;
  app.replaceChildren(as ? h('div.prev', null, h('span', null, `Podgląd: tak widzi stronę ${S.me.name}`), h('button.b', { onclick: () => { as = 0; location.hash = 'zespol'; go(load); } }, 'Zakończ podgląd')) : B.admin ? h('div.prev.adm', null, h('span', null, `Administrator w grafiku: ${B.team.name}`), h('button.b', { onclick: () => go(async () => { await api('opExit'); location.hash = 'klienci'; }) }, 'Wróć do panelu')) : '', h('header', null, h('div.bar', null, h('div.logo', null, B.teams.length > 1 ? pick('team', B.teams.map(t => [t.id, t.name]), B.team.id, { 'aria-label': 'Wybierz grafik', onchange: e => go(async () => { await api('switch', { team: +e.target.value }); G = null; only = 0; await boot(); }) }) : B.team.name),
    h('nav', null, Object.entries(TABS).filter(([, t]) => !t[2] || adm()).map(([k, t]) => h('a', { href: '#' + k, 'aria-current': k === tab ? 'page' : null }, t[0], k === 'propozycje' && pend > 0 && h('span.n', null, pend)))),
    installB('hb'), h('button.hb', { onclick: () => go(bell) }, 'Alerty', un > 0 && h('span.n', null, un)), h('button.hb', { onclick: () => as ? toast('To tylko podgląd') : B.admin ? toast('Jesteś tu jako administrator') : account() }, S.me.name))), h('main', null, TABS[tab][1]()));
  for (const [i, v] of Object.entries(typed)) { const e = document.getElementById(i); if (e) e.value = v; } if (keep) document.getElementById(keep)?.focus(); const s = app.querySelector('.scroll'); if (s) s.scrollLeft = sc;
}
// ----- panel administratora strony
/** Dostępy firmy: kto ma konto, zaproszenia, role, odbieranie dostępu. */
async function accessD(c) {
  const { teams } = await api('opAccess', { id: c.id }), back = () => go(async () => { await clients(); await accessD(c); });
  const show = (t, u, token) => { linkD(u.email ? `Nowe hasło: ${u.name}` : `Zaproszenie: ${u.name}`, `Wyślij ten link tylko tej osobie. Ustawi sobie ${u.email ? 'nowe hasło' : 'e-mail i hasło'}. Link działa raz, przez 14 dni.`, token); $('#dlg .end').prepend(h('button.b', { type: 'button', onclick: back }, 'Wróć do listy')); };
  const addP = t => open(`Nowa osoba: ${t.name}`, form([F('Imię', inp('name', '', { required: true, maxlength: 40 })), F(t.kind === 'doctors' ? 'Specjalizacja' : 'Funkcja (niekoniecznie)', inp('title', '', { maxlength: 60 })), F('Rola', pick('role', [['user', t.kind === 'doctors' ? 'Lekarz' : 'Pracownik'], ['admin', 'Kierownik: zmienia grafik i zatwierdza']]))], async d => { const r = await api('opPerson', { ...d, team: t.id }); show(t, { name: d.name }, r.token); }, 'Dodaj i pokaż link', h('button.b', { type: 'button', onclick: back }, 'Wróć')));
  const row = (t, u) => h('div.li.acc', null, h('div.grow', null, h('b', null, u.name), u.role === 'admin' && h('span.tag', null, 'Kierownik'), h('div.sm.mut', null, u.email ? `Ma konto: ${u.email}` : u.invited ? `Zaproszenie czeka, ważne do ${new Date(u.invited).toLocaleDateString('pl')}` : 'Bez dostępu')),
    h('div.row', null, h('button.b.sm', { cls: u.email ? '' : 'p', onclick: () => go(async () => show(t, u, (await api('opInvite', { team: t.id, user: u.id })).token)) }, u.email ? 'Nowe hasło' : u.invited ? 'Nowy link' : 'Daj dostęp'),
      (u.role !== 'admin' || t.users.filter(x => x.role === 'admin').length > 1) && h('button.b.sm', { onclick: () => go(async () => { await api('opRole', { team: t.id, user: u.id, role: u.role === 'admin' ? 'user' : 'admin' }); toast('Zapisane'); await accessD(c); }) }, u.role === 'admin' ? 'Zmień na pracownika' : 'Zrób kierownikiem'),
      !!(u.email || u.invited) && h('button.b.sm.del', { onclick: () => open(`Odebrać dostęp: ${u.name}?`, h('p', null, 'Ta osoba od razu straci wejście do tego grafiku. Jej zmiany w grafiku zostaną. Dostęp możesz później nadać ponownie.'), form([], async () => { await api('opRevoke', { team: t.id, user: u.id }); toast('Dostęp odebrany'); back(); }, 'Odbierz dostęp', h('button.b', { type: 'button', onclick: back }, 'Wróć'))) }, 'Odbierz dostęp')));
  open(`Dostępy: ${c.name}`, teams.map(t => h('section.accs', null, h('div.row', null, h('h3.grow', null, t.name), h('button.b.sm', { onclick: () => addP(t) }, 'Dodaj osobę')), t.users.map(u => row(t, u)))), h('div.end', null, h('button.b', { onclick: close }, 'Zamknij')));
}
const opPassD = m => open('Moje konto administratora', form([F('E-mail do logowania', inp('email', m, { type: 'email', required: true, autocomplete: 'username' })), F('Obecne hasło', inp('old', '', { type: 'password', autocomplete: 'current-password', required: true })), F('Nowe hasło (puste: bez zmiany)', inp('password', '', { type: 'password', autocomplete: 'new-password', minlength: 8 }))], async d => { await api('opPassword', d); close(); await clients(); toast('Zapisane'); }, 'Zapisz', [m && h('button.b', { type: 'button', onclick: () => go(async () => { await api('forgot', { email: m }); close(); toast(`Link do nowego hasła wysłany na ${m}`); }) }, 'Nie pamiętam hasła'), cancelB()]));
async function clients() {
  es?.close(); S = null; const t = location.hash.slice(9), O = await api('opState'); document.title = 'Administrator';
  if (!O.in) {
    const f = O.setup ? form([h('h2', null, 'Panel administratora'), h('p.mut', null, t ? 'Ustaw hasło administratora.' : 'Wklej cały link startowy od osoby, która prowadzi serwer. Ma w środku słowo „klienci-”.'), !t && F('Link startowy', inp('code', '', { required: true, autocomplete: 'off' })), F('Twój e-mail', inp('email', '', { type: 'email', required: true, autocomplete: 'username' })), F('Hasło (co najmniej 8 znaków)', inp('password', '', { type: 'password', minlength: 8, required: true, autocomplete: 'new-password' }))], async d => { await api('opSetup', { ...d, code: t || d.code.trim().split('klienci-').pop() }); history.replaceState(null, '', '#klienci'); await clients(); }, 'Ustaw hasło')
      : form([h('h2', null, 'Panel administratora'), h('p.mut', null, 'Wejście samym hasłem. Gdy dodasz e-mail w „Moje konto”, zalogujesz się też na zwykłym ekranie.'), F('Hasło administratora', inp('password', '', { type: 'password', required: true, autocomplete: 'current-password' }))], async d => { await api('opLogin', d); history.replaceState(null, '', '#klienci'); await clients(); }, 'Zaloguj', [h('button.b', { type: 'button', onclick: () => go(async () => { B = await api('boot'); history.replaceState(null, '', '/'); auth('forgot'); }) }, 'Nie pamiętam hasła'), h('button.b', { type: 'button', onclick: () => { history.replaceState(null, '', '/'); go(boot); } }, 'Logowanie pracowników')]);
    return app.replaceChildren(h('div.auth', null, h('div.pic', null, h('h1', null, 'Firmy korzystające z grafiku'), h('div.rot', { 'aria-hidden': 'true' }, 'RPRPRPRPRPRPRPR'.split('').map(x => h('i', { cls: x })))), f));
  }
  const link = (tk, n) => linkD(`Link dla firmy: ${n}`, 'Wyślij go kierownikowi. Ustawi sobie e-mail i hasło. Link działa raz, przez 14 dni.', tk), save = async (c, x) => { await api('opEdit', { id: c.id, blocked: c.blocked, until: c.until, ...x }); await clients(); toast('Zapisane'); };
  const add = () => open('Nowa firma', form([F('Nazwa firmy', inp('firm', '', { required: true, maxlength: 60 })), F('Imię kierownika', inp('name', '', { required: true, maxlength: 40 })), F('Miejsce pracy nazywa się', inp('unit', 'Stanowisko', { required: true, maxlength: 20 })), F('Dostęp do (puste: bez końca)', inp('until', '', { type: 'date' }))], async d => { const r = await api('opAdd', d); await clients(); link(r.token, d.firm); }, 'Utwórz i pokaż link', cancelB()));
  app.replaceChildren(h('header', null, h('div.bar', null, h('div.logo.grow', null, 'Panel'), installB('hb'), h('button.hb', { onclick: () => opPassD(O.email) }, 'Moje konto'), h('button.hb', { onclick: () => go(async () => { await api('opLogout'); await clients(); }) }, 'Wyloguj'))), h('main', null, h('div.top', null, h('h1', null, 'Firmy'), h('button.b.p', { onclick: add }, 'Dodaj firmę')), !O.email && h('div.note.news', null, h('span.grow', null, 'Dodaj swój e-mail, żeby logować się e-mailem i hasłem.'), h('button.b.p', { onclick: () => opPassD('') }, 'Dodaj e-mail')), h('div.note', null, 'Możesz wejść do każdego grafiku i wszystko w nim zmienić. W „Dostępach” zapraszasz osoby, dajesz nowe hasła i odbierasz dostęp. Twoje zmiany firma widzi w swojej historii jako „Administrator”.'),
    h('div.list', null, O.clients.map(c => h('div.card.cl', null, h('div', null, h('h3', null, c.name), h('span.st', { cls: c.paused ? 'rejected' : c.started ? 'approved' : '' }, c.blocked ? 'Wstrzymana' : c.paused ? 'Dostęp wygasł' : c.started ? 'Aktywna' : 'Czeka na pierwsze wejście')),
      [['Osoby', c.people], ['Konta', c.accounts], ['Grafiki', c.schedules], ['Ostatnio', c.seen ? `${R.shortDate(c.seen)}.${c.seen.slice(0, 4)}` : 'nigdy'], ['Dostęp do', c.until ? `${R.shortDate(c.until)}.${c.until.slice(0, 4)}` : 'bez końca']].map(([k, v]) => h('div.fig', null, h('b', null, String(v)), k)),
      h('div.row', null, c.teams.map(t => h('button.b.sm.p', { onclick: () => go(async () => { await api('opEnter', { team: t.id }); G = null; only = 0; as = 0; S = null; if (location.hash === '#grafik') await boot(); else location.hash = 'grafik'; }) }, c.teams.length > 1 ? `Wejdź: ${t.name}` : 'Wejdź')), h('button.b.sm.p', { onclick: () => go(() => accessD(c)) }, 'Dostępy'), h('button.b.sm', { onclick: () => open(`Dostęp: ${c.name}`, form([F('Dostęp do (puste: bez końca)', inp('until', c.until, { type: 'date' }))], async d => { await save(c, d); close(); }, 'Zapisz', cancelB())) }, 'Termin'), h('button.b.sm', { cls: c.blocked ? '' : 'del', onclick: () => c.blocked ? go(() => save(c, { blocked: 0 })) : confirmD(`Wstrzymać: ${c.name}?`, 'Nikt z tej firmy nie wejdzie do grafiku, dopóki nie przywrócisz dostępu. Dane zostaną.', 'Wstrzymaj', () => save(c, { blocked: 1 })) }, c.blocked ? 'Przywróć' : 'Wstrzymaj')))))));
}
function pausedV() { es?.close(); S = null; app.replaceChildren(h('div.auth', null, h('div.pic', null, h('h1', null, B.team.name)), h('form', { onsubmit: e => e.preventDefault() }, h('h2', null, 'Dostęp jest wstrzymany'), h('p', null, 'Wasz grafik jest bezpieczny i nic nie zostało usunięte. Kierownik powinien skontaktować się z dostawcą strony.'), B.teams.length > 1 && F('Przejdź do innego grafiku', pick('team', B.teams.map(t => [t.id, t.name]), B.team.id, { onchange: e => go(async () => { await api('switch', { team: +e.target.value }); await boot(); }) })), h('div.end', null, h('button.b', { type: 'button', onclick: () => go(async () => { await api('logout'); location.reload(); }) }, 'Wyloguj'))))); }
function route() { const t = location.hash.slice(1); if (/^klienci(-|$)/.test(t)) return go(clients); if (/^(zaproszenie|haslo)-/.test(t)) return go(boot); if (!S) return go(boot); if (TABS[t]) { const was = tab; tab = t; if (tab !== was) go(load); } }
addEventListener('hashchange', route);
let seen = 0, wait;
function listen() {
  es?.close(); es = new EventSource('/api/events'); es.onmessage = () => { clearTimeout(wait); wait = setTimeout(refresh, 250); }; es.onopen = () => { if (es.again) refresh(); es.again = 1; };
}
async function refresh() { if (!S || document.querySelector('.chip:active')) return; try { S = (await api('do', { name: 'state', view: view() })).state; await loadDay(); render(); const n = S.notifs[0]; if (n && !n.read && n.id > seen) toast(n.text); seen = Math.max(seen, n?.id || 0); } catch (e) { if (/wstrzymany/.test(e.message)) go(boot); } }
async function boot() {
  if (/^#klienci(-|$)/.test(location.hash)) return clients(); as = 0;
  const inv = location.hash.startsWith('#zaproszenie-') && location.hash.slice(13); B = await api('boot');
  if (inv) { try { return auth('invite', { ...await api('invited', { token: inv }), token: inv }); } catch (e) { toast(e.message, 1); history.replaceState(null, '', '/'); } }
  const rs = location.hash.startsWith('#haslo-') && location.hash.slice(7);
  if (rs) { try { return auth('reset', { ...await api('resetInfo', { token: rs }), token: rs }); } catch (e) { toast(e.message, 1); history.replaceState(null, '', '/'); if (!B.in) return auth('forgot'); } }
  if (!B.in) { if ((await api('opState')).in) { history.replaceState(null, '', '#klienci'); return clients(); } return auth('login'); } if (B.paused) return pausedV();
  cur ??= local(); const t = location.hash.slice(1); tab = TABS[t] ? t : 'grafik'; await load(); seen = S.notifs[0]?.id || 0; listen();
}
go(boot);
