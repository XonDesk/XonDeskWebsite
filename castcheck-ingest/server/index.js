// server/index.js — the castcheck ingest service.
//
// In production this is api.xondesk.com. It does two jobs:
//   1. Ingest: accept report() POSTs from receivers, dedupe on eventId,
//      append to a JSONL log, and serve them back as JSON.
//   2. Static: serve the harness (runner, receiver, tests, config, media)
//      the same way the website does, under /castcheck/. This lets you
//      self-host the whole tool on a LAN machine for devices that cannot
//      reach the public site.
//
// Plain node, zero build steps, no dependencies.

import http from 'node:http';
import { readFile, appendFile, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(here, '..', '..', 'public'); // repo public/ folder
const LOG_PATH = join(here, '..', 'events.jsonl');
const PORT = Number(process.env.PORT) || 8080;

// ---- In-memory event store, backed by the JSONL log --------------------
const events = [];          // ordered records we have accepted
const seen = new Set();     // eventIds we have already accepted (dedupe)

function loadLog() {
  if (!existsSync(LOG_PATH)) { return; }
  const lines = readFileSync(LOG_PATH, 'utf8').split('\n');
  for (const line of lines) {
    if (!line.trim()) { continue; }
    try {
      const rec = JSON.parse(line);
      if (rec.eventId && !seen.has(rec.eventId)) {
        seen.add(rec.eventId);
        events.push(rec);
      }
    } catch (e) { /* skip a corrupt line */ }
  }
}
loadLog();

// ---- Helpers -----------------------------------------------------------
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body), ...CORS });
  res.end(body);
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---- Static file serving under /castcheck ------------------------------
function serveStatic(req, res, urlPath) {
  // Map "/" to the runner, and a trailing slash to that folder's index.
  if (urlPath === '/') { urlPath = '/castcheck/runner/index.html'; }
  if (urlPath.endsWith('/')) { urlPath += 'index.html'; }

  // Resolve under PUBLIC_DIR and refuse to escape it.
  const rel = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }
  readFile(filePath, (err, data) => {
    if (err) {
      // A directory request without a trailing slash: try its index.html.
      if (!extname(filePath)) {
        readFile(join(filePath, 'index.html'), (e2, d2) => {
          if (e2) { sendJson(res, 404, { error: 'not found', path: urlPath }); }
          else { res.writeHead(200, { 'Content-Type': TYPES['.html'] }); res.end(d2); }
        });
        return;
      }
      sendJson(res, 404, { error: 'not found', path: urlPath });
      return;
    }
    const type = TYPES[extname(filePath)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    res.end(data);
  });
}

// ---- Request router ----------------------------------------------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;
  process.stdout.write('REQ ' + new Date().toISOString() + ' ' + req.method + ' ' + path + '\n');

  // CORS preflight for /ingest.
  if (req.method === 'OPTIONS' && path === '/ingest') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  // Ingest a report. Dedupe on eventId.
  if (req.method === 'POST' && path === '/ingest') {
    let rec;
    try {
      rec = JSON.parse(await readBody(req));
    } catch (e) {
      sendJson(res, 400, { error: 'bad json' });
      return;
    }
    if (!rec || typeof rec.eventId !== 'string') {
      sendJson(res, 400, { error: 'missing eventId' });
      return;
    }
    if (seen.has(rec.eventId)) {
      sendJson(res, 200, { ok: true, deduped: true, eventId: rec.eventId });
      return;
    }
    rec.rt = Date.now(); // server receive time
    seen.add(rec.eventId);
    events.push(rec);
    appendFile(LOG_PATH, JSON.stringify(rec) + '\n', () => {});
    sendJson(res, 200, { ok: true, deduped: false, eventId: rec.eventId,
      count: events.length });
    return;
  }

  // Read back the most recent events.
  if (req.method === 'GET' && path === '/events') {
    const n = Math.max(0, Math.min(1000, Number(url.searchParams.get('last')) || 50));
    sendJson(res, 200, events.slice(-n));
    return;
  }

  // Everything else is a static file.
  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res, path);
    return;
  }

  sendJson(res, 405, { error: 'method not allowed' });
});

server.listen(PORT, () => {
  process.stdout.write('castcheck ingest listening on http://localhost:' + PORT + '\n');
  process.stdout.write('  harness:  http://localhost:' + PORT + '/castcheck/runner/\n');
  process.stdout.write('  ingest:   POST http://localhost:' + PORT + '/ingest\n');
  process.stdout.write('  events:   GET  http://localhost:' + PORT + '/events?last=N\n');
});
