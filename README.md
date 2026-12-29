# tickDay

[![CI](https://github.com/kkamilll/tickDay/actions/workflows/ci.yml/badge.svg)](https://github.com/kkamilll/tickDay/actions/workflows/ci.yml)

A simple goal tracker. Write down a goal, set a due date if you need one, and tick it off when it's done.

**[Open the app](https://kkamilll.github.io/tickDay/)** (goals are saved only in your browser)

![Goal list](docs/screenshot.png)

## Features

- List view and monthly calendar.
- Goals with or without a due date, with overdue ones highlighted.
- Filters, search and a progress bar.
- Inline editing and undo after deleting a goal.
- JSON export and import.
- Light and dark theme that follows the system setting.

## Getting started

Requires [Node.js](https://nodejs.org) 22.13 or newer. There is nothing to install.

```bash
git clone https://github.com/kkamilll/tickDay.git
cd tickDay
npm start
```

Open `http://localhost:3000`. Goals are stored in a local SQLite file, `goals.db`.

## Where goals are stored

| Version | Storage |
| --- | --- |
| Local or on a server | SQLite file, shared by every device that opens the app |
| GitHub Pages | This browser only (`localStorage`), nothing is sent anywhere |

Use Export JSON and Import JSON to move goals between them.

The interface talks to storage only through [public/storage.js](public/storage.js). To add another backend, such as a cloud database, write a store with the same six methods and select it in `<meta name="storage">` in `index.html`. If it connects to another domain, allow that domain in the Content Security Policy.

## Configuration

These apply to the server version.

Set them as environment variables.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1`, or `0.0.0.0` when a password is set | Interface the server listens on |
| `DB_PATH` | `./goals.db` | Database file |
| `APP_PASSWORD` | none | Access password (any username works) |
| `TRUST_PROXY` | off | Set to `1` only when running behind a reverse proxy |

## Hosting

| | Where | Database | What it takes |
| --- | --- | --- | --- |
| **Now** | GitHub Pages | in the browser | nothing, published on every `git push` |
| **Now** | Your computer | SQLite | `npm start` |
| **Can be** | Own server (VPS) | SQLite | Node.js, a domain, HTTPS (Caddy) and a strong `APP_PASSWORD` |
| **Can be** | Render, Railway, Fly.io | SQLite | connect the repository, add a paid permanent disk and `APP_PASSWORD` |
| **Later** | Several servers | PostgreSQL, e.g. Neon or Supabase | changes to the database queries |

Step by step: [docs/hosting.md](docs/hosting.md).

## Security

The password is compared in constant time and failed logins are limited. Without a password the app cannot be used under a domain name. Requests that change data are origin checked, and a Content Security Policy is enforced.

## Architecture

Node.js and SQLite without dependencies, frontend in plain JavaScript.

```
server.js   API and static files (Node.js, node:sqlite, no dependencies)
public/     interface (HTML, CSS, JavaScript, no framework)
scripts/    build for GitHub Pages
test/       tests (node:test)
```

Tests: `npm test`. Static version in `dist/`: `npm run build`. Every push to `main` runs the tests and publishes the page. Planned work is listed in [TODO.md](TODO.md).

## Author and license

[Kamil](https://github.com/kkamilll). Released under the [MIT](LICENSE) license.
