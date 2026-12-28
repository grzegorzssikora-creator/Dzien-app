# Składa wersję pokazową do demo/gotowe z plików prawdziwej strony (dane z seed.js albo z prywatnego pliku ../grafik-dane/start.json).
import re,shutil,os
os.chdir(os.path.dirname(os.path.abspath(__file__))+'/..'); O='demo/gotowe/'; os.makedirs(O,exist_ok=True)
rd=lambda p:open(p,encoding='utf8').read()
def wr(n,s): open(O+n,'w',encoding='utf8').write(s)
def sub(s,L):
    for a,b in L:
        assert s.count(a)==1,(s.count(a),a[:60]); s=s.replace(a,b)
    return s
s=rd('seed.js'); priv='../grafik-dane/start.json'
if os.path.exists(priv): s+='fill('+rd(priv)+');\n'
wr('seed.js',s); wr('team.js',rd('team.js').replace('./public/rules.js','./rules.js'))
for f in ['rules.js','font.woff2','font-ext.woff2']: shutil.copy('public/'+f,O+f)
for f in ['db.js','api.js']: shutil.copy('demo/'+f,O+f)
a=rd('public/app.js'); i=a.index("async function api("); j=a.index("const span =") if "const span =" in a else a.index("const view = ")
a=a[:i]+a[j:]
a=sub(a,[("import * as R from './rules.js';","import * as R from './rules.js';\nimport * as D from './api.js';\nimport { api } from './api.js';"),
("h('button.b', { onclick: () => print() }, 'Drukuj'), ",""),
("const web = () => 'serviceWorker' in navigator && isSecureContext,","const web = () => false,"),
("const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && isSecureContext;","const pushOK = () => false;"),
("isSecureContext ? 'Na iPhonie najpierw dodaj tę stronę do ekranu początkowego i otwórz ją stamtąd. Wtedy będzie można włączyć powiadomienia.' : 'Powiadomienia na telefon zadziałają, gdy strona będzie miała adres https.'","'Na prawdziwej stronie włączysz tu powiadomienia na telefon.'"),
("cur ??= local();","cur ??= D.start(); bar();"),("  if (/^#klienci(-|$)/.test(location.hash)) return clients(); as = 0;","  if (/^#klienci(-|$)/.test(location.hash) || !D.at().team) { cur ??= D.start(); return clients(); } as = 0;")])
a=re.sub(r"function listen\(\) \{.*?\n\}\n","function listen() { }\n",a,flags=re.S)
i=a.index("function linkD("); j=a.index("const leaveD =")
a=a[:i]+"""function linkD(title, txt, token) {
  const [t, u] = token.split('|').map(Number);
  open(title, h('p', null, 'Na prawdziwej stronie zobaczysz tu link do wysłania. W wersji pokazowej możesz od razu wejść jako ta osoba.'), h('div.end', null, h('button.b', { onclick: close }, 'Zamknij'), h('button.b.p', { onclick: () => { close(); go(() => become(t, u)); } }, 'Wejdź jako ta osoba')));
}
async function become(t, u) { if (u) D.enter(t, u); as = 0; G = null; only = 0; sel = null; if (location.hash !== '#grafik') { S = null; location.hash = 'grafik'; } await boot(); }
/** Pasek wersji pokazowej: wybór, kim jesteś. */
function bar() {
  const c = D.at(), op = c.user === 0, s = h('select', { id: 'rola', onchange: e => go(async () => { if (e.target.value === 'op') { await api('opExit'); S = null; as = 0; if (location.hash === '#klienci') await clients(); else location.hash = 'klienci'; } else await become(...e.target.value.split('|').map(Number)); }) },
    h('option', { value: 'op' }, 'Administrator (Ty)'), D.who().map(t => h('optgroup', { label: t.name }, t.users.map(u => h('option', { value: `${t.id}|${u.id}` }, `${u.name}${u.role === 'admin' ? ' (kierownik)' : ''}`)))));
  s.value = op ? 'op' : `${c.team}|${c.user}`;
  $('#demo').replaceChildren(h('label', null, h('span', null, 'Wchodzisz jako'), s), h('span.mut.sm', null, 'Wersja pokazowa. Lekarze są przykładowi. Zmiany zostają tylko w tej przeglądarce.'), h('button.b', { onclick: () => confirmD('Zacząć od nowa?', 'Wszystkie zmiany w wersji pokazowej znikną.', 'Zacznij od nowa', async () => { D.reset(); cur = null; people2 = false; rota = false; S = null; if (location.hash === '#klienci') await clients(); else location.hash = 'klienci'; }) }, 'Od nowa'));
}
"""+a[j:]
a=sub(a,[("async function clients() {\n","async function clients() {\n  bar();\n"),("function route() { const t = location.hash.slice(1); if (/^klienci(-|$)/.test(t)) return go(clients);","function route() { const t = location.hash.slice(1); if (/^klienci(-|$)/.test(t)) return go(clients); if (!S) return go(boot);")])
wr('app.js',a)
wr('style.css',rd('public/style.css')+"#demo{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;padding:10px 20px;background:#fff;border-bottom:1px solid var(--line)}#demo>.mut{flex:1 1 220px}#demo label{display:flex;align-items:center;gap:10px;flex:0 1 420px}#demo label span{white-space:nowrap;flex:none}#demo select{flex:1}@media(max-width:760px){#demo{padding:10px 14px}#demo label{flex:1 0 100%}}\n")
wr('index.html','''<!DOCTYPE html>
<html lang="pl"><head><meta charset="utf-8"><title>Grafik pracy</title>
<meta name="claude:search" content="Grafik pracy na próbę: tygodniowy i miesięczny plan zmian porannych i popołudniowych. Można wejść jako administrator, kierownik, pracownik lub lekarz, podpowiedzieć obsadę, wysłać i zatwierdzić propozycję. Żółte i fioletowe pola na fioletowym nagłówku. Inaczej: rota, shift schedule, planer zmian.">
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="style.css"></head>
<body><div id="demo"></div><div id="app"></div><dialog id="dlg"></dialog><div id="toast" role="status" aria-live="polite"></div><div id="busy"></div>
<script type="module" src="app.js"></script></body></html>''')
