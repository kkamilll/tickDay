# tickDay

A simple, self-hosted goal tracker with list and calendar views. Built on Node.js and its native SQLite module, with no dependencies.

## Quick Start

Requires **Node.js 22.13 or newer**.

```bash
npm start   # http://localhost:3000
npm test
```

## Configuration

Set through environment variables:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1`, or `0.0.0.0` when a password is set | Interface to listen on |
| `DB_PATH` | `./goals.db` | SQLite database file |
| `APP_PASSWORD` | none | Access password (any username works) |
| `TRUST_PROXY` | off | Set to `1` only when running behind a reverse proxy |

## Deployment

1. Set a strong `APP_PASSWORD`. Without one, the app does not accept requests made to a domain name.
2. Serve it over HTTPS through a reverse proxy or hosting platform, and set `TRUST_PROXY=1`.
3. Point `DB_PATH` to persistent storage.

Health check: `GET /health`.

## License

[MIT](LICENSE) © [Kamil](https://github.com/kkamilll)
