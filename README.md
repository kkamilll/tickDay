# tickDay

A simple goal tracker. Write down a goal, set a due date if you need one, and tick it off when it's done.

![Goal list](docs/screenshot.png)

## Features

- List view and monthly calendar.
- Goals with or without a due date, with overdue ones highlighted.
- Filters, search and a progress bar.
- Inline editing and undo after deleting a goal.
- Export to a JSON file.
- Light and dark theme that follows the system setting.

## Quick start

Requires [Node.js](https://nodejs.org) 22.13 or newer. There is nothing to install.

```bash
git clone https://github.com/kkamilll/tickDay.git
cd tickDay
npm start
```

Open `http://localhost:3000`. Goals are stored in a local SQLite file, `goals.db`.

## Configuration

Set these as environment variables.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1`, or `0.0.0.0` when a password is set | Interface the server listens on |
| `DB_PATH` | `./goals.db` | Database file |
| `APP_PASSWORD` | none | Access password (any username works) |
| `TRUST_PROXY` | off | Set to `1` only when running behind a reverse proxy |

## Deployment

1. Set a strong `APP_PASSWORD`. Without one, the app does not work under a domain name.
2. Serve it only over HTTPS, behind a reverse proxy or on a hosting platform, and set `TRUST_PROXY=1`.
3. Point `DB_PATH` to persistent storage.

Health check: `GET /health`.

## Development

```bash
npm test
```

```
server.js   API and static files (Node.js, node:sqlite, no dependencies)
public/     interface (HTML, CSS, JavaScript, no framework)
test/       tests (node:test)
```

Planned work is listed in [TODO.md](TODO.md).

## Author

[kkamilll](https://github.com/kkamilll)

## License

[MIT](LICENSE)
