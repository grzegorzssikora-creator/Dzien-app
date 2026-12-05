# Kontakty Premium Plus w Dniu

Zakładka czyta wybrane pliki z paczki ZIP w przeglądarce. Kartoteka, historia SQLite
i zmieniana trasówka są zapisywane lokalnie w IndexedDB. Repozytorium zawiera kod
i pusty szablon kartoteki. Paczka klientów nie jest częścią repozytorium.
Aplikacja może pobrać zaktualizowaną kopię skoroszytu lub kopię historii.

Zachowano interfejs i operacje katalogu z Premium Plus. Funkcje serwera
wykonują się w workerze Pyodide. Module HTML ma lokalny adapter żądań,
a widoczna nawigacja należy do Dnia. Biblioteki są przypięte do wersji:
Pyodide 0.27.7, openpyxl 3.1.5, et_xmlfile 2.0.0, fflate 0.8.2
i SheetJS CE 0.20.3. Dane kontaktów nie są przesyłane do GitHuba.
