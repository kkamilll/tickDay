# Hosting

## Comparison

| | GitHub Pages | On your computer (now) | Own server (VPS) | Render, Railway, Fly.io | Later: several servers |
| --- | --- | --- | --- | --- | --- |
| Database | in the browser | SQLite | SQLite | SQLite on a paid permanent disk | PostgreSQL, e.g. Neon or Supabase |
| Where the data is | localStorage, this browser only | `goals.db` | path in `DB_PATH` | disk attached to the service | in the database service |
| HTTPS | provided | not needed | Caddy | provided | provided |
| Code changes | none | none | none | none | yes: the queries in `server.js` |
| Password | none | optional | `APP_PASSWORD` | `APP_PASSWORD` | `APP_PASSWORD` |

SQLite is a single file handled by the app itself, so there is no database server to install or pay for. It is enough as long as one copy of the app is running.

## GitHub Pages

In the repository choose Settings > Pages > Source: **GitHub Actions**. Every push to `main` runs the tests and publishes the page.

## Option A: own server (VPS)

```bash
git clone https://github.com/kkamilll/tickDay.git
cd tickDay
HOST=127.0.0.1 TRUST_PROXY=1 APP_PASSWORD='<strong-password>' npm start
```

The app does not read a `.env` file. Keep it running with systemd or pm2 and set the variables there. [Caddy](https://caddyserver.com/) adds HTTPS by itself:

```
goals.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

## Option B: Render, Railway or Fly.io

1. Create a Node.js service: build command `npm install`, start command `npm start`, Node.js 22.13 or newer.
2. Attach a permanent disk, for example at `/data`. Without it the database disappears after a restart.
3. Set `APP_PASSWORD`, `TRUST_PROXY=1` and `DB_PATH=/data/goals.db`.
4. Health check: `/health`.

Without `APP_PASSWORD` the app does not work under a domain name.

## Moving data and backups

Use Export JSON and Import JSON to move goals between versions. There are no automatic backups: export regularly, or copy the database file while the app is stopped.
