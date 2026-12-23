// Shared helpers for the browser tests: a static file server for the repo, a
// virtual config.js, and a fake Google backend that runs the REAL Code.gs logic.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.join(here, '..');
export const { load: loadGas } = require('./gas-mock.js');
export const { chromium } = require('playwright');

export const FAKE_EXEC = 'https://script.google.com/macros/s/FAKE_DEPLOYMENT_ID/exec';

export const baseConfig = (extra = {}) => `window.SCHEDULE_CONFIG = ${JSON.stringify({
  scriptUrl: FAKE_EXEC,
  title: 'Alex & Sam\u2019s Schedule',
  shortTitle: 'A&S',
  people: [{ name: 'Alex', color: '#2563eb' }, { name: 'Sam', color: '#7c3aed' }],
  shared: { name: 'Both', color: '#16a34a' },
  locale: 'en-US',
  ...extra
})};`;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

export function startServer() {
  const state = { config: baseConfig() }; // string body for /config.js, or null for a 404
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    if (p === '/config.js') {
      if (state.config === null) { res.writeHead(404); return res.end('nope'); }
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end(state.config);
    }
    const file = path.join(root, p);
    if (!file.startsWith(root) || /node_modules|\.git/.test(p) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ url: 'http://127.0.0.1:' + server.address().port + '/', state, close: () => new Promise((r) => server.close(r)) });
  }));
}

/** Routes calls to the fake Apps Script URL into Code.gs. `behaviour.mode` can force failures. */
export async function mockGoogle(page, gas, behaviour = {}) {
  const calls = [];
  await page.route('https://script.google.com/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const params = Object.fromEntries(url.searchParams);
    const method = req.method();
    const headers = { 'access-control-allow-origin': '*' };
    calls.push({ method, action: params.action, contentType: req.headers()['content-type'] || '', body: req.postData() });
    if (behaviour.mode === 'html') {
      return route.fulfill({ status: 200, contentType: 'text/html', headers, body: '<html>Sorry, unable to open the file at this time.</html>' });
    }
    if (behaviour.mode === 'offline') return route.abort('failed');
    const result = gas.call(method, params, req.postData() ?? undefined);
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(result) });
  });
  return calls;
}

// ---- date helpers (local time, mirrors what the app does) ----
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

export function seed(gas, rows) {
  rows.forEach((r) => {
    const out = gas.call('POST', { action: 'add' }, {
      description: '', allDay: false, startTime: '', endTime: '', person: 'Alex', ...r, endDate: r.endDate || r.date
    });
    if (!out.ok) throw new Error('seed failed: ' + out.error);
  });
}
