# Klubowa Sieć Biznesu

Platforma dla **firm sponsorujących klub** (np. Wisłę Kraków) i dla **kibiców** tego klubu.

- **Kibic** po zalogowaniu widzi, kto sponsoruje jego klub, i może kupić produkty tych firm.
  Przykład: Wisłę sponsoruje krakowska palarnia kawy, ale większość kibiców o tym nie wie.
- **Sponsorzy** handlują i wymieniają się usługami między sobą. Palarnia dostarcza kawę do biura
  innego sponsora, a drukarnia drukuje ulotki pizzerii, za barter albo z rabatem.

> Niezależny projekt społecznościowy, nie jest oficjalnym serwisem żadnego klubu.

## Funkcje

| Kibic | Przedsiębiorca |
|---|---|
| Rejestracja z wyborem klubu | Profil firmy, poziom sponsoringu, sponsorowane kluby |
| **Kup u sponsorów**: produkty z ceną, zniżką, kodem i linkiem „Kup u sponsora” | **Giełda sponsorów**: oferty dla innych sponsorów (np. kawa do biura) |
| **Sponsorzy klubu**: wszyscy sponsorzy według poziomu, także ci, którzy jeszcze nie dołączyli | **Potrzeby**: ogłoszenia typu „potrzebuję 5000 ulotek” |
| Wyszukiwanie i filtr po kategorii | **Propozycje wymiany** — wysyłanie, akceptacja/odrzucenie, oznaczanie jako zrealizowane |
| | Dodawanie zniżek dla kibiców, katalog firm, filtr po klubie |

## Uruchomienie

Wymaga Node.js 18+. Brak zewnętrznych zależności.

```bash
npm start          # http://localhost:3000
npm test           # testy API
```

Przy pierwszym uruchomieniu ładowane są:

1. **Prawdziwi sponsorzy i partnerzy Wisły Kraków** według publicznych komunikatów (stan: grudzień 2026, lista w `lib/seed.js`):
   Superbet, TEXOM, JD Sports, Krakowska Palarnia Kawy, Maxfliz, Expander IT Integrator, PRODiM, Creative Group 303.
   Są to profile **do przejęcia**: bez konta, bez danych kontaktowych i bez ofert, z linkiem do źródła.
   Ofert nie wymyślamy, pojawią się dopiero, gdy firma sama dołączy. Lista może być niepełna, więc warto ją sprawdzić z klubem.
2. **Fikcyjne firmy demo** (z dopiskiem „demo”), które pokazują zakupy i wymiany. Hasło do wszystkich: `demo1234`.

| Konto | Rola |
|---|---|
| `kibic.wisla@demo.pl` | kibic Wisły |
| `palarnia@demo.pl` | palarnia (demo): kawa dla kibiców i kawa do biur dla sponsorów |
| `kancelaria@demo.pl` | biuro rachunkowe (demo): szuka kawy do biura |
| `pizzeria@demo.pl`, `drukarnia@demo.pl` | inne firmy demo |
| `kibic.ruch@demo.pl` | kibic Ruchu |

Zmienne środowiskowe: `PORT` (domyślnie 3000), `DB_FILE` (domyślnie `data/db.json`),
`DEMO=0` ładuje tylko prawdziwych sponsorów bez kont demo, `SEED=0` uruchamia aplikację bez żadnych danych.

## Struktura

```
server.js        start serwera
lib/app.js       API (konta, oferty, potrzeby, wymiany) + pliki statyczne
lib/auth.js      hasła (scrypt), sesje w ciasteczku HttpOnly
lib/config.js    lista klubów i kategorii — tu dodasz kolejny klub
lib/db.js        zapis danych do pliku JSON
lib/seed.js      dane demonstracyjne
public/          frontend (HTML/CSS/JS)
test/            testy API (node:test)
```

## Dalszy rozwój (propozycje)

- przejmowanie profilu przez prawdziwego sponsora i weryfikacja przez klub,
- lista sponsorów Ruchu Chorzów (na razie wpisani są tylko sponsorzy Wisły),
- powiadomienia e-mail o nowych propozycjach wymiany,
- kody QR dla kibiców zamiast kodów tekstowych,
- baza danych (np. PostgreSQL) przy większym ruchu.
