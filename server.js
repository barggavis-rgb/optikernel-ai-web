// OptiKernel AI web server. Zero dependencies: Node 18+.
// Serves the app, keeps AGNES_API_KEY server-side, proxies Agnes calls,
// and runs the sandboxed parity check (verify/verify.py).
import http from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// Minimal .env loader
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const KEY = process.env.AGNES_API_KEY || '';
const BASE = (process.env.AGNES_BASE_URL || 'https://apihub.agnes-ai.com/v1').replace(/\/$/, '');
const MODELS = [process.env.AGNES_MODEL || 'agnes-2.5-flash', process.env.AGNES_FALLBACK_MODEL || 'agnes-2.0-flash'];
const PORT = Number(process.env.PORT || 5173);
const PY = process.env.PYTHON || 'python3';
const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
const DB = !!(SB_URL && SB_KEY);

// ---- Supabase (PostgREST over fetch; no SDK needed) ----
async function sb(pathAndQuery, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: SB_KEY, 'Content-Type': 'application/json' };
  // New-style secret keys (sb_secret_...) are not JWTs: send them only as apikey.
  if (!SB_KEY.startsWith('sb_')) headers.Authorization = `Bearer ${SB_KEY}`;
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${SB_URL}/rest/v1/${pathAndQuery}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) {
    const e = new Error(`Supabase ${r.status}: ${text.slice(0, 300)}`);
    e.status = r.status === 404 ? 500 : r.status;
    if (/relation .* does not exist|Could not find the table/i.test(text)) e.message = 'Supabase tables missing: run supabase/schema.sql in the SQL editor.';
    throw e;
  }
  return text ? JSON.parse(text) : null;
}
const KERNEL_COLS = ['id', 'name', 'backend', 'status', 'speedup', 'max_delta', 'attempts', 'tokens', 'baseline_ms', 'kernel_ms', 'mode', 'sample', 'code', 'kernel', 'entry', 'explain', 'created_at'];
// app shape <-> table shape
const toRow = h => ({ id: String(h.id), name: String(h.name).slice(0, 200), backend: h.backend, status: h.status, speedup: h.speedup ?? null, max_delta: h.maxDelta ?? null,
  attempts: h.attempts ?? 1, tokens: Math.round(h.tokens || 0), baseline_ms: h.baselineMs ?? null, kernel_ms: h.kernelMs ?? null, mode: h.mode || 'live',
  sample: !!h.sample, code: h.code ?? null, kernel: h.kernel ?? null, entry: h.entry ?? null, explain: h.explain ?? null, created_at: h.at || new Date().toISOString() });
const fromRow = r => ({ id: r.id, name: r.name, backend: r.backend, status: r.status, speedup: r.speedup, maxDelta: r.max_delta, attempts: r.attempts, tokens: r.tokens,
  baselineMs: r.baseline_ms, kernelMs: r.kernel_ms, mode: r.mode, sample: r.sample, code: r.code, kernel: r.kernel, entry: r.entry, explain: r.explain, at: r.created_at });
