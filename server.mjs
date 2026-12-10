/* NEXUS ENGINE — خادم واحد يخدم كل ما يحتاجه موقع NEXUS ONE:
   1) WebSocket بروتوكول سطح المكتب على /engine/<secret>  (hello → ready{desktop,vncUrl})
   2) جسر RFB على /websockify/<secret> يصل noVNC بـ x11vnc
   3) صفحة noVNC على /vnc/vnc.html
   4) أدوات الحاسوب على /tool/*  (لقطة، نقر، كتابة، مفتاح، تنشيط نافذة، تنفيذ، متصفح)
   كل شيء على منفذ واحد لأن منصات الاستضافة المجانية تعطي منفذاً عاماً واحداً. */

import http from 'node:http';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir } from 'node:fs/promises';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const run = promisify(execFile);

const PORT = Number(process.env.PORT || 7860);
const DISPLAY = process.env.DISPLAY || ':99';
const TOKEN = process.env.NEXUS_ENGINE_TOKEN || '';
const VNC_PORT = Number(process.env.VNC_PORT || 5900);
const NOVNC_DIR = process.env.NOVNC_DIR || '/usr/share/novnc';
const CHROME = process.env.CHROME_BIN || 'google-chrome';
const SHOT = '/tmp/nexus-engine-shot.png';
const PUBLIC_BASE = (process.env.PUBLIC_BASE || '').replace(/\/$/, '');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-nexus-token', 'access-control-allow-methods': 'GET,POST,OPTIONS' });
  res.end(body);
}
function sha(buf) { return createHash('sha256').update(buf).digest('hex'); }
async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
function same(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
async function has(bin) { try { await run('which', [bin]); return true; } catch { return false; } }

const xdo = (args, opts = {}) => run('xdotool', args, { env: { ...process.env, DISPLAY }, timeout: 12000, ...opts });

async function health() {
  let geometry = null;
  try { const { stdout } = await xdo(['getdisplaygeometry']); const [w, h] = stdout.trim().split(/\s+/).map(Number); geometry = { w, h }; } catch {}
  const vncUp = await new Promise((resolve) => {
    const s = net.connect(VNC_PORT, '127.0.0.1');
    s.setTimeout(1500);
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
  return {
    ok: Boolean(geometry) && vncUp,
    at: new Date().toISOString(),
    display: { name: DISPLAY, alive: Boolean(geometry), geometry },
    vnc: { port: VNC_PORT, up: vncUp },
    tools: { xdotool: await has('xdotool'), scrot: await has('scrot'), chrome: await has(CHROME) },
    guard: TOKEN ? 'token' : 'open',
  };
}

async function screenshot() {
  await run('scrot', ['-o', SHOT], { env: { ...process.env, DISPLAY }, timeout: 15000 });
  const buf = await readFile(SHOT);
  return { ok: true, bytes: buf.length, sha256: sha(buf), file: SHOT, at: new Date().toISOString() };
}
async function click(x, y) {
  await xdo(['mousemove', String(Math.round(x)), String(Math.round(y))]);
  await xdo(['click', '1']);
  let cursor = null;
  try { const { stdout } = await xdo(['getmouselocation']); cursor = stdout.trim(); } catch {}
  return { ok: true, clicked: { x: Math.round(x), y: Math.round(y) }, cursor };
}
async function typeText(text) {
  if (!text || !String(text).trim()) return { ok: false, error: 'TEXT_EMPTY' };
  await xdo(['type', '--clearmodifiers', '--delay', '12', String(text)], { timeout: 25000 });
  return { ok: true, chars: String(text).length };
}
async function pressKey(key) {
  if (!key) return { ok: false, error: 'KEY_EMPTY' };
  await xdo(['key', '--clearmodifiers', String(key)], { timeout: 8000 });
  return { ok: true, key: String(key) };
}
async function activeWindow() {
  try { const { stdout } = await xdo(['getactivewindow', 'getwindowname']); return stdout.trim(); } catch { return ''; }
}
async function focusWindow(title) {
  if (!title) return { ok: false, error: 'TITLE_EMPTY' };
  let ids = '';
  try { const r = await xdo(['search', '--onlyvisible', '--name', String(title)]); ids = r.stdout.trim(); } catch { return { ok: false, error: 'WINDOW_NOT_FOUND', title }; }
  const first = ids.split(/\s+/)[0];
  await xdo(['windowactivate', '--sync', first]);
  let name = '';
  try { const r = await xdo(['getwindowname', first]); name = r.stdout.trim(); } catch {}
  return { ok: true, window: name, id: first };
}
async function execCommand(cmd) {
  if (!cmd || !String(cmd).trim()) return { ok: false, error: 'CMD_EMPTY' };
  try {
    const { stdout, stderr } = await run('bash', ['-lc', String(cmd)], { timeout: 30000, maxBuffer: 1024 * 1024 });
    return { ok: true, stdout: stdout.slice(0, 4000), stderr: stderr.slice(0, 2000) };
  } catch (e) {
    return { ok: false, error: 'EXEC_FAILED', code: e.code ?? null, stdout: String(e.stdout || '').slice(0, 2000), stderr: String(e.stderr || e.message || '').slice(0, 2000) };
  }
}
async function browserOpen(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) return { ok: false, error: 'BAD_SCHEME' };
  const out = `/tmp/nexus-page-${randomBytes(4).toString('hex')}.html`;
  const args = ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--virtual-time-budget=8000', '--dump-dom', u.href];
  const { stdout } = await run(CHROME, args, { timeout: 45000, maxBuffer: 12 * 1024 * 1024 });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(out, stdout, 'utf8');
  const title = (stdout.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1].replace(/\s+/g, ' ').trim();
  const text = stdout.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return { ok: true, url: u.href, title, chars: text.length, sha256: sha(Buffer.from(stdout)), excerpt: text.slice(0, 240) };
}

async function serveStatic(res, pathname) {
  const rel = pathname === '/' ? '/vnc.html' : pathname;
  const root = path.resolve(NOVNC_DIR);
  const file = path.resolve(root, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end('forbidden'); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('404'); }
}

/* ---------------- بروتوكول سطح المكتب كما يتوقعه موقع NEXUS ONE ---------------- */
const DESKTOP_NAME = process.env.DESKTOP_NAME || 'nexus-desktop';
function vncUrlFor(secret) {
  const base = PUBLIC_BASE || `http://127.0.0.1:${PORT}`;
  const pass = process.env.VNC_PASSWORD ? `&password=${encodeURIComponent(process.env.VNC_PASSWORD)}` : '';
  return `${base}/vnc/vnc.html?autoconnect=1&resize=scale&reconnect=1&path=websockify/${secret}${pass}`;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'OPTIONS') return json(res, 204, {});
  const remote = (req.socket.remoteAddress || '').replace('::ffff:', '');
  const proxied = Boolean(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  const local = !proxied && ['127.0.0.1', '::1', 'localhost'].includes(remote);

  try {
    if (u.pathname === '/health') return json(res, 200, await health());

    const tool = u.pathname.match(/^\/tool\/([a-z]+)$/);
    if (tool) {
      if (TOKEN && !same(req.headers['x-nexus-token'] || '', TOKEN)) return json(res, 401, { ok: false, error: 'UNAUTHORIZED' });
      const name = tool[1];
      if (name === 'screenshot') return json(res, 200, await screenshot());
      if (name === 'shot') {
        try { const buf = await readFile(SHOT); res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); return res.end(buf); }
        catch { res.writeHead(404); return res.end('no shot'); }
      }
      if (name === 'click') { const b = await body(req); return json(res, 200, await click(Number(b.x) || 0, Number(b.y) || 0)); }
      if (name === 'type') { const b = await body(req); return json(res, 200, await typeText(b.text)); }
      if (name === 'key') { const b = await body(req); return json(res, 200, await pressKey(b.key)); }
      if (name === 'focus') { const b = await body(req); return json(res, 200, await focusWindow(b.title)); }
      if (name === 'window') return json(res, 200, { ok: true, window: await activeWindow() });
      if (name === 'exec') { const b = await body(req); return json(res, 200, await execCommand(b.cmd)); }
      if (name === 'browser') { const b = await body(req); return json(res, 200, await browserOpen(b.url || 'https://example.com')); }
      return json(res, 404, { ok: false, error: 'NO_SUCH_TOOL' });
    }

    if (u.pathname === '/vnc' || u.pathname.startsWith('/vnc/')) return serveStatic(res, u.pathname.replace(/^\/vnc/, ''));
    return json(res, 404, { ok: false, error: 'NOT_FOUND', hint: 'use /health, /tool/<name>, /vnc/vnc.html, /engine/<secret>' });
  } catch (e) {
    return json(res, 500, { ok: false, error: 'FAILED', detail: String(e && e.message ? e.message : e).slice(0, 200) });
  }
});

