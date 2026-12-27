# tickDay

Prosta aplikacja do śledzenia celów. Zapisujesz cel, opcjonalnie ustawiasz termin i odhaczasz, gdy jest zrobiony.

![Lista celów](docs/screenshot.png)

## Funkcje

- Widok listy i kalendarza miesięcznego.
- Cele z terminem albo bez, zaległe są wyróżnione.
- Filtry, wyszukiwarka i pasek postępu.
- Edycja na liście i cofanie usunięcia.
- Eksport celów do pliku JSON.
- Jasny i ciemny motyw, zgodnie z ustawieniami systemu.

Interfejs jest po angielsku.

## Uruchomienie

Wymaga [Node.js](https://nodejs.org) 22.13 lub nowszego. Nie trzeba niczego instalować.

```bash
git clone https://github.com/kkamilll/tickdDay.git
cd tickdDay
npm start
```

Aplikacja działa pod adresem `http://localhost:3000`. Cele są zapisywane w pliku SQLite `goals.db`, tylko u Ciebie.

## Konfiguracja

Ustawienia podaje się jako zmienne środowiskowe.

| Zmienna | Domyślnie | Opis |
| --- | --- | --- |
| `PORT` | `3000` | port HTTP |
| `HOST` | `127.0.0.1`, a z hasłem `0.0.0.0` | interfejs, na którym nasłuchuje serwer |
| `DB_PATH` | `./goals.db` | plik bazy danych |
| `APP_PASSWORD` | brak | hasło dostępu (nazwa użytkownika może być dowolna) |
| `TRUST_PROXY` | wyłączone | `1` tylko wtedy, gdy aplikacja działa za reverse proxy |

## Wdrożenie na serwerze

1. Ustaw silne `APP_PASSWORD`. Bez hasła aplikacja nie działa pod domeną.
2. Udostępniaj ją tylko przez HTTPS, za reverse proxy lub na platformie hostingowej, i ustaw `TRUST_PROXY=1`.
3. Wskaż w `DB_PATH` trwały dysk.

Stan serwera sprawdza `GET /health`.

## Rozwój

```bash
npm test
```

```
server.js   API i serwer plików (Node.js, node:sqlite, bez zależności)
public/     interfejs (HTML, CSS, JavaScript, bez frameworka)
test/       testy (node:test)
```

Plany rozwoju są w [TODO.md](TODO.md).

## Autor

[kkamilll](https://github.com/kkamilll)

## Licencja

[MIT](LICENSE)
