# Klubowa Sieć Biznesu

Platforma dla przedsiębiorców wspierających **Ruch Chorzów** i **Wisłę Kraków** oraz dla kibiców tych klubów.

- **Przedsiębiorcy** wymieniają się usługami między sobą (barter lub preferencyjne warunki).
  Ktoś potrzebuje wydrukować ulotki → dodaje *potrzebę*, a drukarnia z sieci proponuje wymianę.
- **Kibice** po zalogowaniu widzą zniżki od firm, które wspierają ich klub — i korzystając z nich, wspierają te firmy.

> Niezależny projekt społecznościowy, nie jest oficjalnym serwisem żadnego klubu.

## Funkcje

| Kibic | Przedsiębiorca |
|---|---|
| Rejestracja z wyborem klubu | Profil firmy, wybór wspieranych klubów (jeden lub oba) |
| Lista zniżek i kodów rabatowych od firm wspierających jego klub | **Giełda usług B2B** — usługi oferowane innym firmom |
| Katalog firm wspierających klub | **Potrzeby** — ogłoszenia typu „potrzebuję 5000 ulotek” |
| Wyszukiwanie i filtr po kategorii | **Propozycje wymiany** — wysyłanie, akceptacja/odrzucenie, oznaczanie jako zrealizowane |
| | Dodawanie zniżek dla kibiców, katalog firm, filtr po klubie |

## Uruchomienie

Wymaga Node.js 18+. Brak zewnętrznych zależności.

```bash
npm start          # http://localhost:3000
npm test           # testy API
```

Przy pierwszym uruchomieniu ładowane są fikcyjne dane demo (hasło do wszystkich kont: `demo1234`):

| Konto | Rola |
|---|---|
| `drukarnia@demo.pl` | firma (Ruch) |
| `pizzeria@demo.pl` | firma (Wisła) |
| `kancelaria@demo.pl` | firma (oba kluby) |
| `kibic.ruch@demo.pl` | kibic Ruchu |
| `kibic.wisla@demo.pl` | kibic Wisły |

Zmienne środowiskowe: `PORT` (domyślnie 3000), `DB_FILE` (domyślnie `data/db.json`), `SEED=0` — bez danych demo.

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

- weryfikacja firm przez klub / opiekuna sponsorów,
- powiadomienia e-mail o nowych propozycjach wymiany,
- kody QR dla kibiców zamiast kodów tekstowych,
- baza danych (np. PostgreSQL) przy większym ruchu.