const wssEngine = new WebSocketServer({ noServer: true });
const wssRfb = new WebSocketServer({ noServer: true });

wssEngine.on('connection', (ws, req, secret) => {
  let control = false;
  let lastRestart = 0;
  ws.send(JSON.stringify({ type: 'ready', desktop: DESKTOP_NAME, vncUrl: vncUrlFor(secret) }));
  const push = async () => {
    if (ws.readyState !== ws.OPEN) return;
    ws.send(JSON.stringify({ type: 'state', state: { desktop: DESKTOP_NAME, window: await activeWindow(), at: new Date().toISOString() } }));
  };
  const timer = setInterval(push, 5000);
  ws.on('message', async (raw) => {
    let msg = {};
    try { msg = JSON.parse(String(raw)); } catch { return ws.send(JSON.stringify({ type: 'error', reason: 'BAD_JSON' })); }
    if (msg.type === 'hello') { control = Array.isArray(msg.capabilities) && msg.capabilities.includes('pointer'); return ws.send(JSON.stringify({ type: 'ready', desktop: DESKTOP_NAME, vncUrl: vncUrlFor(secret) })); }
    if (msg.type === 'command') {
      if (!control) return ws.send(JSON.stringify({ type: 'error', reason: 'NO_CONTROL_CAPABILITY' }));
      if (msg.action === 'restart') {
        if (Date.now() - lastRestart < 10000) return ws.send(JSON.stringify({ type: 'error', reason: 'RESTART_RATE_LIMITED' }));
        lastRestart = Date.now();
        await execCommand('bash ./restart-desktop.sh || true');
        return ws.send(JSON.stringify({ type: 'ready', desktop: DESKTOP_NAME, vncUrl: vncUrlFor(secret) }));
      }
      if (msg.action === 'stop') { ws.send(JSON.stringify({ type: 'closed', reason: 'STOPPED_BY_USER' })); return ws.close(); }
      return ws.send(JSON.stringify({ type: 'error', reason: 'UNKNOWN_COMMAND' }));
    }
  });
  ws.on('close', () => clearInterval(timer));
});

