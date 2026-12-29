# Grafik: uruchomienie na serwerze

Potrzebny jest serwer z Dockerem.

1. Skopiuj ten folder na serwer.
2. W pliku `docker-compose.yml` wpisz w `PUBLIC_URL` adres, pod którym ludzie będą otwierać stronę.
3. W folderze uruchom: `docker compose up -d --build`
4. Wpisz: `docker compose logs grafik`. Zobaczysz tam **link startowy dla kierownika** (działa raz) i **kod do zakładania nowych firm**.

## Adres
- **Zalecane:** https, na przykład nowa poddomena w Nginx Proxy Manager skierowana na port 8090. Ustaw wtedy `TRUST_PROXY: "1"`. Tylko z https działają powiadomienia na telefon, a hasła są szyfrowane w drodze.
- **Bez domeny:** `http://adres-ip:8090`. Używaj tylko w sieci wewnętrznej albo przez VPN.

## Poczta: alerty i „Nie pamiętam hasła”
Wpisz w `docker-compose.yml` dane skrzynki w `SMTP_URL` i adres nadawcy w `MAIL_FROM`. Dla Gmaila potrzebne jest hasło aplikacji. W `ADMIN_EMAIL` wpisz e-mail administratora strony. Bez poczty przycisk „Nie pamiętam hasła” pokaże, że strona nie wysyła jeszcze e-maili.

## Dane
Są w woluminie `grafik-dane`. Raz dziennie robi się kopia, trzymanych jest 14 ostatnich. Kopie leżą na tym samym serwerze, więc co jakiś czas skopiuj je też gdzie indziej.

## Zapomniane hasło kierownika
`docker compose exec grafik node server.js link adres@email.pl` wypisze nowy link.

## Zapomniane hasło administratora
`docker compose exec grafik node server.js admin` wypisze link do nowego hasła, ważny godzinę. Działa też bez poczty.

## Panel administratora (Twój)
Przy pierwszym uruchomieniu w dzienniku jest też link startowy do panelu administratora. Potem panel jest pod adresem strony z dopiskiem `/#klienci`. Wchodzisz stamtąd do każdego grafiku, dodajesz firmy, wysyłasz im link, ustawiasz termin dostępu i możesz go wstrzymać. Link startowy zmienia się po każdym restarcie, dopóki nie ustawisz hasła.

## Wdrożenie automatyczne z GitHuba

- Obraz budowany z `Dockerfile` w katalogu głównym, port 3000, stan pod `/api/health`.
- Dane w `/data` (katalog zapisywalny dla użytkownika o numerze 1000), poza repozytorium. Muszą przetrwać wdrożenia.
- Zmienne: lista w `.env.example`. Adres z HTTPS.
- W Nginx Proxy Manager trzeba ustawić przekazywanie `X-Forwarded-For` (domyślnie włączone).
- Link do panelu administratora i zaproszenie kierownika są w logu kontenera po pierwszym starcie. To dane poufne, nie wklejaj ich do zgłoszeń.
- Repozytorium jest publiczne. Imiona i godziny pracy trzymaj tylko w `start.json` w katalogu danych. Serwer czyta ten plik raz, przy pierwszym starcie z pustą bazą. Bez niego zakłada zmyślony zespół.

## Ikona na telefonie

Przycisk „Zainstaluj” dodaje Grafik jako osobną ikonę (Android, komputer). Na iPhonie pokazuje instrukcję dla Safari. Wymaga adresu z HTTPS.