// ---- Supabase Auth (GoTrue REST), proxied so no key reaches the browser ----
const AUTH_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || SB_KEY;
const AUTH = !!(SB_URL && AUTH_KEY);
async function gotrue(path, { method = 'POST', body, token } = {}) {
  const headers = { apikey: AUTH_KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${SB_URL}/auth/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.msg || j.error_description || j.message || j.error || `Auth error ${r.status}`); e.status = r.status >= 500 ? 502 : 400; throw e; }
  return j;
}
const COOKIE = 'optk_sess';
function readSess(req) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  try { return JSON.parse(Buffer.from(m[1], 'base64url').toString()); } catch { return null; }
}
function writeSess(req, res, s) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', s
    ? `${COOKIE}=${Buffer.from(JSON.stringify(s)).toString('base64url')}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${secure}`
    : `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`);
}
// Where email links (confirm, reset) send people back to: the page they used, e.g. the tunnel URL or localhost.
// Supabase only honours it if it is listed under Authentication > URL Configuration > Redirect URLs.
function redirQ(b) {
  try { const u = new URL(String(b.redirect || '')); if (!/^https?:$/.test(u.protocol)) return ''; return '?redirect_to=' + encodeURIComponent(u.origin + '/'); }
  catch { return ''; }
}
const sessFrom = j => ({ a: j.access_token, r: j.refresh_token, e: Date.now() + (j.expires_in || 3600) * 1000 - 60000 });
const pubUser = u => u ? { id: u.id, email: u.email, name: u.user_metadata?.name || null } : null;
function validCreds(b) {
  const email = String(b.email || '').trim(), password = String(b.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(new Error('Enter a valid email address.'), { status: 400 });
  if (password.length < 6) throw Object.assign(new Error('Password must be at least 6 characters.'), { status: 400 });
  return { email, password };
}
// ---- Whose Agnes key pays for a request ----
// 1. A user's own key (Settings, sent as X-Agnes-Key, never stored or logged here).
// 2. The owner's .env key, only for: requests from this machine (localhost),
//    signed-in emails in AGNES_OWNER_EMAILS, or everyone if AGNES_SHARE_KEY says so.
// 3. Otherwise none: the app runs in demo mode for that person.
const SHARE = (process.env.AGNES_SHARE_KEY || 'owner').toLowerCase();   // owner | signed-in | everyone
const OWNERS = (process.env.AGNES_OWNER_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
function isLocal(req) {
  const ip = req.socket.remoteAddress || '';
  return !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'] && /^(::1$|127\.|::ffff:127\.)/.test(ip);
}
const userCache = new Map();
async function userOf(req) {
  const s = readSess(req); if (!s || !AUTH) return null;
  const hit = userCache.get(s.a); if (hit && hit.t > Date.now()) return hit.u;
  const u = await gotrue('user', { method: 'GET', token: s.a }).then(pubUser).catch(() => null);
  userCache.set(s.a, { u, t: Date.now() + 5 * 60e3 }); if (userCache.size > 500) userCache.clear();
  return u;
}
async function agnesKeyFor(req) {
  const own = String(req.headers['x-agnes-key'] || '').trim();
  if (own.length >= 8 && own.length <= 400 && !/\s/.test(own)) return { key: own, source: 'yours' };
  if (!KEY) return null;
  if (SHARE === 'everyone' || isLocal(req)) return { key: KEY, source: 'owner' };
  const u = await userOf(req); if (!u) return null;
  if (SHARE === 'signed-in' || OWNERS.includes(String(u.email).toLowerCase())) return { key: KEY, source: 'owner' };
  return null;
}
let dbInfo = null;
async function probeDb() {
  if (!DB) return { ok: false, reason: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set' };
  try { await sb('kernels?select=id&limit=1'); dbInfo = { ok: true, project: new URL(SB_URL).hostname.split('.')[0] }; }
  catch (e) { dbInfo = { ok: false, reason: e.message }; }
  return dbInfo;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readBody(req, limit = 2e6) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('body too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Call Agnes with model fallback and 429 backoff with jitter.
async function agnes(payload, key = KEY) {
  let lastErr;
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ ...payload, model }),
      });
      if (r.ok) return { r, model };
      const text = await r.text().catch(() => '');
      lastErr = new Error(`Agnes ${r.status}: ${text.slice(0, 300)}`);
      lastErr.status = r.status;
      if (r.status === 429 || r.status >= 500) { await sleep(800 * 2 ** attempt + Math.random() * 400); continue; }
      break; // 4xx other than 429: try the fallback model
    }
  }
  throw lastErr;
}

