const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const DB_PATH = path.resolve(process.env.DB_PATH || path.join(__dirname, 'goals.db'));
const APP_PASSWORD = process.env.APP_PASSWORD || '';
// Without a password the app is reachable only from this machine, unless HOST says otherwise.
const HOST = process.env.HOST || (APP_PASSWORD ? '0.0.0.0' : '127.0.0.1');
// Enable only behind a reverse proxy: X-Forwarded-* headers can be forged by direct clients.
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const MAX_TEXT = 200;
const MAX_GOALS = 50_000;
const MAX_BODY = 10_000;

// ---------- Database ----------
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(DB_PATH);
try { fs.chmodSync(DB_PATH, 0o600); } catch { }
db.exec(`
  PRAGMA journal_mode = DELETE;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS goals (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    text       TEXT NOT NULL,
    done       INTEGER NOT NULL DEFAULT 0,
    due_date   TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    done_at    TEXT
  );
`);

const q = {
  list: db.prepare('SELECT * FROM goals'),
  count: db.prepare('SELECT COUNT(*) AS n FROM goals'),
  get: db.prepare('SELECT * FROM goals WHERE id = ?'),
  insert: db.prepare('INSERT INTO goals (text, due_date) VALUES (?, ?)'),
  update: db.prepare(`UPDATE goals SET text = ?, due_date = ?, done = ?,
    done_at = CASE WHEN ? = 1 THEN COALESCE(done_at, CURRENT_TIMESTAMP) END WHERE id = ?`),
  remove: db.prepare('DELETE FROM goals WHERE id = ?'),
  clearDone: db.prepare('DELETE FROM goals WHERE done = 1'),
};
const toApi = r => ({ ...r, done: !!r.done });

// ---------- Security & Helpers ----------
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

const sha256 = v => crypto.createHash('sha256').update(String(v)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

// Brute-force protection for APP_PASSWORD (max 10 failed attempts / 5 min per IP)
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const AUTH_MAX_FAILS = 10;
const authFailures = new Map();

function clientIp(req) {
  const forwarded = TRUST_PROXY && req.headers['x-forwarded-for'];
  return (forwarded && forwarded.split(',').pop().trim()) || req.socket.remoteAddress || 'unknown';
}

// One IPv6 user usually controls a whole /64 network, so all of it counts as a single client.
function rateLimitKey(ip) {
  if (!net.isIPv6(ip) || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::').map(part => part.split(':').filter(Boolean));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
  return groups.slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':');
}

// Blocks DNS rebinding: a hostile domain pointed at 127.0.0.1 could otherwise use a passwordless instance.
function checkHost(req) {
  if (APP_PASSWORD) return;
  let name = '';
  try { name = new URL(`http://${req.headers.host}`).hostname.replace(/^\[|\]$/g, ''); } catch { }
  if (name !== 'localhost' && !net.isIP(name)) {
    throw new HttpError(403, 'Set APP_PASSWORD to use the app under a domain name');
  }
}

const unauthorized = () => new HttpError(401, 'Authentication required', {
  'WWW-Authenticate': 'Basic realm="tickDay", charset="UTF-8"',
});

function checkAuth(req) {
  if (!APP_PASSWORD) return;
  const client = rateLimitKey(clientIp(req));
  const now = Date.now();
  const entry = authFailures.get(client);
  if (entry && now < entry.resetAt && entry.count >= AUTH_MAX_FAILS) {
    throw new HttpError(429, 'Too many failed login attempts. Try again in a few minutes.');
  }

  // A request without credentials is the browser's normal first step, not a failed attempt.
  const header = req.headers.authorization;
  if (!header) throw unauthorized();
  if (header.length <= 1024 && header.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    const pass = sep >= 0 ? decoded.slice(sep + 1) : '';
    if (safeEqual(pass, APP_PASSWORD)) {
      authFailures.delete(client);
      return;
    }
  }

  if (authFailures.size >= 1000) {
    for (const [k, v] of authFailures) if (now >= v.resetAt) authFailures.delete(k);
    if (authFailures.size >= 1000) authFailures.delete(authFailures.keys().next().value);
  }
  const prev = entry && now < entry.resetAt ? entry.count : 0;
  authFailures.set(client, { count: prev + 1, resetAt: now + AUTH_WINDOW_MS });

  throw unauthorized();
}

function checkCsrf(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  // Browsers send Sec-Fetch-Site over HTTPS and on localhost; Origin covers plain HTTP.
  const site = req.headers['sec-fetch-site'];
  if (site) {
    if (site !== 'same-origin') throw new HttpError(403, 'Cross-site request blocked');
    return;
  }
  const { origin, host } = req.headers;
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    throw new HttpError(403, 'Cross-site request blocked');
  }
}

