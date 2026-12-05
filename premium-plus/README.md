# Dzień handlowca i Kontakty Premium Plus

Jedna instancja aplikacji udostępnia ekran Dnia handlowca pod `/dzien/`
i dotychczasowe Kontakty Premium Plus pod `/`. Historia i edycja kartoteki
korzystają z dotychczasowego serwera. Wizyta może zapisać kontakt i termin
przypomnienia w arkuszu „Klienci terenowi” lub „Potencjalni klienci”.
Zakupy są dostępne w ustawieniach Dnia handlowca.

## Uruchomienie na kopii danych

1. W katalogu `premium-plus` zainstaluj zależności poleceniem
   `python -m pip install -r requirements.txt`.
2. W prywatnym katalogu przygotuj kopię aktualnych plików
   `output/Premium-Plus.html`, `output/Trasowka-Klienci-zaktualizowana.xlsx`
   i `work/history.sqlite3`. Jeśli serwer jest w trakcie zapisu, wykonaj spójną kopię
   po zakończeniu bieżących operacji. Istniejąca instalacja zachowuje również
   swoje eksporty i pliki do pobrania.
3. Uruchom serwer z trzema ścieżkami bezwzględnymi:

   ```sh
   PREMIUM_HTML=/prywatne/Premium-Plus.html \
   PREMIUM_WORKBOOK=/prywatne/Trasowka-Klienci-zaktualizowana.xlsx \
   PREMIUM_DB=/prywatne/history.sqlite3 \
   python work/serve.py
   ```

Otwórz `http://127.0.0.1:3000/dzien/`. Serwer domyślnie nasłuchuje tylko na
interfejsie lokalnym. Dostęp z telefonu wymaga prywatnej bramki z kontrolą
dostępu. GitHub Pages może hostować statyczny interfejs, a zapis plików
wymaga uruchomienia serwera z trwałym dyskiem. Baza i Excel zawierają dane
klientów i nie należą do publicznego repozytorium.

Plik `work/app.html` to szablon bez kartoteki. Do uruchomienia z istniejącą
historią użyj aktualnego prywatnego pliku Premium Plus, który zawiera
identyfikatory klientów powiązane z historią. Przed podłączeniem produkcyjnej
bazy sprawdź zapis wizyty, odczyt historii i eksport Excela na kopii.
