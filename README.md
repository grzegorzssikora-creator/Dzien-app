# Klubowa Wymiana

Platforma dla przedsiębiorców wspierających **Ruch Chorzów** i **Wisłę Kraków** oraz dla kibiców tych klubów.

## Co potrafi

**Przedsiębiorca-sponsor**
- dodaje swoje usługi: dla kibiców (ze zniżką, np. „15% z kodem kibica”) i/lub dla innych firm (giełda / wymiana usług),
- publikuje zapotrzebowania, np. „Potrzebuję wydrukować 1000 ulotek”,
- odpowiada na zapotrzebowania innych firm i proponuje wymianę „usługa za usługę” albo zwykłe zlecenie,
- akceptuje lub odrzuca propozycje; po akceptacji obie strony widzą swoje dane kontaktowe, a wymianę można oznaczyć jako zrealizowaną.

**Kibic**
- po zalogowaniu widzi, z jakich usług sponsorów swojego klubu może skorzystać i jakie zniżki dostaje,
- ma własny kod kibica (np. `RCH-1A2B3C`, `WKR-…`), który pokazuje przy zamówieniu,
- przegląda katalog sponsorów, żeby wspierać tych, którzy wspierają klub.

Domyślnie każdy widzi swój klub, ale filtrem można pokazać oba.

## Uruchomienie

Wymagany Node.js 22.5+ (wbudowany SQLite).

```bash
npm install
npm start          # http://localhost:3000
npm test
```

Przy pierwszym uruchomieniu ładowane są fikcyjne dane demo (hasło do wszystkich kont: `demo1234`):

| Konto | Rola |
|---|---|
| drukarnia@demo.pl, it@demo.pl, pizzeria@demo.pl | firmy – Ruch Chorzów |
| transport@demo.pl, ksiegowosc@demo.pl, warsztat@demo.pl | firmy – Wisła Kraków |
| kibic.ruch@demo.pl, kibic.wisla@demo.pl | kibice |

Aby wystartować bez danych demo: `NO_SEED=1 npm start`. Baza leży w `data/app.db` (zmienna `DB_FILE`), port w `PORT`.

## Struktura

- `server.js` – API (Express): konta, oferty, zapotrzebowania, propozycje wymiany
- `db.js` – schemat bazy SQLite, hashowanie haseł (scrypt)
- `seed.js` – dane demonstracyjne
- `public/` – frontend (HTML/CSS/JS bez frameworka), motyw kolorystyczny zależny od klubu
- `test/` – test całego przepływu przez API

Aplikacja nie jest oficjalnym serwisem klubów i nie używa ich herbów.