const send = (res, status, data, extraHeaders = {}) => {
  res.writeHead(status, {
    ...SEC_HEADERS,
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
};

async function readBody(req) {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Content-Type must be application/json');

  const chunks = [];
  let size = 0;
  // destroyOnReturn: false keeps the socket open long enough to send the 413 response.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Payload too large', { Connection: 'close' });
    chunks.push(chunk);
  }

  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Expected a JSON object');
  }
  return body;
}

const cleanText = v => {
  if (typeof v !== 'string' || !v.trim()) throw new HttpError(400, 'Goal text is required');
  const trimmed = v.trim();
  if (trimmed.length > MAX_TEXT) throw new HttpError(400, `Maximum ${MAX_TEXT} characters allowed`);
  return trimmed;
};

const cleanDate = v => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw new HttpError(400, 'Invalid date format (YYYY-MM-DD)');
  }
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
    throw new HttpError(400, 'Invalid calendar date');
  }
  return v;
};

const cleanDone = v => {
  if (typeof v !== 'boolean') throw new HttpError(400, 'Field "done" must be a boolean');
  return v ? 1 : 0;
};

// ---------- API ----------
async function handleApi(req, res, url) {
  checkCsrf(req);
  const m = url.pathname.match(/^\/api\/goals(?:\/(\d+))?$/);
  if (!m) throw new HttpError(404, 'Not found');
  const id = m[1] ? Number(m[1]) : null;

  if (id === null) {
    if (req.method === 'GET') return send(res, 200, q.list.all().map(toApi));
    if (req.method === 'POST') {
      const b = await readBody(req);
      if (q.count.get().n >= MAX_GOALS) {
        throw new HttpError(400, `Maximum limit of ${MAX_GOALS} goals reached`);
      }
      const r = q.insert.run(cleanText(b.text), cleanDate(b.due_date));
      return send(res, 201, toApi(q.get.get(Number(r.lastInsertRowid))));
    }
    if (req.method === 'DELETE') {
      q.clearDone.run();
      return send(res, 200, { ok: true });
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (req.method === 'PATCH') {
    const b = await readBody(req);
    // Read the goal only after the body has arrived: it may have changed or been deleted meanwhile.
    const goal = q.get.get(id);
    if (!goal) throw new HttpError(404, 'Goal not found');
    const text = 'text' in b ? cleanText(b.text) : goal.text;
    const due = 'due_date' in b ? cleanDate(b.due_date) : goal.due_date;
    const done = 'done' in b ? cleanDone(b.done) : goal.done;
    q.update.run(text, due, done, done, id);
    return send(res, 200, toApi(q.get.get(id)));
  }
  if (req.method === 'DELETE') {
    if (!q.remove.run(id).changes) throw new HttpError(404, 'Goal not found');
    return send(res, 200, { ok: true });
  }
  throw new HttpError(405, 'Method not allowed');
}

// ---------- Static Files ----------
// Fixed list instead of path resolution, so no other file can ever be served.
const STATIC = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
};

function serveStatic(req, res, url) {
  if (!Object.hasOwn(STATIC, url.pathname)) throw new HttpError(404, 'Not found');
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
  const [file, type] = STATIC[url.pathname];
  const content = fs.readFileSync(path.join(__dirname, 'public', file));
  res.writeHead(200, {
    ...SEC_HEADERS,
    'Cache-Control': 'no-cache',
    'Content-Type': `${type}; charset=utf-8`,
  });
  res.end(content);
}

// ---------- Server ----------
const server = http.createServer(async (req, res) => {
  try {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      throw new HttpError(400, 'Malformed URL');
    }
    if (url.pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
      return send(res, 200, { ok: true });
    }
    if (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    checkHost(req);
    checkAuth(req);
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (req.destroyed && !req.complete) return; // client disconnected mid-request
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) {
      send(res, status, { error: status === 500 ? 'Internal server error' : e.message }, e.headers);
    }
  }
});

server.headersTimeout = 10_000;
server.requestTimeout = 15_000;

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`tickDay running at http://localhost:${PORT}`);
    if (!APP_PASSWORD && !['127.0.0.1', '::1', 'localhost'].includes(HOST)) {
      console.warn('Warning: APP_PASSWORD is not set, anyone on the network can read and edit your goals.');
    }
  });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

module.exports = { server, db };