let verifierInfo = null;
function runPython(args, input, timeoutMs, cwd) {
  return new Promise(resolve => {
    const p = spawn(PY, ['-I', ...args], { cwd, env: { PATH: process.env.PATH, HOME: cwd || tmpdir(), NUMBA_CACHE_DIR: cwd || tmpdir(), PYTHONDONTWRITEBYTECODE: '1' } });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); err += '\nTimed out'; }, timeoutMs);
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(t); resolve({ code: -1, out, err: String(e) }); });
    p.on('close', code => { clearTimeout(t); resolve({ code, out, err }); });
    if (input) p.stdin.end(input); else p.stdin.end();
  });
}
async function probeVerifier() {
  if (verifierInfo) return verifierInfo;
  const r = await runPython([path.join(ROOT, 'verify', 'verify.py'), '--probe'], null, 30000);
  try { verifierInfo = JSON.parse(r.out); } catch { verifierInfo = { ok: false, reason: (r.err || 'python not found').slice(-200) }; }
  return verifierInfo;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/status') {
      const v = await probeVerifier();
      const db = dbInfo?.ok ? dbInfo : await probeDb();
      const k = await agnesKeyFor(req);
      return send(res, 200, { agnes: !!k, keySource: k?.source || null, ownerKey: !!KEY, share: SHARE, model: MODELS[0], fallback: MODELS[1], verifier: v, db, auth: AUTH });
    }
    // ---- auth ----
    if (url.pathname.startsWith('/api/auth/')) {
      if (!AUTH) return send(res, 503, { error: 'Sign-in is not set up: add SUPABASE_URL and a Supabase key to .env.' });
      const what = url.pathname.slice('/api/auth/'.length);
      if (what === 'me') {
        let s = readSess(req);
        if (!s) return send(res, 200, { user: null });
        try {
          if (Date.now() > s.e) { s = sessFrom(await gotrue('token?grant_type=refresh_token', { body: { refresh_token: s.r } })); writeSess(req, res, s); }
          return send(res, 200, { user: pubUser(await gotrue('user', { method: 'GET', token: s.a })) });
        } catch { writeSess(req, res, null); return send(res, 200, { user: null }); }
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      const b = await readBody(req, 1e4);
      if (what === 'login') {
        const j = await gotrue('token?grant_type=password', { body: validCreds(b) });
        writeSess(req, res, sessFrom(j));
        return send(res, 200, { user: pubUser(j.user || await gotrue('user', { method: 'GET', token: j.access_token }).catch(() => null)) });
      }
      if (what === 'signup') {
        const c = validCreds(b);
        const j = await gotrue('signup' + redirQ(b), { body: { ...c, data: b.name ? { name: String(b.name).slice(0, 80) } : undefined } });
        if (j.access_token) { writeSess(req, res, sessFrom(j)); return send(res, 200, { user: pubUser(j.user || await gotrue('user', { method: 'GET', token: j.access_token }).catch(() => null)) }); }
        return send(res, 200, { user: null, confirm: true });
      }
      if (what === 'recover') {
        const email = String(b.email || '').trim();
        if (!email) return send(res, 400, { error: 'Enter your email first.' });
        await gotrue('recover' + redirQ(b), { body: { email } });
        return send(res, 200, { ok: true });
      }
      if (what === 'resend') {
        const email = String(b.email || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'Type your email above first.' });
        await gotrue('resend' + redirQ(b), { body: { type: 'signup', email } });
        return send(res, 200, { ok: true });
      }
      if (what === 'session') {
        // Tokens from an email link (confirm sign-up / reset password) arrive in the page's URL hash.
        const a = String(b.access_token || ''), r = String(b.refresh_token || '');
        if (!a || !r || a.length > 4000 || r.length > 400) return send(res, 400, { error: 'That link is incomplete.' });
        const u = await gotrue('user', { method: 'GET', token: a });
        writeSess(req, res, sessFrom({ access_token: a, refresh_token: r, expires_in: Math.min(+b.expires_in || 3600, 86400) }));
        return send(res, 200, { user: pubUser(u) });
      }
      if (what === 'password') {
        const s = readSess(req);
        if (!s) return send(res, 401, { error: 'Your reset link session ended. Ask for a new link.' });
        const password = String(b.password || '');
        if (password.length < 6) return send(res, 400, { error: 'Password must be at least 6 characters.' });
        const u = await gotrue('user', { method: 'PUT', token: s.a, body: { password } });
        return send(res, 200, { user: pubUser(u) });
      }
      if (what === 'logout') {
        const s = readSess(req);
        if (s) await gotrue('logout', { token: s.a }).catch(() => {});
        writeSess(req, res, null);
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'unknown auth route' });
    }
    // ---- kernel registry ----
    if (url.pathname.startsWith('/api/') && ['/api/kernels', '/api/runs', '/api/chat'].includes(url.pathname) && !DB)
      return send(res, 503, { error: 'Supabase not configured' });
    if (url.pathname === '/api/kernels' && req.method === 'GET') {
      const rows = await sb(`kernels?select=${KERNEL_COLS.join(',')}&order=created_at.asc&limit=1000`);
      return send(res, 200, rows.map(fromRow));
    }
    if (url.pathname === '/api/kernels' && req.method === 'POST') {
      const body = await readBody(req);
      const list = (Array.isArray(body) ? body : [body]).slice(0, 500).map(toRow);
      const rows = await sb('kernels?on_conflict=id', { method: 'POST', body: list, prefer: 'resolution=merge-duplicates,return=representation' });
      return send(res, 200, rows.map(fromRow));
    }
    if (url.pathname === '/api/kernels' && req.method === 'DELETE') {
      const which = url.searchParams.get('which');
      const id = url.searchParams.get('id');
      const filter = id ? `id=eq.${encodeURIComponent(id)}` : which === 'sample' ? 'sample=is.true' : which === 'all' ? 'id=not.is.null' : null;
      if (!filter) return send(res, 400, { error: 'pass ?which=all|sample or ?id=' });
      await sb(`kernels?${filter}`, { method: 'DELETE' });
      return send(res, 200, { ok: true });
    }
    // ---- pipeline runs (audit log of every run, approved or not) ----
    if (url.pathname === '/api/runs' && req.method === 'POST') {
      const r = await readBody(req);
      const row = { id: String(r.id), name: r.name, backend: r.backend, mode: r.mode, status: r.status, config: r.cfg || null, analysis: r.analysis || null,
        verify: r.verify || null, attempts: (r.attempts || []).map(({ entry, notes, result }) => ({ entry, notes, result })), events: r.events || [],
        tokens: Math.round(r.tokens || 0), code: r.code || null, kernel: r.kernel || null,
        started_at: r.started ? new Date(r.started).toISOString() : null, ended_at: r.ended ? new Date(r.ended).toISOString() : null };
      await sb('runs?on_conflict=id', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates' });
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/runs' && req.method === 'GET') {
      const rows = await sb('runs?select=id,name,backend,mode,status,tokens,verify,started_at,ended_at&order=created_at.desc&limit=50');
      return send(res, 200, rows);
    }
    // ---- assistant chat history ----
    if (url.pathname === '/api/chat' && req.method === 'GET') {
      const sid = url.searchParams.get('session') || '';
      const rows = await sb(`chat_messages?select=role,content,model,created_at&session_id=eq.${encodeURIComponent(sid)}&order=id.asc&limit=200`);
      return send(res, 200, rows);
    }
    if (url.pathname === '/api/chat' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.clear) { await sb(`chat_messages?session_id=eq.${encodeURIComponent(b.session)}`, { method: 'DELETE' }); return send(res, 200, { ok: true }); }
      const msgs = (b.messages || []).filter(m => m.role === 'user' || m.role === 'assistant').map(m => ({ session_id: String(b.session), role: m.role, content: String(m.content).slice(0, 20000), model: m.model || null }));
      if (msgs.length) await sb('chat_messages', { method: 'POST', body: msgs });
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/agnes' && req.method === 'POST') {
      const k = await agnesKeyFor(req);
      if (!k) return send(res, 403, { error: 'No Agnes key for you: add your own key in Settings (demo mode still works).' });
      const body = await readBody(req);
      if (body.ping) { await agnes({ messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false }, k.key); return send(res, 200, { ok: true, source: k.source }); }
      const payload = { messages: body.messages, temperature: body.temperature ?? 0.2, stream: !!body.stream };
      if (body.json) payload.response_format = { type: 'json_object' };
      if (body.max_tokens) payload.max_tokens = body.max_tokens;
      const { r, model } = await agnes(payload, k.key);
      if (body.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Agnes-Model': model });
        for await (const chunk of r.body) res.write(chunk);
        return res.end();
      }
      const data = await r.json();
      return send(res, 200, { model, content: data.choices?.[0]?.message?.content ?? '', usage: data.usage || null });
    }
    if (url.pathname === '/api/verify' && req.method === 'POST') {
      const body = await readBody(req);
      const v = await probeVerifier();
      if (!v.ok) return send(res, 200, { ok: false, unavailable: true, reason: v.reason || 'numpy/numba not installed' });
      const dir = await mkdtemp(path.join(tmpdir(), 'optk-'));
      try {
        const r = await runPython([path.join(ROOT, 'verify', 'verify.py')], JSON.stringify(body), 120000, dir);
        let result;
        try { result = JSON.parse(r.out.trim().split('\n').pop()); } catch { result = { ok: false, error: (r.err || r.out || 'verifier crashed').slice(-2000) }; }
        return send(res, 200, result);
      } finally { rm(dir, { recursive: true, force: true }).catch(() => {}); }
    }
    // Static files
    let p = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const file = path.normalize(path.join(ROOT, 'public', p));
    if (!file.startsWith(path.join(ROOT, 'public'))) return send(res, 403, 'forbidden', 'text/plain');
    const data = await readFile(file).catch(() => null);
    if (!data) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: String(e.message || e) });
    else res.end();
  }
});

server.listen(PORT, async () => {
  const v = await probeVerifier();
  console.log(`\n  OptiKernel AI  ->  http://localhost:${PORT}`);
  console.log(`  Agnes:    ${KEY ? `live (${MODELS[0]}, fallback ${MODELS[1]}); your key is shared with: ${SHARE === 'everyone' ? 'everyone' : SHARE === 'signed-in' ? 'signed-in users' : 'this laptop' + (OWNERS.length ? ' + ' + OWNERS.join(', ') : '')}; others can add their own key` : 'DEMO MODE unless users add their own key (set AGNES_API_KEY in .env)'}`);
  const db = await probeDb();
  console.log(`  Sign-in:  ${AUTH ? 'Supabase Auth (email + password)' : 'off (guest only)'}`);
  console.log(`  Database: ${db.ok ? `Supabase (${db.project})` : `browser only (${db.reason})`}`);
  console.log(`  Verifier: ${v.ok ? `ready (numba ${v.numba}${v.torch ? `, torch ${v.torch}` : ', NumPy reference shim'})` : `off (${v.reason})`}\n`);
});