wssRfb.on('connection', (ws) => {
  const tcp = net.connect(VNC_PORT, '127.0.0.1');
  tcp.on('data', (d) => { if (ws.readyState === ws.OPEN) ws.send(d); });
  ws.on('message', (d) => { if (tcp.writable) tcp.write(d); });
  const close = () => { try { tcp.destroy(); } catch {} try { ws.close(); } catch {} };
  tcp.on('error', close); tcp.on('close', close); ws.on('close', close); ws.on('error', close);
});

server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const eng = u.pathname.match(/^\/engine\/([A-Za-z0-9_-]+)$/);
  const rfb = u.pathname.match(/^\/websockify\/([A-Za-z0-9_-]+)$/);
  const ok = (secret) => !TOKEN || same(secret, TOKEN);
  if (eng) {
    if (!ok(eng[1])) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
    return wssEngine.handleUpgrade(req, socket, head, (ws) => wssEngine.emit('connection', ws, req, eng[1]));
  }
  if (rfb) {
    if (!ok(rfb[1])) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
    return wssRfb.handleUpgrade(req, socket, head, (ws) => wssRfb.emit('connection', ws, req));
  }
  socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
  socket.destroy();
});

server.listen(PORT, '0.0.0.0', async () => {
  const h = await health();
  console.log(JSON.stringify({ ready: true, port: PORT, health: h }));
});
