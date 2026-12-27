// Builds the static version for GitHub Pages in dist/: the same interface, with goals kept in the browser.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const SERVER_TAG = '<meta name="storage" content="server">';

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), dist, { recursive: true });

const page = path.join(dist, 'index.html');
const html = fs.readFileSync(page, 'utf8');
if (!html.includes(SERVER_TAG)) throw new Error(`index.html must contain ${SERVER_TAG}`);
fs.writeFileSync(page, html.replace(SERVER_TAG, '<meta name="storage" content="browser">'));
console.log('Built dist/');
