// ---------- utilities ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10);
const store = {
  get(k, d) { try { const v = localStorage.getItem('optk.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('optk.' + k, JSON.stringify(v)); } catch {} },
};
const fmtX = v => v == null ? '—' : (v >= 10 ? v.toFixed(1) : v.toFixed(2)) + '×';
const fmtD = v => v == null ? '—' : v === 0 ? '0' : v.toExponential(1).replace('e-', 'e-').replace('e+', 'e');
const fmtMs = v => v == null ? '—' : v < 1 ? v.toFixed(2) + ' ms' : v.toFixed(1) + ' ms';
const tol = v => Number(v).toExponential(0).replace('e-', 'e-');
const fmtN = v => v == null ? '—' : Math.round(v).toLocaleString();
function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}
const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  $('#toasts').append(t); setTimeout(() => t.remove(), 4200);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
  catch { toast('Copy was blocked here. Select the text and copy it manually.'); }
}
function modal(title, html) {
  $('#mTitle').textContent = title; $('#mBody').innerHTML = html; $('#modal').classList.add('on');
}
function closeModal() { $('#modal').classList.remove('on'); }
function exportFile(name, text, mime = 'text/plain') {
  modal('Export ' + name, `<p class="note">Download the file, or copy it if downloads are blocked in this view.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" id="exDl"><svg><use href="#i-down"/></svg>Download ${esc(name)}</button><button class="btn" id="exCp">Copy</button></div>
    <pre>${esc(text)}</pre>`);
  $('#exDl').onclick = () => {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { toast('Download blocked here. Use Copy instead.'); }
  };
  $('#exCp').onclick = () => copy(text);
}

// ---------- python highlighter ----------
const KW = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '));
const BI = new Set('range len float int print abs min max sum zip enumerate isinstance tuple list dict'.split(' '));
function hl(src) {
  const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(@[\w.]+)|(\b\d+\.?\d*(?:e[+-]?\d+)?\b)|([A-Za-z_]\w*)/g;
  let out = '', last = 0, m, prevDef = false;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index)); last = re.lastIndex;
    const [t, com, str, dec, num, id] = m;
    if (com) out += `<span class="tk-com">${esc(t)}</span>`;
    else if (str) out += `<span class="tk-str">${esc(t)}</span>`;
    else if (dec) out += `<span class="tk-dec">${esc(t)}</span>`;
    else if (num) out += `<span class="tk-num">${esc(t)}</span>`;
    else if (id) {
      if (prevDef) { out += `<span class="tk-fn">${esc(t)}</span>`; prevDef = false; continue; }
      if (KW.has(t)) { out += `<span class="tk-kw">${t}</span>`; prevDef = t === 'def' || t === 'class'; continue; }
      out += BI.has(t) ? `<span class="tk-bi">${t}</span>` : esc(t);
    }
    prevDef = false;
  }
  return out + esc(src.slice(last));
}

// ---------- tiny markdown ----------
function md(src) {
  const blocks = [];
  let s = String(src || '').replace(/```(\w*)\n?([\s\S]*?)(```|$)/g, (_, lang, code) => {
    blocks.push({ lang: lang || 'text', code: code.replace(/\n$/, '') });
    return `\u0000${blocks.length - 1}\u0000`;
  });
  s = esc(s);
  const inline = t => t.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const out = []; let list = null;
  for (const line of s.split('\n')) {
    const cb = line.match(/^\u0000(\d+)\u0000$/);
    const li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (li) { if (!list) { list = []; } list.push(`<li>${inline(li[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    if (cb) { const b = blocks[+cb[1]]; out.push(`<div class="cblock"><div class="ch"><span>${esc(b.lang)}</span><button class="btn sm ghost" data-copy="${+cb[1]}">Copy</button></div><pre>${b.lang === 'python' || b.lang === 'py' ? hl(b.code) : esc(b.code)}</pre></div>`); continue; }
    const h = line.match(/^#{1,4}\s+(.*)/);
    if (h) { out.push(`<h3>${inline(h[1])}</h3>`); continue; }
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`<ul>${list.join('')}</ul>`);
  const html = out.join('').replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(blocks[+i].code)}</code>`);
  return { html, blocks };
}

// ---------- line diff ----------
function diff(a, b) {
  const A = a.split('\n'), B = b.split('\n'), n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push([' ', A[i]]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push(['-', A[i++]]);
    else out.push(['+', B[j++]]);
  }
  while (i < n) out.push(['-', A[i++]]);
  while (j < m) out.push(['+', B[j++]]);
  return out;
}

// ---------- state ----------
const STAGES = [
  { id: 'ingest', name: 'Ingest', icon: 'in', agnes: false, desc: 'Parse the PyTorch function from the Workbench and find its entry point and arguments.' },
  { id: 'analyze', name: 'Analyze', icon: 'scan', agnes: true, desc: 'Agnes reads shapes, memory traffic and fusion opportunities, and picks benchmark inputs.' },
  { id: 'synthesize', name: 'Synthesize', icon: 'spark', agnes: true, desc: 'Agnes writes a fused Numba (CPU) or Triton (GPU) kernel with the same signature.' },
  { id: 'verify', name: 'Verify', icon: 'shield', agnes: false, desc: 'A no-network sandbox runs reference and kernel on stress inputs, checks parity within atol, then profiles both.' },
  { id: 'selfcorrect', name: 'Self-correct', icon: 'loop', agnes: true, desc: 'If verification fails, the traceback or parity report goes back to Agnes for a fix.' },
  { id: 'explain', name: 'Explain', icon: 'book', agnes: true, desc: 'Agnes explains what was slow, what the kernel does, and why the numbers can be trusted.' },
  { id: 'approve', name: 'Approve', icon: 'check', agnes: false, desc: 'You review the diff and sign off. Only verified kernels are exported as modules.' },
];
const EDGES = [
  ['ingest', 'analyze'], ['analyze', 'synthesize'], ['synthesize', 'verify'], ['verify', 'selfcorrect', 'fail', -40],
  ['selfcorrect', 'verify', 'retry', 40], ['verify', 'explain', 'pass'], ['explain', 'approve'],
];
const DEFAULT_POS = { ingest: [16, 168], analyze: [206, 44], synthesize: [396, 168], verify: [592, 44], selfcorrect: [592, 300], explain: [800, 44], approve: [800, 300] };
const DEFAULT_CFG = { focus: 'memory traffic', fastmath: false, atol: 1e-5, repeats: 20, retries: 3, explain: true, autoApprove: false };

const S = {
  view: 'dashboard',
  mode: 'demo',
  status: null,
  cfg: { ...DEFAULT_CFG, ...store.get('cfg', {}) },
  sampleId: store.get('sampleId', 'custom_gelu'),
  backend: store.get('backend', 'numba'),
  code: store.get('code', null),
  run: store.get('lastRun', null),
  history: store.get('history', null),
  pos: { ...DEFAULT_POS, ...store.get('pos3', {}) },
  sel: null,
  outTab: 'kernel',
  chat: store.get('chat', []),
  chatBusy: false,
};
if (S.run && S.run.status === 'running') S.run.status = 'error';
const sampleById = id => SAMPLES.find(s => s.id === id);
if (!S.code) S.code = sampleById(S.sampleId)?.code || SAMPLES[0].code;

function seedHistory() {
  const day = 864e5, now = Date.now();
  const fromSample = (s, daysAgo) => {
    const a = s.attempts[s.attempts.length - 1], r = a.result;
    return { id: uid(), name: s.name, backend: s.backend, status: 'verified', speedup: r.speedup, maxDelta: r.max_delta, attempts: s.attempts.length,
      tokens: s.tokens, at: new Date(now - daysAgo * day).toISOString(), code: s.code, kernel: a.kernel, entry: a.entry,
      baselineMs: r.baseline_ms, kernelMs: r.kernel_ms, mode: 'sample', sample: true };
  };
  const extra = (name, backend, status, speedup, maxDelta, attempts, tokens, daysAgo) =>
    ({ id: uid(), name, backend, status, speedup, maxDelta, attempts, tokens, at: new Date(now - daysAgo * day).toISOString(), code: null, kernel: null, mode: 'sample', sample: true });
  return [
    extra('softmax_rows', 'numba', 'verified', 1.81, 6.0e-8, 1, 2210, 9.2),
    extra('segment_scan', 'numba', 'rejected', null, 3.4e-3, 4, 7020, 8.1),
    extra('silu_mul', 'numba', 'verified', 1.66, 2.4e-7, 1, 1880, 6.6),
    fromSample(sampleById('fused_layernorm'), 5.3),
    extra('rope_rotate', 'triton', 'verified', 2.87, 3.1e-6, 2, 3950, 4.0),
    fromSample(sampleById('rms_norm'), 2.7),
    fromSample(sampleById('pairwise_l2'), 1.4),
    fromSample(sampleById('custom_gelu'), 0.2),
  ];
}
if (!S.history) { S.history = seedHistory(); store.set('history', S.history); }
const save = () => { store.set('cfg', S.cfg); store.set('sampleId', S.sampleId); store.set('backend', S.backend); store.set('code', S.code); store.set('history', S.history); store.set('pos3', S.pos); };

// ---------- backend / Agnes client ----------
async function testKey(k) {
  if (k.length < 8 || /\s/.test(k)) throw new Error('That does not look like an API key.');
  if (!S.status) throw new Error('Testing a key needs the app server. This hosted preview only runs demos.');
  const r = await fetch('/api/agnes', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Agnes-Key': k }, body: JSON.stringify({ ping: true }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(/401|invalid|unauthor|incorrect/i.test(j.error || '') ? 'Agnes did not accept that key. Check you copied all of it.' : (j.error || 'Agnes request failed (' + r.status + ')'));
  store.set('agnesKey', k); store.set('preferDemo', false);
}
const keyHdr = () => { const k = store.get('agnesKey', ''); return k ? { 'X-Agnes-Key': k } : {}; };
async function detect() {
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('/api/status', { signal: ctl.signal, headers: keyHdr() });
    if (!r.ok) throw 0;
    S.status = await r.json();
    S.mode = S.status.agnes && store.get('preferDemo', false) !== true ? 'live' : 'demo';
  } catch { S.status = null; S.mode = 'demo'; }
  renderMode();
}
const dbOn = () => !!S.status?.db?.ok;
let dbWarned = false;
async function api(path, method = 'GET', body) {
  try {
    const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j?.error || r.status);
    return j;
  } catch (e) { if (!dbWarned) { dbWarned = true; toast('Supabase: ' + (e.message || e) + '. Keeping data in this browser.'); } return null; }
}
const SID = store.get('sid', null) || (() => { const s = uid() + uid(); store.set('sid', s); return s; })();
async function loadFromDb() {
  if (!dbOn()) return;
  let rows = await api('/api/kernels');
  if (!rows) return;
  if (!rows.length) rows = (await api('/api/kernels', 'POST', seedHistory())) || [];
  S.history = rows; store.set('history', S.history);
  const chat = await api('/api/chat?session=' + encodeURIComponent(SID));
  if (chat?.length) { S.chat = chat.map(m => ({ role: m.role, content: m.content, model: m.model })); store.set('chat', S.chat); }
  refresh(); if (S.view === 'assistant') renderChat();
}
const dbPush = h => dbOn() && api('/api/kernels', 'POST', h);
function renderMode() {
  const p = $('#modePill'), live = S.mode === 'live';
  p.className = 'pill ' + (live ? 'live' : 'demo');
  p.querySelector('span').textContent = live ? `Live · ${S.status.model}` : 'Demo mode';
  const v = S.status?.verifier;
  $('#sideMode').innerHTML = live
    ? `Agnes connected (${esc(S.status.model)}).<br>Sandbox: ${v?.ok ? 'ready' : 'off'}`
    : S.status?.agnes ? 'Demo mode (Agnes key found; click the pill to go live).'
    : S.status ? 'Demo mode: add your Agnes key in Settings for live runs.' : 'Demo mode: hosted preview with recorded runs.';
  renderDemoBar();
  if (S.status) $('#sideMode').innerHTML += `<br>Data: ${dbOn() ? 'Supabase (' + esc(S.status.db.project) + ')' : 'this browser'}`;
}
$('#modePill').onclick = () => {
  if (!S.status?.agnes) { showOnb(true); return; }
  S.mode = S.mode === 'live' ? 'demo' : 'live'; store.set('preferDemo', S.mode === 'demo'); renderMode();
  toast(S.mode === 'live' ? 'Live: pipeline and assistant call Agnes AI.' : 'Demo mode: recorded runs, no API calls.');
};

async function agnesCall(messages, { json = false, stream = false, onDelta } = {}) {
  const r = await fetch('/api/agnes', { method: 'POST', headers: { 'Content-Type': 'application/json', ...keyHdr() }, body: JSON.stringify({ messages, json, stream, temperature: json ? 0.1 : 0.4 }) });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || `Agnes request failed (${r.status})`); }
  if (!stream) return r.json();
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '', text = '', usage = null;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) {
      const d = l.replace(/^data:\s?/, '').trim();
      if (!d || d === '[DONE]' || !l.startsWith('data:')) continue;
      try { const j = JSON.parse(d); const c = j.choices?.[0]?.delta?.content || ''; if (j.usage) usage = j.usage; if (c) { text += c; onDelta?.(text); } } catch {}
    }
  }
  return { content: text, usage };
}
function parseJSON(t) {
  const s = String(t).replace(/^[\s\S]*?```(?:json)?\s*/, m => m.includes('```') ? '' : m).replace(/```[\s\S]*$/, '');
  try { return JSON.parse(s); } catch {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error('Agnes returned text that is not JSON');
}
const estTokens = s => Math.ceil(String(s).length / 3.6);

const SYS = cfg => `You are Agnes, the kernel engineer inside OptiKernel AI. You turn eager PyTorch or Python ops into fused, numerically identical kernels: Numba for CPU, Triton for GPU. Memory traffic first, then parallelism. Never trade accuracy for speed: outputs must match the reference within atol ${tol(cfg.atol)}.`;
const RULES = (backend, entry, cfg) => backend === 'numba' ? `- The module imports only numpy as np and from numba import njit, prange (plus math if needed). No torch anywhere in the module.
- The wrapper function is named ${entry}_kernel. It takes NumPy arrays in the same order, with the same keyword defaults, as the reference, and returns a NumPy array with the same shape and dtype.
- Put the hot loop in @njit(parallel=True, fastmath=${cfg.fastmath ? 'True' : 'False'}, cache=True) with prange. Accumulate reductions in float64 scalars.
- No full-size temporaries inside the loop. Read inputs once, write the output once.` : `- The module imports torch, triton and triton.language as tl.
- The wrapper function is named ${entry}_kernel. It takes CUDA torch tensors in the same order, with the same keyword defaults, as the reference, and returns a tensor with the same shape and dtype.
- Accumulate in fp32. One program per row or tile. Mask the tails.
- One load from HBM and one store per element.`;

// ---------- pipeline ----------
let running = false;
function newRun(code, backend) {
  const entry = (code.match(/^def\s+([A-Za-z_]\w*)\s*\(/m) || [])[1] || null;
  const sample = SAMPLES.find(s => s.code.trim() === code.trim());
  const stages = {}; STAGES.forEach(s => (stages[s.id] = { status: 'idle', note: '', log: [] }));
  return { id: uid(), name: entry || 'untitled_op', entry, sampleId: sample?.id || null, code, backend, mode: S.mode, cfg: { ...S.cfg },
    started: Date.now(), stages, events: [], edges: [], analysis: null, attempts: [], kernel: null, kentry: null, verify: null, explain: null, tokens: 0, status: 'running' };
}
function ev(run, stage, text, kind = '') { run.events.push({ t: Date.now(), stage, text, kind }); run.stages[stage]?.log.push({ t: Date.now(), text, kind }); }
let lastStage = null;
function enter(run, id, note = '') {
  if (lastStage && lastStage !== id) run.edges.push(`${lastStage}>${id}`);
  lastStage = id; const st = run.stages[id]; st.status = 'active'; st.note = note; st.t0 = Date.now(); refresh();
}
function leave(run, id, status = 'done', note) { const st = run.stages[id]; st.status = status; if (note != null) st.note = note; st.t1 = Date.now(); refresh(); }

async function runPipeline() {
  if (running) return;
  running = true; lastStage = null;
  const run = newRun(S.code, S.backend); S.run = run; S.outTab = 'kernel';
  const live = S.mode === 'live', cfg = run.cfg;
  const sample = run.sampleId ? sampleById(run.sampleId) : null;
  const useRecorded = !live && sample && sample.backend === run.backend;
  const pace = ms => sleep(live ? 0 : ms);
  const sys = { role: 'system', content: SYS(cfg) };
  try {
    // INGEST
    enter(run, 'ingest');
    ev(run, 'ingest', `Read ${run.code.split('\n').length} lines from the Workbench`);
    await pace(450);
    if (!run.entry) throw Object.assign(new Error('No top-level "def" found. Paste a Python function.'), { stage: 'ingest' });
    const args = (run.code.match(new RegExp(`def\\s+${run.entry}\\s*\\(([^)]*)\\)`)) || [])[1] || '';
    ev(run, 'ingest', `Entry point ${run.entry}(${args.replace(/\s+/g, ' ').trim()})`, 'o');
    leave(run, 'ingest', 'done', run.entry);

    // ANALYZE
    enter(run, 'analyze', live ? 'asking Agnes…' : 'reading memory…');
    ev(run, 'analyze', live ? `Agnes ${S.status.model}: analyze, focus on ${cfg.focus}` : 'Agnes analysis (recorded)', 'm');
    if (live) {
      const r = await agnesCall([sys, { role: 'user', content: `Analyze this op for kernel synthesis. Target backend: ${run.backend}. Focus: ${cfg.focus}.\n\n\`\`\`python\n${run.code}\n\`\`\`\n\nReturn JSON only: {"op_name": str, "summary": str (2 sentences, mention shapes and memory traffic), "bottlenecks": [3 short strings], "strategy": str (1-2 sentences), "inputs": [{"shape": [ints], "dtype": "float32"}] with one entry per tensor argument of ${run.entry} in order, realistic benchmark sizes under 64 MB each, "est_speedup": number}` }], { json: true });
      run.tokens += r.usage?.total_tokens || estTokens(r.content) + 400;
      run.analysis = parseJSON(r.content);
    } else {
      await pace(1100);
      run.analysis = useRecorded || sample ? sample.analysis : genericAnalysis(run);
      run.tokens += useRecorded ? Math.round(sample.tokens * 0.25) : 620;
    }
    (run.analysis.bottlenecks || []).forEach(b => ev(run, 'analyze', '• ' + b));
    leave(run, 'analyze', 'done', `${(run.analysis.bottlenecks || []).length} bottlenecks · est ${run.analysis.est_speedup || '?'}×`);

    // SYNTHESIZE → VERIFY → SELF-CORRECT loop
    let attemptNo = 0, verified = false, lastErr = null;
    while (attemptNo <= cfg.retries) {
      attemptNo++;
      const synthId = attemptNo === 1 ? 'synthesize' : 'selfcorrect';
      if (attemptNo > 1) {
        enter(run, 'selfcorrect', `retry ${attemptNo - 1}/${cfg.retries}`);
        ev(run, 'selfcorrect', `Sending ${lastErr.stage} error back to Agnes`, 'm');
      } else {
        enter(run, 'synthesize', live ? 'Agnes is writing…' : 'writing kernel…');
        ev(run, 'synthesize', `Target: ${run.backend === 'numba' ? 'Numba CPU (prange)' : 'Triton GPU'}`, 'm');
      }
      let att;
      if (live) {
        const kEntry = run.entry + '_kernel';
        const msg = attemptNo === 1
          ? `Write the kernel.\nReference (entry function \`${run.entry}\`):\n\`\`\`python\n${run.code}\n\`\`\`\nAnalysis: ${JSON.stringify(run.analysis)}\nRules:\n${RULES(run.backend, run.entry, cfg)}\nReturn JSON only: {"kernel_code": str (complete Python module), "entry": "${kEntry}", "notes": [3 short strings on what you changed]}`
          : `The kernel failed verification at stage "${lastErr.stage}".\nError:\n\`\`\`\n${String(lastErr.error).slice(-1800)}\n\`\`\`\nReference:\n\`\`\`python\n${run.code}\n\`\`\`\nPrevious kernel:\n\`\`\`python\n${run.kernel}\n\`\`\`\nFix it. Same rules:\n${RULES(run.backend, run.entry, cfg)}\nReturn JSON only with keys kernel_code, entry, notes.`;
        const r = await agnesCall([sys, { role: 'user', content: msg }], { json: true });
        run.tokens += r.usage?.total_tokens || estTokens(msg + r.content);
        const j = parseJSON(r.content);
        att = { kernel: j.kernel_code, entry: j.entry || kEntry, notes: j.notes || [] };
      } else {
        await pace(attemptNo === 1 ? 1500 : 1300);
        const rec = useRecorded ? sample.attempts[Math.min(attemptNo, sample.attempts.length) - 1] : null;
        att = rec ? { kernel: rec.kernel, entry: rec.entry, notes: rec.notes, recorded: rec.result } : genericKernel(run);
        run.tokens += useRecorded ? Math.round(sample.tokens * 0.6 / sample.attempts.length) : 900;
      }
      run.kernel = att.kernel; run.kentry = att.entry; run.attempts.push(att);
      att.notes.forEach(n => ev(run, synthId, '• ' + n));
      leave(run, synthId, 'done', attemptNo === 1 ? `attempt 1 · ${att.kernel.split('\n').length} lines` : `attempt ${attemptNo} written`);

      // VERIFY
      enter(run, 'verify', 'running sandbox…');
      ev(run, 'verify', `Parity on stress inputs (atol ${tol(cfg.atol)}), then profile best of ${cfg.repeats}`, 'm');
      let res;
      if (att.recorded) { await pace(1300); res = att.recorded; }
      else if (!live) { await pace(900); res = { ok: false, unavailable: true, reason: 'Demo mode only replays recorded runs. Run the local server with an Agnes key to verify your own code.' }; }
      else if (run.backend === 'triton' && !S.status?.verifier?.cuda) res = { ok: false, unavailable: true, reason: 'Triton kernels need a CUDA GPU in the sandbox. Not available on this machine.' };
      else if (!S.status?.verifier?.ok) res = { ok: false, unavailable: true, reason: 'Sandbox off: install numpy and numba for the server\'s Python.' };
      else {
        const r = await fetch('/api/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference: run.code, ref_entry: run.entry, kernel: att.kernel, entry: att.entry, inputs: run.analysis.inputs, atol: cfg.atol, rtol: cfg.atol, repeats: cfg.repeats }) });
        res = await r.json();
      }
      att.result = res; run.verify = res;
      if (res.unavailable) {
        ev(run, 'verify', res.reason, 'e');
        leave(run, 'verify', 'skip', 'not run');
        break;
      }
      if (res.ok) {
        (res.cases || []).forEach(c => ev(run, 'verify', `shape ${JSON.stringify(c.shape)}: max |Δ| ${fmtD(c.max_delta)} ${c.pass ? 'pass' : 'FAIL'}`, c.pass ? 'o' : 'e'));
        ev(run, 'verify', `baseline ${fmtMs(res.baseline_ms)} → kernel ${fmtMs(res.kernel_ms)} = ${fmtX(res.speedup)}`, 'o');
        if (res.sample) ev(run, 'verify', 'Sample figures: Triton needs a CUDA GPU to measure.', 'm');
        else if (res.reference_runtime === 'numpy-shim') ev(run, 'verify', 'Reference ran on NumPy (torch not installed in sandbox).', 'm');
        leave(run, 'verify', 'done', `Δ ${fmtD(res.max_delta)} · ${fmtX(res.speedup)}`);
        verified = true; break;
      }
      lastErr = res;
      ev(run, 'verify', `${res.stage} failed`, 'e');
      ev(run, 'verify', errSummary(res.error), 'e');
      leave(run, 'verify', 'fail', `${res.stage} failed`);
      if (attemptNo > cfg.retries) break;
    }

    if (run.verify?.unavailable) run.status = 'unverified';
    else if (!verified) {
      run.status = 'rejected';
      run.stages.selfcorrect.status = 'fail'; run.stages.selfcorrect.note = 'out of retries';
      ev(run, 'selfcorrect', `Rejected after ${run.attempts.length} attempts. Nothing unverified is exported.`, 'e');
    }

    // EXPLAIN
    if (cfg.explain && run.status !== 'rejected') {
      enter(run, 'explain', 'writing…');
      if (live) {
        const r = await agnesCall([sys, { role: 'user', content: `Explain this optimization to a developer in under 170 words of Markdown with three sections: "### What was slow", "### What the kernel does", "### Why you can trust it" (quote the verification numbers exactly; if verification did not run, say so plainly).\nReference:\n\`\`\`python\n${run.code}\n\`\`\`\nKernel:\n\`\`\`python\n${run.kernel}\n\`\`\`\nVerification: ${JSON.stringify(run.verify)}` }]);
        run.tokens += r.usage?.total_tokens || estTokens(r.content) + 800;
        run.explain = r.content;
      } else { await pace(900); run.explain = demoExplain(run, sample); run.tokens += useRecorded ? Math.round(sample.tokens * 0.15) : 300; }
      ev(run, 'explain', 'Explanation ready', 'o');
      leave(run, 'explain', 'done', 'ready');
    } else leave(run, 'explain', 'skip', run.status === 'rejected' ? 'skipped' : 'off');

    // APPROVE
    if (run.status === 'rejected') { leave(run, 'approve', 'skip', 'blocked'); }
    else {
      enter(run, 'approve', 'awaiting sign-off');
      run.stages.approve.status = 'wait';
      if (run.status !== 'unverified') run.status = 'awaiting';
      ev(run, 'approve', run.status === 'unverified' ? 'Not verified: can be saved only as a draft' : 'Waiting for your review and sign-off', 'm');
      if (cfg.autoApprove && run.status === 'awaiting') approve();
    }
  } catch (e) {
    const st = STAGES.find(s => run.stages[s.id].status === 'active')?.id || e.stage || 'ingest';
    run.stages[st].status = 'fail'; run.stages[st].note = 'error';
    ev(run, st, String(e.message || e), 'e');
    run.status = 'error';
    toast(live ? `Agnes call failed: ${e.message}. Switch to demo mode from the top bar if the API is down.` : String(e.message || e));
  } finally {
    running = false; run.ended = Date.now(); store.set('lastRun', run); refresh();
    if (dbOn()) api('/api/runs', 'POST', run);
  }
}

function errSummary(e) {
  const L = String(e || '').trim().split('\n').map(s => s.trim()).filter(Boolean);
  let i = -1; L.forEach((l, k) => { if (/^[\w.]*(Error|Exception)\b|^Parity failed/.test(l)) i = k; });
  return i < 0 ? L.slice(-2).join('\n') : L.slice(i, i + 2).join('\n');
}
function genericAnalysis(run) {
  const lines = run.code.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
  const ops = (run.code.match(/torch\.\w+|[+\-*/]{1,2}/g) || []).length;
  return { op_name: run.entry, summary: `${run.entry} has about ${ops} tensor operations over ${lines.length} lines. In eager mode each one is a separate pass over memory with its own temporary.`,
    bottlenecks: ['each eager op allocates a full-size temporary', 'memory-bound passes are not fused', 'single-threaded Python dispatch between ops'],
    strategy: 'Fuse the ops into one parallel loop that keeps intermediates in registers.', est_speedup: 2, inputs: [] };
}
function genericKernel(run) {
  const m = run.code.match(new RegExp(`def\\s+${run.entry}\\s*\\(([^)]*)\\)[^:]*:\\n([\\s\\S]*)`));
  const args = (m?.[1] || 'x').replace(/:\s*[\w.\[\], ]+?(?=\s*(=|,|$))/g, '');
  const body = (m?.[2] || '    return x\n').replace(/torch\./g, 'np.').replace(/dim=/g, 'axis=').replace(/keepdim=/g, 'keepdims=');
  const k = `import numpy as np\nfrom numba import njit\n\n# Demo mode: a mechanical NumPy translation of your function so you can\n# see the flow. Connect Agnes (live mode) for a real fused kernel.\n@njit(cache=True)\ndef ${run.entry}_kernel(${args}):\n${body.replace(/\s+$/, '')}\n`;
  return { kernel: k, entry: run.entry + '_kernel', notes: ['Demo translation: torch.* mapped to np.*', 'Live mode asks Agnes for a fused prange kernel', 'Verification needs the local server'] };
}
function demoExplain(run, sample) {
  const r = run.verify || {};
  if (!sample || r.unavailable) return `### Demo mode\nThis preview replays recorded Agnes runs for the four sample ops. For your own function it shows a mechanical NumPy translation, which has **not** been verified.\n\n### To get a real kernel\n- Run the local server with \`AGNES_API_KEY\` set\n- Switch the top-bar pill to **Live**\n- Press Optimize again: Agnes writes the kernel and the sandbox checks parity to ${tol(run.cfg.atol)}`;
  const a = sample.analysis;
  return `### What was slow\n${a.summary}\n${a.bottlenecks.map(b => '- ' + b).join('\n')}\n\n### What the kernel does\n${a.strategy}\n${run.attempts.length > 1 ? `\nThe first attempt failed in the sandbox (${run.attempts[0].result.stage} error), so the traceback went back to Agnes and attempt ${run.attempts.length} fixed it.\n` : ''}\n### Why you can trust it\n- Max |Δ| vs reference: **${fmtD(r.max_delta)}** (gate ${tol(run.cfg.atol)})\n- ${r.sample ? 'Sample timing' : 'Measured'}: ${fmtMs(r.baseline_ms)} → ${fmtMs(r.kernel_ms)}, **${fmtX(r.speedup)}**\n- Checked on ${r.cases?.length || 2} input shapes, including an odd small one that catches indexing bugs`;
}

function approve(asDraft = false) {
  const run = S.run; if (!run) return;
  if (run.status !== 'awaiting' && !(asDraft && run.status === 'unverified')) return;
  const r = run.verify || {};
  run.status = asDraft ? 'unverified' : 'verified';
  run.stages.approve.status = 'done'; run.stages.approve.note = asDraft ? 'saved as draft' : 'approved';
  ev(run, 'approve', asDraft ? 'Saved as unverified draft' : 'Approved and added to the kernel registry', 'o');
  S.history.push({ id: run.id, name: run.name, backend: run.backend, status: run.status, speedup: r.speedup ?? null, maxDelta: r.max_delta ?? null,
    attempts: run.attempts.length, tokens: run.tokens, at: new Date().toISOString(), code: run.code, kernel: run.kernel, entry: run.kentry,
    baselineMs: r.baseline_ms ?? null, kernelMs: r.kernel_ms ?? null, mode: run.mode, explain: run.explain });
  run.approved = true; save(); store.set('lastRun', run); refresh();
  dbPush(S.history[S.history.length - 1]); if (dbOn()) api('/api/runs', 'POST', run);
  toast(asDraft ? 'Saved as a draft. It is marked unverified.' : `${run.name} approved. Export it from here or from Analytics.`);
}
function moduleText(h) {
  const stamp = h.status === 'verified'
    ? `# Verified by OptiKernel AI: max |delta| ${fmtD(h.maxDelta)}, speedup ${fmtX(h.speedup)}, ${h.attempts} attempt(s)`
    : '# UNVERIFIED DRAFT: this kernel did not pass the OptiKernel sandbox. Do not ship.';
  return `# ${h.name} (${h.backend === 'numba' ? 'Numba CPU' : 'Triton GPU'} kernel)\n${stamp}\n# Generated with Agnes AI on ${new Date(h.at || Date.now()).toLocaleString()}\n# Drop-in replacement: call ${h.entry || h.name + '_kernel'}(...) with the same arguments as ${h.name}.\n\n${h.kernel || ''}`;
}

// ---------- router ----------
const TITLES = { dashboard: 'Dashboard', workbench: 'Code Workbench', assistant: 'AI Assistant', workflow: 'Workflow Builder', analytics: 'Analytics', history: 'History', settings: 'Settings' };
const VIEW_OF = { history: 'analytics' };
function go(v) { if (location.hash !== '#' + v) location.hash = v; else route(); }
function route() {
  const v = (location.hash || '#dashboard').slice(1);
  const nav = TITLES[v] ? v : 'dashboard';
  S.view = VIEW_OF[nav] || nav;
  $$('.view').forEach(e => e.classList.toggle('on', e.id === 'v-' + S.view));
  $$('.nav').forEach(e => e.classList.toggle('on', e.dataset.v === nav));
  document.title = TITLES[nav] + ' · OptiKernel AI';
  refresh();
  if (nav === 'history') requestAnimationFrame(() => $('#histCard').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  else scrollTo(0, 0);
  if (S.view === 'workflow') requestAnimationFrame(drawEdges);
  if (S.view === 'assistant') $('#msgs').scrollTop = 1e9;
}
addEventListener('hashchange', route);
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); }
  const s = e.target.closest('[data-sample]'); if (s) { loadSample(s.dataset.sample); go('workbench'); }
});
addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && S.view === 'workbench') { e.preventDefault(); runPipeline(); }
  if (e.altKey && /^[1-7]$/.test(e.key)) go(Object.keys(TITLES)[+e.key - 1]);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#q').focus(); }
});
$('#mClose').onclick = closeModal;
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };

function refresh() {
  renderPill();
  if (S.view === 'dashboard') renderDashboard();
  if (S.view === 'workbench') renderWorkbench();
  if (S.view === 'workflow') renderWorkflow();
  if (S.view === 'assistant') renderCtx();
  if (S.view === 'analytics') renderAnalytics();
  if (S.view === 'settings') renderSettings();
  renderBell();
}
function renderPill() {
  const p = $('#runPill'), r = S.run;
  if (!r) { p.hidden = true; return; }
  p.hidden = false;
  const map = { running: ['red', 'Optimizing ' + r.name + '…'], awaiting: ['warn', r.name + ': awaiting approval'], verified: ['ok', r.name + ': verified'], rejected: ['bad', r.name + ': rejected'], unverified: ['warn', r.name + ': not verified'], error: ['bad', r.name + ': error'] };
  const [cls, txt] = map[r.status] || ['', r.name];
  p.className = 'pill ' + cls; p.innerHTML = `<i></i>${esc(txt)}`;
}

// ---------- dashboard ----------
function stats(list) {
  const ok = list.filter(h => h.status === 'verified');
  const sp = ok.map(h => h.speedup).filter(v => v != null).sort((a, b) => a - b);
  const med = sp.length ? sp[Math.floor((sp.length - 1) / 2)] : null;
  const worst = ok.reduce((m, h) => Math.max(m, h.maxDelta ?? 0), 0);
  const tokens = list.reduce((a, h) => a + (h.tokens || 0), 0);
  return { ok, med, worst, tokens, best: sp.length ? sp[sp.length - 1] : null, rejected: list.filter(h => h.status === 'rejected').length };
}
function kpiHTML(st, list) {
  return [
    ['Kernels verified', st.ok.length, `${st.rejected} rejected by the gate`],
    ['Median speedup', fmtX(st.med), `best ${fmtX(st.best)}`, 'red'],
    ['Worst max |Δ|', fmtD(st.worst || null), `gate is ${tol(S.cfg.atol)}; all verified pass`],
    ['Agnes tokens', fmtN(st.tokens), `${list.length} runs`],
  ].map(([l, v, s, c]) => `<div class="strip"><span class="lab">${l}</span><span class="val ${c || ''}">${esc(v)}</span><span class="sub">${esc(s)}</span></div>`).join('');
}
function badge(s) { return { verified: '<span class="badge ok">Verified</span>', rejected: '<span class="badge bad">Rejected</span>', unverified: '<span class="badge warn">Unverified</span>' }[s] || `<span class="badge n">${esc(s)}</span>`; }
function drawTrend() {
  const svg = $('#trendChart'); if (!svg) return; const W = svg.clientWidth || 500, Hh = 220, pad = { l: 34, r: 8, t: 12, b: 40 };
  const pts = S.history.filter(h => h.speedup != null).slice(-12);
  if (!pts.length) { svg.innerHTML = ''; return; }
  const max = Math.max(2, ...pts.map(p => p.speedup)) * 1.1;
  const y = v => pad.t + (Hh - pad.t - pad.b) * (1 - v / max);
  const bw = (W - pad.l - pad.r) / pts.length;
  let g = '';
  [0, Math.round(max / 2), Math.floor(max)].forEach(v => { g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}×</text>`; });
  pts.forEach((p, i) => {
    const x = pad.l + i * bw + bw * 0.18, w = bw * 0.64;
    g += `<rect x="${x}" y="${y(p.speedup)}" width="${w}" height="${y(0) - y(p.speedup)}" rx="3" fill="${i === pts.length - 1 ? 'var(--acc)' : 'var(--blue)'}" opacity="${i === pts.length - 1 ? 1 : .78}"><title>${esc(p.name)}: ${fmtX(p.speedup)}</title></rect>`;
    if (bw > 38) g += `<text x="${x + w / 2}" y="${y(p.speedup) - 5}" text-anchor="middle" style="fill:var(--ink);font-weight:600">${fmtX(p.speedup)}</text>`;
    if (bw > 46) g += `<text x="${x + w / 2}" y="${Hh - pad.b + 16}" text-anchor="middle">${esc(p.name.length > 9 ? p.name.slice(0, 8) + '…' : p.name)}</text>`;
  });
  g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(1)}" y2="${y(1)}" stroke="var(--acc)" stroke-dasharray="4 4"/><text x="${pad.l + 4}" y="${y(1) + 14}" style="fill:var(--acc2)">1× = eager speed</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`); svg.innerHTML = g;
}
document.addEventListener('click', e => { const tr = e.target.closest('tr[data-h]'); if (tr) showHistory(tr.dataset.h); });
function showHistory(id) {
  const h = S.history.find(x => x.id === id); if (!h) return;
  modal(h.name, `<div style="display:flex;gap:8px;flex-wrap:wrap">${badge(h.status)}<span class="badge n">${h.backend === 'numba' ? 'Numba CPU' : 'Triton GPU'}</span><span class="badge n">${fmtX(h.speedup)}</span><span class="badge n">max |Δ| ${fmtD(h.maxDelta)}</span><span class="badge n">${h.attempts} attempts</span><span class="badge n">${fmtN(h.tokens)} tokens</span>${h.sample ? '<span class="badge n">sample history</span>' : ''}</div>
    ${h.kernel ? `<pre>${hl(h.kernel)}</pre>` : '<p class="note">This sample record has summary figures only, no code.</p>'}
    <div style="display:flex;gap:8px;flex-wrap:wrap">${h.code ? '<button class="btn" id="hOpen">Open in Workbench</button>' : ''}${h.kernel && h.status === 'verified' ? '<button class="btn pri" id="hExp">Export module</button>' : ''}${h.kernel ? '<button class="btn" id="hAsk">Ask Agnes about it</button>' : ''}</div>`);
  $('#hOpen') && ($('#hOpen').onclick = () => { S.code = h.code; S.backend = h.backend; S.sampleId = SAMPLES.find(s => s.code === h.code)?.id || ''; save(); closeModal(); go('workbench'); });
  $('#hExp') && ($('#hExp').onclick = () => exportFile(`${h.name}_kernel.py`, moduleText(h), 'text/x-python'));
  $('#hAsk') && ($('#hAsk').onclick = () => { closeModal(); askAbout(`Explain the ${h.name} kernel: why is it faster than the eager op?`, h); });
}

// ---------- workbench ----------
const EDS = [];
function attachEditor(root) {
  const E = { ta: root.querySelector('textarea'), pre: root.querySelector('pre'), gut: root.querySelector('.gutter'), root };
  E.sync = () => {
    E.pre.innerHTML = hl(E.ta.value) + '\n';
    E.gut.textContent = Array.from({ length: E.ta.value.split('\n').length }, (_, i) => i + 1).join('\n');
    E.ta.style.height = 'auto'; E.ta.style.height = E.pre.scrollHeight + 'px';
    E.ta.style.width = 'auto'; E.ta.style.width = Math.max(E.pre.scrollWidth, E.ta.parentElement.clientWidth) + 'px';
  };
  E.set = v => { if (E.ta.value !== v) E.ta.value = v; E.sync(); };
  E.ta.addEventListener('input', () => {
    S.code = E.ta.value; S.sampleId = SAMPLES.find(s => s.code === E.ta.value)?.id || ''; $('#sampleSel').value = S.sampleId;
    E.sync(); EDS.forEach(o => o !== E && o.set(S.code)); save();
  });
  E.ta.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const s = E.ta.selectionStart; E.ta.setRangeText('    ', s, E.ta.selectionEnd, 'end'); E.ta.dispatchEvent(new Event('input')); }
  });
  EDS.push(E); return E;
}
const wbEd = attachEditor($('#editor')), dEd = attachEditor($('#dEditor'));
const ed = wbEd.ta;
function syncEditor() { EDS.forEach(E => E.set(S.code)); }
function loadSample(id) {
  const s = sampleById(id); if (!s) return;
  S.sampleId = id; S.code = s.code; S.backend = s.backend; save();
  syncEditor(); refresh();
}
$('#sampleSel').innerHTML = SAMPLES.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('') + '<option value="">Your own code</option>';
$('#sampleSel').onchange = e => { if (e.target.value) loadSample(e.target.value); };
$$('#backendSeg button').forEach(b => (b.onclick = () => { S.backend = b.dataset.b; save(); renderWorkbench(); }));
$('#wbRun').onclick = () => runPipeline();
$('#wbWatch').onclick = () => { go('workflow'); if (!running && (!S.run || S.run.code !== S.code)) runPipeline(); };
$('#edReset').onclick = () => { const s = sampleById(S.sampleId) || SAMPLES[0]; loadSample(s.id); };
$$('#outTabs button').forEach(b => (b.onclick = () => { S.outTab = b.dataset.t; renderOut(); }));
$('#outCopy').onclick = () => { const r = S.run; if (!r) return; copy(S.outTab === 'explain' ? r.explain || '' : S.outTab === 'report' ? JSON.stringify(r.verify, null, 2) : r.kernel || ''); };

function trackHTML(run) {
  return STAGES.map(s => {
    const st = run?.stages[s.id] || { status: 'idle', note: '' };
    return `<button class="st ${s.agnes ? 'agnes' : ''} ${st.status}" data-node="${s.id}"><span class="n"><span class="dot"></span>${s.name}</span><span class="s">${esc(st.note || (st.status === 'idle' ? 'waiting' : ''))}</span></button>`;
  }).join('');
}
document.addEventListener('click', e => { const n = e.target.closest('.st[data-node]'); if (n) { S.sel = n.dataset.node; go('workflow'); } });
let edInit = false;
function renderWorkbench() {
  if (!edInit || ed.value !== S.code) { edInit = true; requestAnimationFrame(() => wbEd.set(S.code)); }
  $('#sampleSel').value = S.sampleId || '';
  $$('#backendSeg button').forEach(b => b.classList.toggle('on', b.dataset.b === S.backend));
  const run = S.run;
  $('#wbRun').disabled = running; $('#wbRun').innerHTML = running ? '<svg><use href="#i-bolt"/></svg>Optimizing…' : '<svg><use href="#i-bolt"/></svg>Optimize';
  $('#wbTrack').innerHTML = trackHTML(run);
  $('#edMeta').textContent = `${S.code.split('\n').length} lines · ${S.backend === 'numba' ? 'to Numba' : 'to Triton'}`;
  renderOut(); renderResults();
}
function renderOut() {
  $$('#outTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === S.outTab));
  const run = S.run, box = $('#outBody');
  if (!run || (!run.kernel && run.status !== 'running' && run.status !== 'error')) {
    box.innerHTML = `<div class="empty"><div style="display:grid;gap:10px;justify-items:center"><svg width="44" height="44" style="color:var(--acc)"><use href="#i-bolt"/></svg><b>Press Optimize to synthesize a kernel</b><p>Agnes analyzes the op, writes a fused kernel and the sandbox verifies it.<br>Shortcut: Ctrl or Cmd + Enter.</p></div></div>`; return;
  }
  if (!run.kernel) {
    box.innerHTML = `<div class="empty"><div style="display:grid;gap:10px;justify-items:center"><b>${run.status === 'error' ? 'The run stopped with an error' : 'Agnes is working…'}</b><div class="log" style="text-align:left;width:min(520px,100%)">${run.events.slice(-6).map(e => `<div class="${e.kind}">${esc(e.text)}</div>`).join('')}</div></div></div>`; return;
  }
  if (S.outTab === 'kernel') box.innerHTML = `<div class="codeview"><pre>${hl(run.kernel)}</pre></div>`;
  else if (S.outTab === 'diff') box.innerHTML = `<div class="codeview diff"><pre>${diff(run.code, run.kernel).map(([m, l]) => `<span class="ln ${m === '+' ? 'add' : m === '-' ? 'del' : ''}" data-m="${m === ' ' ? '' : m}">${hl(l) || ' '}</span>`).join('')}</pre></div>`;
  else if (S.outTab === 'explain') box.innerHTML = run.explain ? `<div class="prose">${md(run.explain).html}</div>` : `<div class="empty"><b>${run.status === 'running' ? 'Explanation comes after verification' : 'No explanation for this run'}</b></div>`;
  else {
    const r = run.verify;
    box.innerHTML = !r ? `<div class="empty"><b>Verification has not run yet</b></div>` : `<div class="prose">
      <h3>${r.ok ? 'Passed the parity gate' : r.unavailable ? 'Verification did not run' : 'Failed verification'}</h3>
      ${r.unavailable ? `<p>${esc(r.reason)}</p>` : ''}
      ${r.cases?.length ? `<table><thead><tr><th>Input shape</th><th class="num">max |Δ|</th><th>Result</th></tr></thead><tbody>${r.cases.map(c => `<tr><td><code>${esc(JSON.stringify(c.shape))}</code></td><td class="num">${fmtD(c.max_delta)}</td><td>${c.pass ? '<span class="badge ok">pass</span>' : '<span class="badge bad">fail</span>'}</td></tr>`).join('')}</tbody></table>` : ''}
      ${r.ok ? `<p style="margin-top:12px">Baseline <b>${fmtMs(r.baseline_ms)}</b>, kernel <b>${fmtMs(r.kernel_ms)}</b>, best of ${run.cfg.repeats}. ${r.compile_ms ? `JIT compile ${fmtMs(r.compile_ms)} (once).` : ''}</p>
        <p class="note">${r.sample ? 'Sample figures: Triton kernels need a CUDA GPU to measure.' : r.reference_runtime === 'numpy-shim' ? 'Reference ran on NumPy in the sandbox (torch not installed), 4-core CPU.' : 'Reference ran on PyTorch eager.'}</p>` : ''}
      ${!r.ok && r.error ? `<pre>${esc(String(r.error).slice(-1500))}</pre>` : ''}
      <h3>Attempts</h3><ul>${run.attempts.map((a, i) => `<li>Attempt ${i + 1}: ${a.result ? (a.result.ok ? 'verified' : a.result.unavailable ? 'not verified' : esc(a.result.stage) + ' failed') : 'pending'}</li>`).join('')}</ul></div>`;
  }
}
function renderResults() {
  const run = S.run, r = run?.verify || {};
  const cell = (l, v, sub = '') => `<div><span class="note">${l}</span><div style="font:600 22px var(--head)">${v}</div>${sub ? `<span class="note">${sub}</span>` : ''}</div>`;
  let acts = '';
  if (run?.status === 'awaiting') acts = `<button class="btn pri" id="apBtn"><svg><use href="#i-check"/></svg>Approve and export</button>`;
  else if (run?.status === 'verified') acts = `<button class="btn pri" id="exBtn"><svg><use href="#i-down"/></svg>Export module</button>`;
  else if (run?.status === 'unverified' && !run.approved) acts = `<button class="btn" id="draftBtn">Save as unverified draft</button>`;
  if (run?.kernel) acts += `<button class="btn" id="askBtn"><svg><use href="#i-chat"/></svg>Ask Agnes</button>`;
  $('#wbResults').innerHTML = cell('Speedup', run?.verify?.ok ? fmtX(r.speedup) : '—', r.ok ? `${fmtMs(r.baseline_ms)} → ${fmtMs(r.kernel_ms)}` : '')
    + cell('Max |Δ|', r.ok || r.max_delta ? fmtD(r.max_delta) : '—', `gate ${tol(run?.cfg.atol ?? S.cfg.atol)}`)
    + cell('Attempts', run ? run.attempts.length || '—' : '—', `max ${1 + (run?.cfg.retries ?? S.cfg.retries)}`)
    + cell('Agnes tokens', run ? fmtN(run.tokens) : '—', run ? (run.mode === 'live' ? 'live' : 'demo, estimated') : '')
    + `<div class="acts">${acts || '<span class="note">Results appear here</span>'}</div>`;
  $('#apBtn') && ($('#apBtn').onclick = () => { approve(); const h = S.history.find(x => x.id === S.run.id); if (h) exportFile(`${h.name}_kernel.py`, moduleText(h), 'text/x-python'); });
  $('#exBtn') && ($('#exBtn').onclick = () => { const h = S.history.find(x => x.id === S.run.id); if (h) exportFile(`${h.name}_kernel.py`, moduleText(h), 'text/x-python'); });
  $('#draftBtn') && ($('#draftBtn').onclick = () => approve(true));
  $('#askBtn') && ($('#askBtn').onclick = () => askAbout('Why is this kernel faster than my eager op, and is it safe to ship?'));
}

// ---------- workflow builder ----------
const canvas = $('#canvas');
function buildNodes() {
  canvas.querySelectorAll('.node').forEach(n => n.remove());
  STAGES.forEach(s => {
    const n = document.createElement('div');
    n.className = 'node' + (s.agnes ? ' agnes' : ''); n.dataset.id = s.id; n.tabIndex = 0;
    n.setAttribute('role', 'button'); n.setAttribute('aria-label', s.name);
    canvas.append(n);
    let start = null;
    n.addEventListener('pointerdown', e => { start = { x: e.clientX, y: e.clientY, px: S.pos[s.id][0], py: S.pos[s.id][1], moved: false }; n.setPointerCapture(e.pointerId); });
    n.addEventListener('pointermove', e => {
      if (!start) return;
      const dx = (e.clientX - start.x) / scale, dy = (e.clientY - start.y) / scale;
      if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true;
      if (!start.moved) return;
      S.pos[s.id] = [Math.max(0, Math.min(980 - 176, start.px + dx)), Math.max(0, Math.min(440 - 110, start.py + dy))];
      n.style.left = S.pos[s.id][0] + 'px'; n.style.top = S.pos[s.id][1] + 'px'; drawEdges();
    });
    n.addEventListener('pointerup', () => { if (start && !start.moved) { S.sel = s.id; renderWorkflow(); } else save(); start = null; });
    n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.sel = s.id; renderWorkflow(); } });
  });
}
buildNodes();
let scale = 1;
function fitCanvas() {
  const w = $('.canvas-wrap').clientWidth; if (!w) return;
  scale = Math.min(1, w / 980); canvas.style.transform = `scale(${scale})`; $('.canvas-wrap').style.height = 440 * scale + 'px';
}
function renderNodes() {
  fitCanvas();
  const run = S.run;
  STAGES.forEach(s => {
    const n = canvas.querySelector(`.node[data-id="${s.id}"]`), st = run?.stages[s.id] || { status: 'idle', note: '' };
    n.className = `node ${s.agnes ? 'agnes' : ''} ${st.status} ${S.sel === s.id ? 'sel' : ''}`;
    n.style.left = S.pos[s.id][0] + 'px'; n.style.top = S.pos[s.id][1] + 'px';
    const dur = st.t1 && st.t0 ? ((st.t1 - st.t0) / 1000).toFixed(1) + 's' : st.status === 'active' ? '…' : '';
    n.innerHTML = `<div class="nt"><span class="ic"><svg><use href="#i-${s.icon}"/></svg></span>${s.name}<span class="dot" style="margin-left:auto"></span></div>
      <div class="ns">${esc(st.note || (s.agnes ? 'Agnes AI call' : s.id === 'verify' ? 'sandbox, no network' : s.id === 'approve' ? 'human sign-off' : 'local'))}</div>
      <div class="nm"><span>${s.agnes ? 'agnes-2.5-flash' : s.id === 'verify' ? `atol ${tol(S.cfg.atol)}` : s.id === 'ingest' ? 'workbench' : 'you'}</span><span>${dur}</span></div>`;
  });
}
function anchor(id, side, o = 0) {
  const [x, y] = S.pos[id], n = canvas.querySelector(`.node[data-id="${id}"]`), w = n?.offsetWidth || 176, h = n?.offsetHeight || 96;
  return { r: [x + w, y + h / 2 + o], l: [x, y + h / 2 + o], t: [x + w / 2 + o, y], b: [x + w / 2 + o, y + h] }[side];
}
function drawEdges() {
  const run = S.run, svg = $('#edges');
  let g = `<defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--mute)"/></marker><marker id="ahr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--acc)"/></marker><marker id="ahg" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--blue)"/></marker></defs>`;
  EDGES.forEach(([a, b, label, off = 0]) => {
    const [ax, ay] = S.pos[a], [bx, by] = S.pos[b];
    const horiz = Math.abs(bx - ax) > Math.abs(by - ay) * 0.9;
    let p1, p2, d;
    if (horiz) { const fwd = bx > ax; p1 = anchor(a, fwd ? 'r' : 'l', off); p2 = anchor(b, fwd ? 'l' : 'r', off); const c = Math.max(40, Math.abs(p2[0] - p1[0]) / 2) * (fwd ? 1 : -1); d = `M${p1} C${p1[0] + c},${p1[1]} ${p2[0] - c},${p2[1]} ${p2}`; }
    else { const down = by > ay; p1 = anchor(a, down ? 'b' : 't', off); p2 = anchor(b, down ? 't' : 'b', off); const c = Math.max(30, Math.abs(p2[1] - p1[1]) / 2) * (down ? 1 : -1); d = `M${p1} C${p1[0]},${p1[1] + c} ${p2[0]},${p2[1] - c} ${p2}`; }
    const key = `${a}>${b}`, used = run?.edges.includes(key);
    const hot = used && run.stages[b].status === 'active';
    const cls = `edge ${hot ? 'hot' : used ? 'done' : ''} ${label === 'retry' ? 'loop' : ''}`;
    g += `<path class="${cls}" d="${d}" marker-end="url(#${hot ? 'ahr' : used ? 'ahg' : 'ah'})"/>`;
    if (label) { const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2; g += `<text class="edge-lab" x="${mx + (horiz ? 0 : 8)}" y="${my - (horiz ? 8 : 0)}" ${horiz ? 'text-anchor="middle"' : ''}>${label}</text>`; }
  });
  svg.innerHTML = g;
}
function setting(id) {
  const c = S.cfg;
  const sw = (k, label, hint) => `<div class="field"><div class="toggle"><label for="cf-${k}">${label}</label><input type="checkbox" class="sw" id="cf-${k}" data-cf="${k}" ${c[k] ? 'checked' : ''}></div>${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  switch (id) {
    case 'ingest': return `<div class="field"><label>Source</label><span class="hint">The function in the Code Workbench (${esc(S.code.match(/def\s+(\w+)/)?.[1] || 'none')}).</span><button class="btn sm" data-go="workbench" style="justify-self:start">Open Workbench</button></div>`;
    case 'analyze': return `<div class="field"><label for="cf-focus">Analysis focus</label><select class="in" id="cf-focus" data-cf="focus">${['memory traffic', 'parallelism', 'numerical stability'].map(o => `<option ${c.focus === o ? 'selected' : ''}>${o}</option>`).join('')}</select><span class="hint">Steers what Agnes looks for first.</span></div>`;
    case 'synthesize': return `<div class="field"><label>Target backend</label><div class="seg" id="cfBackend"><button data-b="numba" class="${S.backend === 'numba' ? 'on' : ''}">Numba · CPU</button><button data-b="triton" class="${S.backend === 'triton' ? 'on' : ''}">Triton · GPU</button></div></div>${sw('fastmath', 'Allow fastmath', 'Faster, but may break the parity gate. Off by default.')}`;
    case 'verify': return `<div class="field"><label for="cf-atol">Parity tolerance (atol)</label><select class="in" id="cf-atol" data-cf="atol">${[1e-4, 1e-5, 1e-6].map(o => `<option value="${o}" ${c.atol === o ? 'selected' : ''}>${tol(o)}</option>`).join('')}</select><span class="hint">Outputs must match the reference within this on every input shape.</span></div><div class="field"><label for="cf-repeats">Profile repeats</label><input class="in" type="number" min="3" max="200" id="cf-repeats" data-cf="repeats" value="${c.repeats}"><span class="hint">Best-of-N wall clock, baseline vs kernel.</span></div>`;
    case 'selfcorrect': return `<div class="field"><label for="cf-retries">Max self-correction tries</label><select class="in" id="cf-retries" data-cf="retries">${[0, 1, 2, 3, 4, 5].map(o => `<option ${c.retries === o ? 'selected' : ''}>${o}</option>`).join('')}</select><span class="hint">After this many failed fixes the kernel is rejected. Nothing unverified ships.</span></div>`;
    case 'explain': return sw('explain', 'Generate explanation', 'Agnes writes what was slow and why the kernel is faster.');
    case 'approve': return sw('autoApprove', 'Auto-approve verified kernels', 'Off means a human signs off on every diff, as in the pitch.') + (S.run?.status === 'awaiting' ? `<button class="btn pri" id="wfApprove"><svg><use href="#i-check"/></svg>Approve ${esc(S.run.name)}</button>` : '');
  }
  return '';
}
function renderInspector() {
  const run = S.run, box = $('#inspector');
  if (!S.sel) {
    box.innerHTML = `<div class="hd"><h3>Pipeline</h3>${run ? badge(run.status === 'awaiting' ? 'awaiting' : run.status) : ''}</div><div class="bd" style="display:grid;gap:14px">
      <p class="note">Click a node to configure it. ${STAGES.filter(s => s.agnes).length} of ${STAGES.length} stages call Agnes AI.</p>
      ${run ? `<div class="field"><label>Current run</label><span><code>${esc(run.name)}</code> · ${run.backend === 'numba' ? 'Numba CPU' : 'Triton GPU'} · ${run.mode}</span></div>
      <div class="field"><label>Result</label><span>${run.verify?.ok ? `${fmtX(run.verify.speedup)} faster, max |Δ| ${fmtD(run.verify.max_delta)}` : run.status === 'running' ? 'running…' : esc(run.status)}</span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-go="workbench">Open in Workbench</button>${run.kernel ? '<button class="btn sm" id="inAsk">Ask Agnes</button>' : ''}</div>` : '<p>No run yet. Press Run pipeline to optimize the function in the Workbench.</p>'}
      <div class="field"><label>Settings</label><span class="hint">Backend ${S.backend} · atol ${tol(S.cfg.atol)} · ${S.cfg.retries} retries · fastmath ${S.cfg.fastmath ? 'on' : 'off'} · explain ${S.cfg.explain ? 'on' : 'off'}</span></div></div>`;
  } else {
    const s = STAGES.find(x => x.id === S.sel), st = run?.stages[s.id];
    box.innerHTML = `<div class="hd"><h3>${s.name}</h3>${s.agnes ? '<span class="pill red">Agnes AI</span>' : ''}<button class="btn sm ghost" id="inBack">All</button></div><div class="bd" style="display:grid;gap:16px">
      <p>${s.desc}</p>${setting(s.id)}
      <div class="field"><label>Output ${st?.note ? `<span class="note">· ${esc(st.note)}</span>` : ''}</label><div class="log">${st?.log.length ? st.log.map(l => `<div class="${l.kind}">${esc(l.text)}</div>`).join('') : '<span class="m">Nothing yet. Run the pipeline.</span>'}</div></div>
      ${s.id === 'synthesize' && run?.kernel ? `<button class="btn sm" id="inKernel" style="justify-self:start">View kernel</button>` : ''}</div>`;
  }
  $('#inBack') && ($('#inBack').onclick = () => { S.sel = null; renderWorkflow(); });
  $('#inAsk') && ($('#inAsk').onclick = () => askAbout('Walk me through what each pipeline stage did for this kernel.'));
  $('#inKernel') && ($('#inKernel').onclick = () => { S.outTab = 'kernel'; go('workbench'); });
  $('#wfApprove') && ($('#wfApprove').onclick = () => approve());
  $$('#cfBackend button').forEach(b => (b.onclick = () => { S.backend = b.dataset.b; save(); renderWorkflow(); }));
  $$('[data-cf]', box).forEach(el => (el.onchange = () => {
    const k = el.dataset.cf;
    S.cfg[k] = el.type === 'checkbox' ? el.checked : k === 'focus' ? el.value : Number(el.value);
    save(); renderNodes(); drawEdges(); toast(`${k} updated`);
  }));
}
function renderWorkflow() {
  renderNodes(); drawEdges(); renderInspector();
  const run = S.run;
  $('#wfRun').disabled = running;
  $('#wfRun').innerHTML = running ? 'Running…' : '<svg><use href="#i-play"/></svg>Run pipeline';
  $('#tlMeta').textContent = run ? `${run.name} · ${run.mode} · started ${clock(run.started)}` : '';
  $('#timeline').innerHTML = run ? run.events.map(e => `<div class="ev ${e.kind === 'e' ? 'fail' : e.kind === 'o' ? 'done' : ''}"><time>${clock(e.t)}</time><span class="dot"></span><span><b>${STAGES.find(s => s.id === e.stage)?.name || ''}</b> <span class="${e.kind === 'm' ? 'mute' : ''}" style="white-space:pre-wrap">${esc(e.text)}</span></span></div>`).join('') : '<p class="note">The run timeline appears here.</p>';
}
$('#wfRun').onclick = () => runPipeline();
$('#wfReset').onclick = () => { S.pos = { ...DEFAULT_POS }; save(); renderWorkflow(); };

// ---------- assistant ----------
const CHIPS = ['Why is this kernel faster?', 'Make it a GPU kernel', 'How does the parity check work?', 'Is fastmath safe here?', 'What would you optimize next?'];
$('#chips').innerHTML = CHIPS.map(c => `<button class="chip" type="button">${esc(c)}</button>`).join('');
$('#chips').onclick = e => { const c = e.target.closest('.chip'); if (c) send(c.textContent); };
$('#chatForm').onsubmit = e => { e.preventDefault(); const v = $('#chatIn').value.trim(); if (v) { $('#chatIn').value = ''; send(v); } };
$('#chatIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chatForm').requestSubmit(); } });
$('#chatIn').addEventListener('input', e => { e.target.style.height = 'auto'; e.target.style.height = Math.min(160, e.target.scrollHeight) + 'px'; });
let ctxItem = null;
function askAbout(q, h) { ctxItem = h || null; go('assistant'); send(q); }
function ctxObj() {
  if (ctxItem) return { name: ctxItem.name, code: ctxItem.code, kernel: ctxItem.kernel, verify: { ok: ctxItem.status === 'verified', speedup: ctxItem.speedup, max_delta: ctxItem.maxDelta }, backend: ctxItem.backend, explain: ctxItem.explain };
  const r = S.run; if (r?.kernel) return { name: r.name, code: r.code, kernel: r.kernel, verify: r.verify, backend: r.backend, explain: r.explain, attempts: r.attempts.length, sampleId: r.sampleId };
  return { name: S.code.match(/def\s+(\w+)/)?.[1] || 'your op', code: S.code, kernel: null, verify: null, backend: S.backend };
}
function renderCtx() {
  const c = ctxObj();
  $('#chatCtx').innerHTML = `<div class="card"><div class="hd"><h3>Context Agnes sees</h3></div><div class="bd" style="display:grid;gap:10px">
    <div class="field"><label>Op</label><code>${esc(c.name)}</code></div>
    <div class="field"><label>Kernel</label><span>${c.kernel ? `${c.backend === 'numba' ? 'Numba CPU' : 'Triton GPU'}, ${c.kernel.split('\n').length} lines` : 'none yet'}</span></div>
    <div class="field"><label>Verification</label><span>${c.verify?.ok ? `${fmtX(c.verify.speedup)}, max |Δ| ${fmtD(c.verify.max_delta)}` : c.verify ? 'not verified' : '—'}</span></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-go="workbench">Workbench</button><button class="btn sm" data-go="workflow">Workflow</button>${ctxItem ? '<button class="btn sm" id="ctxClear">Use current run</button>' : ''}</div></div></div>
    <div class="card"><div class="bd" style="display:grid;gap:8px"><b style="font:600 14px var(--head)">${S.mode === 'live' ? 'Live: answers stream from Agnes' : 'Demo mode'}</b><p class="note">${S.mode === 'live' ? `Model ${esc(S.status?.model)}, with ${esc(S.status?.fallback)} as fallback.` : 'Answers are recorded for the sample ops. Run the server with an Agnes key for live chat.'}</p><button class="btn sm" id="chatClear" style="justify-self:start">Clear chat</button></div></div>`;
  $('#ctxClear') && ($('#ctxClear').onclick = () => { ctxItem = null; renderCtx(); });
  $('#chatClear').onclick = () => { S.chat = []; store.set('chat', []); renderChat(); if (dbOn()) api('/api/chat', 'POST', { session: SID, clear: true }); };
  renderChat();
}
function renderChat() {
  renderMini();
  const box = $('#msgs');
  if (!S.chat.length) {
    box.innerHTML = `<div class="empty" style="flex:1"><div style="display:grid;gap:10px;justify-items:center;max-width:440px"><svg width="44" height="44" style="color:var(--acc)"><use href="#i-chat"/></svg><b>Ask Agnes about your kernel</b><p>Why it is faster, how to port it to the GPU, whether a change keeps parity. Agnes sees the op in the Workbench and the latest run.</p></div></div>`; return;
  }
  box.innerHTML = S.chat.map((m, i) => m.role === 'user'
    ? `<div class="msg me"><div class="bub">${esc(m.content)}</div></div>`
    : `<div class="msg ai"><span class="who"><i>A</i>Agnes${m.model ? ` · ${esc(m.model)}` : ''}</span><div class="bub ${m.pending ? 'caret' : ''}" data-i="${i}">${md(m.content).html}</div></div>`).join('');
  box.scrollTop = box.scrollHeight;
}
$('#msgs').addEventListener('click', e => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  const i = +b.closest('.bub').dataset.i; copy(md(S.chat[i].content).blocks[+b.dataset.copy].code);
});
async function send(text) {
  if (S.chatBusy) return;
  S.chatBusy = true;
  S.chat.push({ role: 'user', content: text });
  const msg = { role: 'assistant', content: '', pending: true, model: S.mode === 'live' ? S.status.model : 'demo' };
  S.chat.push(msg); renderChat();
  const c = ctxObj();
  try {
    if (S.mode === 'live') {
      const sys = `${SYS(S.cfg)}\nYou are also the OptiKernel assistant inside the web app. Be concise and concrete. Use Markdown; put code in fenced blocks with a language tag.\n\nCurrent op (${c.name}):\n\`\`\`python\n${c.code || ''}\n\`\`\`\n${c.kernel ? `Current ${c.backend} kernel:\n\`\`\`python\n${c.kernel}\n\`\`\`\nVerification: ${JSON.stringify(c.verify)}` : 'No kernel yet.'}`;
      const hist = S.chat.filter(m => !m.pending).slice(-10).map(m => ({ role: m.role, content: m.content }));
      const r = await agnesCall([{ role: 'system', content: sys }, ...hist], { stream: true, onDelta: t => { msg.content = t; updateBubble(); } });
      msg.content = r.content || msg.content || '(empty reply)';
    } else {
      const full = demoAnswer(text, c);
      for (let i = 0; i < full.length;) { i = Math.min(full.length, i + 3 + Math.floor(Math.random() * 6)); msg.content = full.slice(0, i); updateBubble(); await sleep(12); }
    }
  } catch (e) { msg.content = `I couldn't reach Agnes: ${e.message}. You can switch to demo mode from the top bar.`; }
  msg.pending = false; S.chatBusy = false; store.set('chat', S.chat.slice(-40)); renderChat();
  if (dbOn()) api('/api/chat', 'POST', { session: SID, messages: [{ role: 'user', content: text }, { role: 'assistant', content: msg.content, model: msg.model }] });
}
function updateBubble() {
  const i = S.chat.length - 1, el = $(`#msgs .bub[data-i="${i}"]`);
  if (el) { el.innerHTML = md(S.chat[i].content).html; $('#msgs').scrollTop = 1e9; } else renderChat();
  renderMini();
}
const GELU_TRITON = "```python\nimport torch\nimport triton\nimport triton.language as tl\n\n@triton.jit\ndef _gelu_kernel(X, Y, n, BLOCK: tl.constexpr):\n    pid = tl.program_id(0)\n    offs = pid * BLOCK + tl.arange(0, BLOCK)\n    mask = offs < n\n    x = tl.load(X + offs, mask=mask).to(tl.float32)\n    z = 0.7978845608 * (x + 0.044715 * x * x * x)\n    t = 1.0 - 2.0 / (tl.exp(2.0 * z) + 1.0)\n    tl.store(Y + offs, (0.5 * x * (1.0 + t)).to(Y.dtype.element_ty), mask=mask)\n\ndef custom_gelu_kernel(x):\n    y = torch.empty_like(x)\n    n = x.numel()\n    _gelu_kernel[(triton.cdiv(n, 1024),)](x, y, n, BLOCK=1024)\n    return y\n```";
function demoAnswer(q, c) {
  const t = q.toLowerCase(), s = c.sampleId ? sampleById(c.sampleId) : SAMPLES.find(x => x.name === c.name);
  const v = c.verify || {};
  if (/gpu|triton|cuda/.test(t)) {
    if (s?.id === 'custom_gelu' || /gelu/.test(c.name)) return `Here is \`custom_gelu\` as a Triton kernel. Each program handles a block of 1024 elements: one load, the whole GELU in registers in fp32, one store.\n\n${GELU_TRITON}\n\nTo verify it, switch the Workbench backend to **Triton · GPU** and press Optimize on a machine with a CUDA GPU. The same 1e-5 parity gate applies.`;
    if (s?.backend === 'triton') return `\`${c.name}\` already targets Triton. The kernel runs one program per row so the whole row sits in SRAM, reduces in fp32, and writes once. On a 4096-wide row that turns six kernel launches into one.`;
    return `Switch the backend in the Workbench to **Triton · GPU** and press Optimize. Agnes keeps the same signature, takes CUDA tensors, accumulates in fp32 and masks the tails. Verification needs a CUDA GPU in the sandbox; without one the kernel is marked unverified and can only be saved as a draft.`;
  }
  if (s && /faster|why|explain|walk|stage/.test(t)) return `${s.analysis.summary}\n\n**What changed:** ${s.analysis.strategy}\n\n${v.ok ? `**Result:** ${fmtMs(v.baseline_ms)} → ${fmtMs(v.kernel_ms)}, **${fmtX(v.speedup)}**, max |Δ| ${fmtD(v.max_delta)}.` : ''}${(c.attempts || s.attempts.length) > 1 ? `\n\nThe first attempt called \`torch.tanh\` inside an \`@njit\` function, which Numba cannot compile. The sandbox caught the TypingError, I got the traceback and rewrote tanh with one \`exp\`, which also made it faster.` : ''}`;
  if (/parity|verify|trust|check|safe/.test(t) && !/fastmath/.test(t)) return `Every candidate runs in a sandboxed subprocess with no network:\n\n- **Stress inputs:** the benchmark shape plus an odd small shape, which catches off-by-one indexing\n- **Parity:** \`np.allclose(kernel, reference, atol=${tol(S.cfg.atol)})\` on every case\n- **Profile:** best of ${S.cfg.repeats} runs, reference vs kernel, after one JIT warm-up\n\n${v.ok ? `For \`${c.name}\` the worst error was **${fmtD(v.max_delta)}**, well inside the gate, at **${fmtX(v.speedup)}**.` : 'If any case fails, the traceback goes back to me for up to 3 fixes, then the kernel is rejected.'} A failed kernel is never marked verified and cannot be exported as a module.`;
  if (/fastmath/.test(t)) return `Usually not, if you need the 1e-5 gate. \`fastmath=True\` lets LLVM reassociate floating-point math and assume no NaN or inf. For reductions like LayerNorm that changes the summation order and can push the error past 1e-5. For pure elementwise ops like GELU it is often fine, but the win is small because those ops are memory-bound.\n\nYou can try it from the **Synthesize** node in the Workflow Builder: the parity gate will tell you if it broke anything.`;
  if (/next|else|improve/.test(t)) return `Good next targets are ops where eager mode materializes big temporaries:\n\n- **Attention score masking + softmax:** fuse mask, scale and softmax into one row pass\n- **Loss functions** with several elementwise steps, like focal loss\n- **Custom activations** in your MLP (SwiGLU, GeGLU)\n\nAlso worth adding: a backward kernel so gradients get the same parity check.`;
  return `In demo mode I answer from recorded runs of the sample ops. Try **Why is this kernel faster?** or **Make it a GPU kernel**.\n\nWith the local server and an \`AGNES_API_KEY\`, this chat streams live from Agnes and sees your exact code and verification results.`;
}

// ---------- analytics ----------
function filtered() {
  const q = $('#anSearch').value.trim().toLowerCase(), b = $('#anBackend').value, s = $('#anStatus').value;
  return S.history.filter(h => (!q || h.name.toLowerCase().includes(q)) && (!b || h.backend === b) && (!s || h.status === s));
}
['anSearch', 'anBackend', 'anStatus'].forEach(id => $('#' + id).addEventListener('input', () => renderAnalytics()));
function renderAnalytics() {
  const L = filtered(), st = stats(L);
  $('#anKpis').innerHTML = kpiHTML(st, L);
  $('#anNote').textContent = `${S.history.length} kernels in the ${dbOn() ? 'Supabase' : 'browser'} registry${S.history.some(h => h.sample) ? ', including sample history so the charts have shape' : ''}.`;
  const best = {}; L.forEach(h => { if (h.speedup != null && (!best[h.name] || h.speedup > best[h.name].speedup)) best[h.name] = h; });
  const arr = Object.values(best).sort((a, b) => b.speedup - a.speedup), mx = Math.max(1, ...arr.map(h => h.speedup));
  $('#anSpeed').innerHTML = arr.map((h, i) => `<div class="row"><code>${esc(h.name)}</code><div class="tr"><div class="fl ${i === 0 ? 'red' : ''}" style="width:${(h.speedup / mx) * 100}%"></div></div><b>${fmtX(h.speedup)}</b></div>`).join('') || '<p class="note">No data.</p>';
  $('#histTable').innerHTML = `<thead><tr><th>Op</th><th>Backend</th><th>Status</th><th class="num">Speedup</th><th class="num">Max |Δ|</th><th class="num">Tries</th><th class="num">Tokens</th><th class="num">When</th></tr></thead><tbody>${[...L].reverse().map(h => `<tr data-h="${h.id}"><td><code>${esc(h.name)}</code></td><td>${h.backend === 'numba' ? 'Numba' : 'Triton'}</td><td>${badge(h.status)}</td><td class="num">${fmtX(h.speedup)}</td><td class="num">${fmtD(h.maxDelta)}</td><td class="num">${h.attempts}</td><td class="num">${fmtN(h.tokens)}</td><td class="num">${ago(h.at)}</td></tr>`).join('')}</tbody>`;
  $('#histNote').textContent = `${L.length} of ${S.history.length} shown. Click a row for its kernel and export.`;
  drawDelta(L); drawTokens(L);
}
function drawDelta(L) {
  const svg = $('#anDelta'), W = svg.clientWidth || 360, H = 220, pad = { l: 44, r: 10, t: 14, b: 26 };
  const pts = L.filter(h => h.maxDelta != null);
  const lo = -9, hi = -1, y = v => pad.t + (H - pad.t - pad.b) * (1 - (Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo));
  let g = '';
  [-9, -7, -5, -3, -1].forEach(e => { g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(10 ** e)}" y2="${y(10 ** e)}" stroke="var(--line)"/><text x="${pad.l - 6}" y="${y(10 ** e) + 4}" text-anchor="end">1e${e}</text>`; });
  g += `<rect x="${pad.l}" y="${pad.t}" width="${W - pad.l - pad.r}" height="${y(S.cfg.atol) - pad.t}" fill="var(--bad)" opacity=".08"/><line x1="${pad.l}" x2="${W - pad.r}" y1="${y(S.cfg.atol)}" y2="${y(S.cfg.atol)}" stroke="var(--bad)" stroke-width="2"/><text x="${W - pad.r}" y="${y(S.cfg.atol) - 6}" text-anchor="end" style="fill:var(--bad);font-weight:600">gate ${tol(S.cfg.atol)}</text>`;
  const step = (W - pad.l - pad.r) / Math.max(1, pts.length);
  pts.forEach((h, i) => { const x = pad.l + step * (i + 0.5); g += `<circle cx="${x}" cy="${y(h.maxDelta || 1e-9)}" r="6" fill="${h.status === 'verified' ? 'var(--blue)' : 'var(--bad)'}"><title>${esc(h.name)}: ${fmtD(h.maxDelta)}</title></circle>`; });
  g += `<text x="${pad.l}" y="${H - 6}">each dot is a run · red failed the gate</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
}
function drawTokens(L) {
  const svg = $('#anTokens'), W = svg.clientWidth || 360, H = 220, pad = { l: 44, r: 10, t: 14, b: 26 };
  const pts = L.slice(-14), mx = Math.max(1000, ...pts.map(h => h.tokens || 0)) * 1.1;
  const y = v => pad.t + (H - pad.t - pad.b) * (1 - v / mx), bw = (W - pad.l - pad.r) / Math.max(1, pts.length);
  let g = '';
  [0, mx / 2, mx].forEach(v => { g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${(v / 1000).toFixed(1)}k</text>`; });
  pts.forEach((h, i) => { g += `<rect x="${pad.l + i * bw + bw * .2}" y="${y(h.tokens || 0)}" width="${bw * .6}" height="${y(0) - y(h.tokens || 0)}" rx="3" fill="${h.status === 'rejected' ? 'var(--bad)' : 'var(--blue)'}" opacity=".85"><title>${esc(h.name)}: ${fmtN(h.tokens)} tokens</title></rect>`; });
  g += `<text x="${pad.l}" y="${H - 6}">rejected runs burn the most retries</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
}
const csv = L => ['op,backend,status,speedup,max_delta,attempts,tokens,baseline_ms,kernel_ms,mode,at', ...L.map(h => [h.name, h.backend, h.status, h.speedup ?? '', h.maxDelta ?? '', h.attempts, h.tokens, h.baselineMs ?? '', h.kernelMs ?? '', h.mode, h.at].join(','))].join('\n');
$('#exCsv').onclick = () => exportFile('optikernel_history.csv', csv(filtered()), 'text/csv');
$('#exJson').onclick = () => exportFile('optikernel_history.json', JSON.stringify(filtered().map(({ explain, ...h }) => h), null, 2), 'application/json');
$('#exPdf').onclick = () => {
  const L = filtered(), st = stats(L);
  const txt = `# OptiKernel AI kernel report\nGenerated ${new Date().toLocaleString()}\n\n- Kernels verified: ${st.ok.length} (${st.rejected} rejected by the parity gate)\n- Median speedup: ${fmtX(st.med)} (best ${fmtX(st.best)})\n- Worst max |delta| among verified: ${fmtD(st.worst || null)} (gate ${tol(S.cfg.atol)})\n- Agnes tokens: ${fmtN(st.tokens)}\n\n| Op | Backend | Status | Speedup | Max abs delta | Attempts |\n|---|---|---|---|---|---|\n${L.map(h => `| ${h.name} | ${h.backend} | ${h.status} | ${fmtX(h.speedup)} | ${fmtD(h.maxDelta)} | ${h.attempts} |`).join('\n')}\n${L.some(h => h.sample) ? '\nIncludes sample history.\n' : ''}`;
  exportFile('optikernel_report.md', txt, 'text/markdown');
};
$('#clearHist').onclick = () => {
  modal('Clear history', `<p>Remove all ${S.history.length} kernels from the registry${dbOn() ? ' in Supabase (shared with everyone using this server)' : ' in this browser'}? This cannot be undone.</p><div style="display:flex;gap:8px"><button class="btn pri" id="chYes">Clear history</button><button class="btn" id="chSample">Remove only sample history</button><button class="btn" id="chNo">Cancel</button></div>`);
  $('#chYes').onclick = () => { S.history = []; save(); closeModal(); refresh(); if (dbOn()) api('/api/kernels?which=all', 'DELETE'); };
  $('#chSample').onclick = () => { S.history = S.history.filter(h => !h.sample); save(); closeModal(); refresh(); if (dbOn()) api('/api/kernels?which=sample', 'DELETE'); };
  $('#chNo').onclick = closeModal;
};

function spark(vals, color, bars = false) {
  const v = vals.filter(x => x != null); if (v.length < 2) return '<svg class="spark"></svg>';
  const W = 110, H = 36, mx = Math.max(...v), mn = bars ? 0 : Math.min(...v), r = mx - mn || 1;
  const id = 'sg' + uid();
  if (bars) {
    const bw = W / v.length;
    return `<svg class="spark" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>${v.map((x, i) => `<rect x="${i * bw + 1.5}" y="${H - 2 - (x - mn) / r * (H - 6)}" width="${bw - 3}" height="${(x - mn) / r * (H - 6) + 2}" rx="1.5" fill="url(#${id})"/>`).join('')}</svg>`;
  }
  const pts = v.map((x, i) => [i / (v.length - 1) * W, H - 3 - (x - mn) / r * (H - 8)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${d} L${W} ${H} L0 ${H}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/></svg>`;
}
function renderDashboard() {
  const H = S.history, st = stats(H);
  const ver = H.filter(h => h.status === 'verified' && h.speedup != null);
  const avg = ver.length ? ver.reduce((a, h) => a + h.speedup, 0) / ver.length : null;
  const prev = ver.slice(0, -3), last3 = ver.slice(-3);
  const avgOf = L => L.length ? L.reduce((a, h) => a + h.speedup, 0) / L.length : null;
  const trend = prev.length && last3.length ? Math.round((avgOf(last3) / avgOf(prev) - 1) * 100) : null;
  const judged = H.filter(h => h.status === 'verified' || h.status === 'rejected');
  const pass = judged.length ? st.ok.length / judged.length * 100 : null;
  const kt = ver.filter(h => h.kernelMs != null);
  const avgK = kt.length ? kt.reduce((a, h) => a + h.kernelMs, 0) / kt.length : null;
  let cum = 0, ok = 0; const passSeries = H.map(h => { if (h.status === 'verified' || h.status === 'rejected') { cum++; if (h.status === 'verified') ok++; } return cum ? ok / cum * 100 : null; });
  const days = {}; H.forEach(h => { const d = new Date(h.at).toDateString(); days[d] = (days[d] || 0) + 1; });
  const kpi = (ic, v, l, d, sp) => `<div class="kpi"><span class="ic">${ic}</span><span class="v">${v}</span><span class="d">${d || ''}</span><span class="l">${l}</span>${sp}</div>`;
  $('#kpis').innerHTML =
    kpi('<svg><use href="#i-boltc"/></svg>', fmtX(avg), 'Avg speedup', trend != null ? `${trend >= 0 ? '▲' : '▼'} ${trend >= 0 ? '+' : ''}${trend}%` : '', spark(ver.map(h => h.speedup), '#8b5cf6'))
    + kpi('<svg><use href="#i-okc"/></svg>', pass == null ? '—' : (pass % 1 ? pass.toFixed(1) : pass) + '%', 'Parity pass rate', `${st.ok.length}/${judged.length}`, spark(passSeries, '#22c55e'))
    + kpi('<svg style="color:var(--blue)"><use href="#i-timer"/></svg>', fmtMs(avgK), 'Avg kernel time', '', spark(kt.map(h => h.kernelMs), '#3b82f6'))
    + kpi('<svg style="color:#a855f7"><use href="#i-cube"/></svg>', H.length, 'Optimizations', '', spark(Object.values(days), '#a855f7', true));

  if (dEd.ta.value !== S.code) dEd.set(S.code);
  const run = S.run;
  $('#dKTitle').textContent = run?.kernel ? `Optimized Kernel (${run.backend === 'numba' ? 'Numba' : 'Triton'})` : 'Optimized Kernel (Numba / Triton)';
  $('#dKernel').innerHTML = run?.kernel ? `<pre>${hl(run.kernel)}</pre>`
    : `<div class="empty"><div style="display:grid;gap:8px;justify-items:center"><b>${running ? 'Agnes is writing the kernel…' : 'Your kernel appears here'}</b><p>${running ? esc(run?.events.at(-1)?.text || '') : 'Press Run All to analyze, synthesize and verify it.'}</p></div></div>`;
  $('#dRun').disabled = running;
  $('#dRun').innerHTML = running ? 'Running…' : '<svg><use href="#i-play"/></svg>Run All';
  $$('#rtabs button').forEach(b => b.classList.toggle('on', b.dataset.r === S.rtab));
  renderRes(); renderMini(); renderPbar();
}
S.rtab = 'results';
$('#rtabs').onclick = e => { const b = e.target.closest('button'); if (b) { S.rtab = b.dataset.r; renderDashboard(); } };
function renderRes() {
  const run = S.run, r = run?.verify || {}, box = $('#dRes');
  if (S.rtab === 'charts') {
    box.innerHTML = `<div class="rlog"><div style="display:flex;gap:10px;align-items:center;margin-bottom:6px"><h3 style="flex:1">Speedup per run</h3><span class="note">${S.history.some(h => h.sample) ? 'Includes sample history' : ''}</span></div><svg class="chart" id="trendChart"></svg></div>`;
    drawTrend(); return;
  }
  if (S.rtab === 'logs') {
    box.innerHTML = `<div class="rlog"><div class="log" style="max-height:240px">${run ? run.events.map(e => `<div class="${e.kind}">[${clock(e.t)}] ${esc(STAGES.find(s => s.id === e.stage)?.name || '')}: ${esc(e.text)}</div>`).join('') : '<span class="m">No run yet. Press Run All.</span>'}</div></div>`;
    const l = box.querySelector('.log'); l.scrollTop = 1e9; return;
  }
  let state;
  if (!run) state = ['idle', 'i-play', 'Ready to optimize', 'Paste a function or pick a sample, then press Run All.', ''];
  else if (run.status === 'running') state = ['wait', 'i-sparkle', 'Optimizing…', esc(run.events.at(-1)?.text || ''), ''];
  else if (run.status === 'awaiting') state = ['', 'i-check', 'Optimization Successful!', 'Your kernel is verified and ready to use.', `<button class="btn pri sm" id="dApprove"><svg><use href="#i-down"/></svg>Approve &amp; Export</button>`];
  else if (run.status === 'verified') state = ['', 'i-check', 'Approved and verified', 'Saved to your kernel registry.', `<button class="btn pri sm" id="dExport"><svg><use href="#i-down"/></svg>Export module</button>`];
  else if (run.status === 'unverified') state = ['wait', 'i-shield', 'Not verified', 'The sandbox did not run for this kernel.', run.approved ? '' : `<button class="btn sm" id="dDraft">Save as draft</button>`];
  else state = ['bad', 'i-loop', run.status === 'rejected' ? 'Rejected by the gate' : 'Run stopped', run.status === 'rejected' ? `Failed parity after ${run.attempts.length} attempts. Nothing was exported.` : 'See Execution Logs.', ''];
  const [cls, ic, t, sub, btn] = state;
  const ok = r.ok;
  box.innerHTML = `<div class="rstate ${cls}"><span class="ring"><svg><use href="#${ic}"/></svg></span><b>${t}</b><small>${sub}</small>${btn}</div>
    <div><span class="lab">Original Time</span><span class="num">${ok ? fmtMs(r.baseline_ms) : '—'}</span></div>
    <div><span class="lab">Optimized Time</span><span class="num">${ok ? fmtMs(r.kernel_ms) : '—'}</span></div>
    <div><span class="lab">Speedup</span><span class="num g">${ok ? fmtX(r.speedup) : '—'}</span></div>
    <div><span class="lab">Max Δ</span><span class="num">${ok || r.max_delta ? fmtD(r.max_delta) : '—'}</span></div>
    <div class="perf"><div class="ph2"><h3>Performance Comparison</h3><span class="legend"><span><i style="background:#8b5cf6"></i>Original</span><span><i style="background:#3b82f6"></i>Optimized</span></span></div><svg class="chart" id="perfChart" style="height:150px"></svg>${r.sample ? '<span class="note">Sample figures (needs a CUDA GPU to measure)</span>' : ok ? `<span class="note">${run.mode === 'live' ? 'Measured in the sandbox' : 'Recorded sandbox run'}, best of ${run.cfg.repeats}</span>` : ''}</div>`;
  drawPerf(ok ? r : null);
  $('#dApprove') && ($('#dApprove').onclick = () => { approve(); const h = S.history.find(x => x.id === S.run.id); if (h) exportFile(`${h.name}_kernel.py`, moduleText(h), 'text/x-python'); });
  $('#dExport') && ($('#dExport').onclick = () => { const h = S.history.find(x => x.id === S.run.id); if (h) exportFile(`${h.name}_kernel.py`, moduleText(h), 'text/x-python'); });
  $('#dDraft') && ($('#dDraft').onclick = () => approve(true));
}
function drawPerf(r) {
  const svg = $('#perfChart'); if (!svg) return;
  const W = svg.clientWidth || 300, H = 150, pad = { l: 44, r: 8, t: 18, b: 6 };
  if (!r) { svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Run a kernel to compare</text>`; return; }
  const mx = Math.max(r.baseline_ms, r.kernel_ms) * 1.2, y = v => pad.t + (H - pad.t - pad.b) * (1 - v / mx);
  const step = mx / 3; let g = `<defs><linearGradient id="pgA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a855f7"/><stop offset="1" stop-color="#6d28d9"/></linearGradient><linearGradient id="pgB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>`;
  for (let i = 0; i <= 3; i++) { const v = step * i; g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${v < 10 ? v.toFixed(1) : Math.round(v)}ms</text>`; }
  const cw = (W - pad.l - pad.r) / 2, bw = Math.min(80, cw * .55);
  [[r.baseline_ms, 'pgA'], [r.kernel_ms, 'pgB']].forEach(([v, f], i) => {
    const x = pad.l + cw * i + (cw - bw) / 2;
    g += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" rx="4" fill="url(#${f})"/><text x="${x + bw / 2}" y="${y(v) - 6}" text-anchor="middle" style="fill:var(--ink);font-weight:600">${fmtMs(v)}</text>`;
  });
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
}
function renderPbar() {
  const run = S.run;
  $('#psteps').innerHTML = STAGES.map((s, i) => {
    const st = run?.stages[s.id]?.status || 'idle';
    const prevDone = i > 0 && ['done', 'skip', 'wait'].includes(run?.stages[STAGES[i - 1].id]?.status);
    return (i ? `<span class="pline ${prevDone ? 'on' : ''}"></span>` : '') + `<button class="pstep ${st}" data-node="${s.id}"><span class="c"><svg><use href="#${st === 'fail' ? 'i-loop' : 'i-check'}"/></svg></span>${s.name}</button>`;
  }).join('');
  const m = !run ? ['', 'Ready'] : { running: ['red', 'Running…'], awaiting: ['ok', 'Ready for Export'], verified: ['ok', 'Exported to registry'], rejected: ['bad', 'Rejected'], unverified: ['warn', 'Not verified'], error: ['bad', 'Error'] }[run.status] || ['', run.status];
  $('#pready').className = 'pill ' + m[0]; $('#pready').innerHTML = `<i></i>${esc(m[1])}`;
}
document.addEventListener('click', e => { const n = e.target.closest('.pstep[data-node]'); if (n) { S.sel = n.dataset.node; go('workflow'); } });
$('#dRun').onclick = () => runPipeline();
$('#heroGo').onclick = () => { $('.wbcard').scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => dEd.ta.focus({ preventScroll: true }), 400); };
$('#dCopyA').onclick = () => copy(S.code);
$('#dCopyB').onclick = () => S.run?.kernel ? copy(S.run.kernel) : toast('No kernel yet. Press Run All.');
$('#dCompare').onclick = () => {
  if (!S.run?.kernel) { toast('Run the pipeline first, then compare.'); return; }
  modal('Compare: ' + S.run.name, `<p class="note">Original PyTorch op vs the ${S.run.backend === 'numba' ? 'Numba' : 'Triton'} kernel.</p><div class="codeview diff" style="min-height:0;max-height:60vh;border:1px solid var(--line);border-radius:10px"><pre>${diff(S.run.code, S.run.kernel).map(([m, l]) => `<span class="ln ${m === '+' ? 'add' : m === '-' ? 'del' : ''}" data-m="${m === ' ' ? '' : m}">${hl(l) || ' '}</span>`).join('')}</pre></div>`);
};
$('#dNew').onclick = () => {
  S.code = 'import torch\n\ndef my_op(x):\n    # paste or write your custom PyTorch op here\n    return x * torch.sigmoid(1.702 * x)\n';
  S.sampleId = ''; save(); syncEditor(); refresh(); dEd.ta.focus();
};
function samplesModal() {
  modal('Try a sample op', `<p class="note">Each one loads into the editor. Then press Run All.</p><div class="samples">${SAMPLES.map(s => `<button class="sample" data-pick="${s.id}"><span class="be">${s.backend === 'numba' ? 'Numba · CPU' : 'Triton · GPU'}</span><code>${esc(s.name)}()</code><p>${esc(s.blurb)}</p></button>`).join('')}</div>`);
  $$('[data-pick]').forEach(b => (b.onclick = () => { loadSample(b.dataset.pick); closeModal(); if (S.view !== 'dashboard' && S.view !== 'workbench') go('workbench'); }));
}
function roadmapModal(what) {
  modal(what, `<div style="display:flex;gap:14px;align-items:center"><svg width="48" height="48"><use href="#i-vscode"/></svg><div><b style="font:700 17px var(--head)">Coming in Phase 3</b><p class="note">The VS Code extension and CLI are next on the roadmap. They will call the same backend and the same verified pipeline as this web app.</p></div></div>
    <ul style="margin:0;padding-left:20px;line-height:1.7"><li>Right-click a function, choose <b>Optimize with OptiKernel</b></li><li>Inline diff with the verification stamp</li><li>Kernels land in the shared registry you see in Analytics</li></ul>
    <p class="note">For now, use the Code Workbench here.</p><button class="btn pri" data-go="workbench" style="justify-self:start" onclick="document.getElementById('modal').classList.remove('on')">Open Code Workbench</button>`);
}
$('#qaSamples').onclick = samplesModal;
$('#qaVs').onclick = () => roadmapModal('Open in VS Code');
$('#qaExt').onclick = () => roadmapModal('Install the extension');
$('#vscodeBtn').onclick = () => roadmapModal('VS Code extension');

// mini assistant
let miniMin = false;
$('#miniMin').onclick = () => { miniMin = !miniMin; $('#mmsgs').hidden = miniMin; $('#mform').hidden = miniMin; $('#miniMin').textContent = miniMin ? '+' : '—'; };
$('#mform').onsubmit = e => { e.preventDefault(); const v = $('#mIn').value.trim(); if (v) { $('#mIn').value = ''; send(v); } };
function renderMini() {
  const box = $('#mmsgs'); if (!box) return;
  const name = S.code.match(/def\s+(\w+)/)?.[1] || 'this';
  const sugg = [`Optimize this ${name} function for GPU acceleration`, 'Why is this kernel faster?'];
  const L = S.chat.slice(-4);
  box.innerHTML = (L.length ? L.map((m, i) => m.role === 'user'
    ? `<div class="msg me"><div class="bub">${esc(m.content)}</div></div>`
    : `<div class="msg ai"><div class="bub ${m.pending ? 'caret' : ''}">${md(m.content).html}</div></div>`).join('') + (S.chat.length ? '<button class="more" data-go="assistant">View Details →</button>' : '')
    : sugg.map(s => `<button class="msg me" style="border:0;background:none;padding:0;text-align:left" data-ask="${esc(s)}"><div class="bub">${esc(s)}</div></button>`).join('') + '<p class="note" style="text-align:center">Ask Agnes about the op in the editor and its kernel.</p>');
  box.scrollTop = 1e9;
}
$('#mmsgs').addEventListener('click', e => { const b = e.target.closest('[data-ask]'); if (b) send(b.dataset.ask); });

// theme
function curTheme() { return document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); }
function setTheme(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  store.set('theme', t || null); if (!t) try { localStorage.removeItem('optk.theme'); } catch {}
  $('#themeBtn use').setAttribute('href', curTheme() === 'dark' ? '#i-sun' : '#i-moon');
  refresh(); if (S.view === 'workflow') drawEdges();
}
$('#themeBtn').onclick = () => setTheme(curTheme() === 'dark' ? 'light' : 'dark');
$('#themeBtn use').setAttribute('href', curTheme() === 'dark' ? '#i-sun' : '#i-moon');

// search
const PAGES = Object.entries(TITLES).map(([id, t]) => ({ kind: 'page', id, label: t }));
let sIdx = 0, sItems = [];
function renderSearch() {
  const q = $('#q').value.trim().toLowerCase(), box = $('#sres');
  if (!q) { box.hidden = true; return; }
  const seen = new Set();
  sItems = [
    ...SAMPLES.filter(s => (s.name + ' ' + s.blurb).toLowerCase().includes(q)).map(s => ({ kind: 'sample', id: s.id, label: s.name + '()', sub: 'Sample op · ' + (s.backend === 'numba' ? 'Numba' : 'Triton') })),
    ...[...S.history].reverse().filter(h => h.name.toLowerCase().includes(q) && !seen.has(h.name) && seen.add(h.name)).map(h => ({ kind: 'hist', id: h.id, label: h.name, sub: `${h.status} · ${fmtX(h.speedup)}` })),
    ...PAGES.filter(p => p.label.toLowerCase().includes(q)).map(p => ({ ...p, sub: 'Page' })),
  ].slice(0, 8);
  if (!sItems.length) sItems = [{ kind: 'none', label: `No match for "${q}"`, sub: 'Try gelu, norm or distance' }];
  sIdx = Math.min(sIdx, sItems.length - 1);
  box.innerHTML = sItems.map((it, i) => `<button class="${i === sIdx ? 'on' : ''}" data-si="${i}"><svg width="18" height="18" style="color:var(--acc2)"><use href="#${it.kind === 'page' ? 'i-arrow' : it.kind === 'hist' ? 'i-history' : 'i-code'}"/></svg>${esc(it.label)}<small>${esc(it.sub || '')}</small></button>`).join('');
  box.hidden = false;
}
function pickSearch(i) {
  const it = sItems[i]; if (!it || it.kind === 'none') return;
  $('#q').value = ''; $('#sres').hidden = true; $('#q').blur();
  if (it.kind === 'sample') { loadSample(it.id); if (S.view !== 'dashboard') go('workbench'); }
  else if (it.kind === 'hist') showHistory(it.id);
  else go(it.id);
}
$('#q').addEventListener('input', () => { sIdx = 0; renderSearch(); });
$('#q').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); sIdx = Math.min(sItems.length - 1, sIdx + 1); renderSearch(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); sIdx = Math.max(0, sIdx - 1); renderSearch(); }
  if (e.key === 'Enter') { e.preventDefault(); pickSearch(sIdx); }
  if (e.key === 'Escape') { $('#q').value = ''; $('#sres').hidden = true; }
});
$('#sres').addEventListener('mousedown', e => { const b = e.target.closest('[data-si]'); if (b) { e.preventDefault(); pickSearch(+b.dataset.si); } });
$('#q').addEventListener('blur', () => setTimeout(() => ($('#sres').hidden = true), 150));

// bell + avatar popovers
let seenAt = store.get('seenAt', 0);
function notes() {
  const N = [...S.history].reverse().slice(0, 5).map(h => ({ t: h.at, text: `${h.name}: ${h.status}${h.speedup ? ', ' + fmtX(h.speedup) : ''}` }));
  if (S.run?.ended) N.unshift({ t: new Date(S.run.ended).toISOString(), text: `Run finished: ${S.run.name} (${S.run.status})` });
  return N;
}
function renderBell() { $('#bellDot').hidden = !notes().some(n => new Date(n.t) > seenAt); }
function pop(html) { const p = $('#pop'); if (!p.hidden && p.dataset.k === html.slice(0, 20)) { p.hidden = true; return; } p.innerHTML = html; p.dataset.k = html.slice(0, 20); p.hidden = false; }
$('#bellBtn').onclick = e => { e.stopPropagation(); pop(`<div class="it"><b>Notifications</b></div>${notes().map(n => `<div class="it">${esc(n.text)}<small>${ago(n.t)}</small></div>`).join('') || '<div class="it"><small>Nothing yet</small></div>'}`); seenAt = Date.now(); store.set('seenAt', seenAt); renderBell(); };
$('#avatarBtn').onclick = e => { e.stopPropagation(); pop(`<div class="it">${S.user ? `<b>${esc(S.user.name || S.user.email)}</b><small>${esc(S.user.email)}</small>` : `<b>${S.guest ? 'Guest' : 'Not signed in'}</b><small>${authOn() ? 'Sign in to keep work under your account' : 'Demo access'}</small>`}</div><div class="it"><b>Team BYFORGE</b><small>OptiKernel AI · CODERED'26 · Track 03 (Agnes AI)</small></div><div class="it"><small>${S.mode === 'live' ? 'Live: connected to Agnes ' + esc(S.status?.model) : 'Demo mode: recorded runs'}</small></div><div style="display:flex;gap:8px;margin:4px 8px 8px"><button class="btn sm" data-go="settings">Settings</button>${S.user ? '<button class="btn sm" id="signOutBtn">Sign out</button>' : '<button class="btn sm pri" id="signInBtn">Sign in</button>'}</div>`); };
document.addEventListener('click', e => { if (!e.target.closest('#pop')) $('#pop').hidden = true; else if (e.target.closest('[data-go]')) $('#pop').hidden = true; });

// settings
function renderSettings() {
  const t = document.documentElement.dataset.theme || '';
  $$('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.th === (store.get('theme', null) || '')));
  const v = S.status?.verifier;
  $('#setConn').innerHTML = `<div class="toggle"><div><b>${S.mode === 'live' ? 'Live: calling Agnes AI' : 'Demo mode'}</b><p class="note">${S.status?.agnes ? `Using ${S.status.keySource === 'yours' ? 'your own Agnes key' : "the app owner's Agnes key"}. Model ${esc(S.status.model)}, fallback ${esc(S.status.fallback)}.` : S.status ? 'No Agnes key available for you yet. Add your own key below; demo mode works meanwhile.' : 'Hosted preview: no server, so runs are recorded demos.'}</p></div><button class="btn sm" id="setMode" ${S.status?.agnes ? '' : 'disabled'}>${S.mode === 'live' ? 'Use demo mode' : 'Go live'}</button></div>
    ${S.status ? `<div class="field"><label for="myKey">Your Agnes API key</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input class="in" id="myKey" type="password" autocomplete="off" placeholder="${store.get('agnesKey', '') ? '•••• ' + esc(store.get('agnesKey', '').slice(-4)) + ' saved' : 'Paste your key from apihub.agnes-ai.com'}" style="flex:1;min-width:220px"><button class="btn sm pri" id="myKeySave">Save and test</button><button class="btn sm" id="setGuide">How do I get a key?</button>${store.get('agnesKey', '') ? '<button class="btn sm" id="myKeyDel">Remove</button>' : ''}</div>
      <span class="hint">Your runs and chats then use your own credits. The key is kept in this browser only and sent only to this app's server, which passes it to Agnes and never stores it.</span></div>` : ''}
    <div class="field"><label>Sandbox verifier</label><span class="hint">${v ? (v.ok ? `Ready: numba ${esc(v.numba)}, ${v.torch ? 'torch ' + esc(v.torch) : 'NumPy reference shim'}${v.cuda ? ', CUDA' : ''}` : 'Off: ' + esc(v.reason || '')) : 'Not available in the hosted preview.'}</span></div>
    <div class="field"><label>Database</label><span class="hint">${dbOn() ? `Supabase project ${esc(S.status.db.project)}: kernel registry, run log and chat history are stored there.` : S.status ? `Browser only. ${esc(S.status.db?.reason || '')}. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env, run supabase/schema.sql, restart.` : 'Browser only in the hosted preview.'}</span></div>
    <p class="note">API keys stay on the server. The browser never sees them.</p>`;
  $('#setMode') && ($('#setMode').onclick = () => $('#modePill').click());
  $('#myKeySave') && ($('#myKeySave').onclick = async () => {
    const k = $('#myKey').value.trim();
    $('#myKeySave').disabled = true; $('#myKeySave').textContent = 'Testing…';
    try { await testKey(k); toast('Key works. Live mode now uses your own Agnes credits.'); await detect(); renderSettings(); }
    catch (e) { toast(e.message); $('#myKeySave').disabled = false; $('#myKeySave').textContent = 'Save and test'; }
  });
  $('#setGuide') && ($('#setGuide').onclick = () => showOnb(true));
  $('#myKeyDel') && ($('#myKeyDel').onclick = async () => { try { localStorage.removeItem('optk.agnesKey'); } catch {} toast('Your key was removed from this browser.'); store.set('onbSkip', false); await detect(); renderSettings(); });
  $('#setPipe').innerHTML = STAGES.filter(s => s.id !== 'ingest').map(s => `<div style="display:grid;gap:8px"><b style="font:700 14px var(--head)">${s.name}${s.agnes ? ' <span class="beta">Agnes</span>' : ''}</b>${setting(s.id)}</div>`).join('');
  $$('#cfBackend button', $('#setPipe')).forEach(b => (b.onclick = () => { S.backend = b.dataset.b; save(); renderSettings(); }));
  $$('[data-cf]', $('#setPipe')).forEach(el => (el.onchange = () => { const k = el.dataset.cf; S.cfg[k] = el.type === 'checkbox' ? el.checked : k === 'focus' ? el.value : Number(el.value); save(); toast(`${k} updated`); }));
}
$('#themeSeg').onclick = e => { const b = e.target.closest('button'); if (b) setTheme(b.dataset.th); };
$('#setClearChat').onclick = () => { S.chat = []; store.set('chat', []); if (dbOn()) api('/api/chat', 'POST', { session: SID, clear: true }); toast('Chat cleared'); };
$('#setReset').onclick = () => { S.cfg = { ...DEFAULT_CFG }; save(); renderSettings(); toast('Settings reset'); };

// ---------- login ----------
S.user = null; S.guest = store.get('guest', false);
let authMode = 'login';
const authOn = () => !!S.status?.auth;
function showAuth(on) { $('#auth').hidden = !on; typeof renderDemoBar === 'function' && setTimeout(renderDemoBar); document.body.style.overflow = on ? 'hidden' : ''; if (on) { setAuthMode(authMode); setTimeout(() => $('#authEmail').focus(), 50); } }
function authMsg(text, kind = 'err') { const m = $('#authMsg'); m.hidden = !text; m.className = 'msg ' + kind; m.textContent = text || ''; }
function setAuthMode(m) {
  authMode = m; const reset = m === 'reset';
  $('#authSeg').hidden = reset; $('#emailRow').hidden = reset; $('#authGuest').hidden = reset; $('.auth .or').hidden = reset; $('#authResend').hidden = true;
  if (reset) { $('#authTitle').textContent = 'Set a new password'; $('#authSub').textContent = 'Choose a new password for ' + (S.user?.email || 'your account') + '.'; $('#authSubmit').textContent = 'Save new password'; $('#nameRow').hidden = true; $('#authForgot').hidden = true; $('#authPw').autocomplete = 'new-password'; $('#authPw').value = ''; authMsg(''); return; }
  $$('#authSeg button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  $('#authTitle').textContent = m === 'login' ? 'Welcome back' : 'Create your account';
  $('#authSub').textContent = m === 'login' ? 'Sign in to your OptiKernel workspace.' : 'Start optimizing kernels with Agnes AI.';
  $('#authSubmit').textContent = m === 'login' ? 'Sign in' : 'Create account';
  $('#nameRow').hidden = m === 'login'; $('#authForgot').hidden = m !== 'login';
  $('#authPw').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  authMsg(authOn() ? '' : (S.status ? 'Sign-in is not set up on this server yet (add SUPABASE_URL to .env). You can continue as a guest.' : 'This is the hosted preview: sign-in needs the local server. Continue as a guest to try the app.'), 'info');
}
async function authCall(what, body) {
  const r = await fetch('/api/auth/' + what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ')');
  return j;
}
async function checkAuth() {
  if (!authOn()) return;
  try { const r = await fetch('/api/auth/me'); S.user = (await r.json()).user; } catch { S.user = null; }
}
function renderUser() {
  const u = S.user;
  $('#avatarBtn').textContent = u ? (u.name || u.email || '?').trim()[0].toUpperCase() : S.guest ? 'G' : 'Y';
  $('#avatarBtn').title = u ? u.email : S.guest ? 'Guest' : '';
}
$('#authSeg').onclick = e => { const b = e.target.closest('button'); if (b) setAuthMode(b.dataset.m); };
$('#pwShow').onclick = () => { const i = $('#authPw'); i.type = i.type === 'password' ? 'text' : 'password'; $('#pwShow').textContent = i.type === 'password' ? 'Show' : 'Hide'; };
$('#authForm').onsubmit = async e => {
  e.preventDefault();
  if (!authOn()) { authMsg('Sign-in is not available here. Use "Continue as guest".', 'info'); return; }
  if (authMode === 'reset') {
    const pw = $('#authPw').value; if (pw.length < 6) { authMsg('Password must be at least 6 characters.'); return; }
    try { await authCall('password', { password: pw }); $('#authPw').value = ''; showAuth(false); setAuthMode('login'); renderUser(); toast('Password updated. You are signed in.'); maybeOnb(); }
    catch (err) { authMsg(err.message); }
    return;
  }
  const email = $('#authEmail').value.trim(), password = $('#authPw').value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authMsg('Enter a valid email address.'); $('#authEmail').focus(); return; }
  if (password.length < 6) { authMsg('Password must be at least 6 characters.'); $('#authPw').focus(); return; }
  const btn = $('#authSubmit'); btn.disabled = true; const label = btn.textContent; btn.textContent = authMode === 'login' ? 'Signing in…' : 'Creating account…'; authMsg('');
  try {
    const j = await authCall(authMode, { email, password, name: $('#authName').value.trim() || undefined, redirect: location.origin });
    if (j.confirm) { setAuthMode('login'); authMsg('Check your inbox and click the confirmation link, then sign in here. Use the newest email if you got more than one.', 'ok'); $('#authResend').hidden = false; }
    else { S.user = j.user; S.guest = false; store.set('guest', false); $('#authPw').value = ''; showAuth(false); renderUser(); toast('Signed in as ' + (j.user?.email || '')); await detect(); refresh(); maybeOnb(); }
  } catch (err) {
    if (/not confirmed/i.test(err.message)) { authMsg('Your email is not confirmed yet. Click the link in the confirmation email, or send a new one.'); $('#authResend').hidden = false; }
    else authMsg(/invalid login/i.test(err.message) ? 'Wrong email or password.' : err.message);
  }
  btn.disabled = false; btn.textContent = label;
};
$('#authForgot').onclick = async () => {
  if (!authOn()) { authMsg('Password reset needs the local server.', 'info'); return; }
  const email = $('#authEmail').value.trim();
  if (!email) { authMsg('Type your email above, then press Forgot password.'); $('#authEmail').focus(); return; }
  try { await authCall('recover', { email, redirect: location.origin }); authMsg('If that email has an account, a reset link is on its way.', 'ok'); } catch (err) { authMsg(err.message); }
};
$('#authGuest').onclick = () => { S.guest = true; store.set('guest', true); showAuth(false); renderUser(); toast('Guest mode: everything works, nothing is tied to an account.'); };
$('#authTheme').onclick = () => { setTheme(curTheme() === 'dark' ? 'light' : 'dark'); $('#authTheme use').setAttribute('href', curTheme() === 'dark' ? '#i-sun' : '#i-moon'); };
$('#authTheme use').setAttribute('href', curTheme() === 'dark' ? '#i-sun' : '#i-moon');
async function signOut() {
  if (S.user && authOn()) await authCall('logout').catch(() => {});
  S.user = null; S.guest = false; store.set('guest', false); renderUser(); $('#pop').hidden = true; showAuth(true);
}
document.addEventListener('click', e => { if (e.target.closest('#signOutBtn')) signOut(); if (e.target.closest('#signInBtn')) { $('#pop').hidden = true; showAuth(true); } });
// Email links come back as #access_token=…&type=signup|recovery, or #error=…&error_code=otp_expired.
function readAuthHash() {
  const raw = (location.hash.startsWith('#') ? location.hash.slice(1) : '') + '&' + location.search.slice(1);
  const p = new URLSearchParams(raw);
  if (!p.get('access_token') && !p.get('error') && !p.get('error_code')) return null;
  const out = Object.fromEntries(p); history.replaceState(null, '', location.pathname + '#dashboard'); return out;
}
$('#authResend').onclick = async () => {
  const email = $('#authEmail').value.trim();
  if (!email) { authMsg('Type your email above, then press Resend.'); $('#authEmail').focus(); return; }
  try { await authCall('resend', { email, redirect: location.origin }); authMsg('A new confirmation link is on its way. Click the newest one.', 'ok'); }
  catch (err) { authMsg(/rate|seconds/i.test(err.message) ? 'Please wait a minute before asking for another email.' : err.message); }
};
async function handleAuthHash(h) {
  if (h.error || h.error_code) {
    const expired = /expired|invalid/i.test((h.error_code || '') + (h.error_description || ''));
    showAuth(true); setAuthMode('login');
    authMsg(expired ? 'That email link has expired or was already used. Type your email and press "Resend confirmation email" for a fresh one. If you were resetting your password, press "Forgot password?" instead.' : 'That email link did not work: ' + (h.error_description || h.error).replace(/\+/g, ' '));
    $('#authResend').hidden = false; return true;
  }
  try {
    const j = await authCall('session', { access_token: h.access_token, refresh_token: h.refresh_token, expires_in: h.expires_in });
    S.user = j.user; S.guest = false; store.set('guest', false); await detect();
    if (h.type === 'recovery') { showAuth(true); setAuthMode('reset'); return true; }
    toast(h.type === 'signup' ? 'Email confirmed. You are signed in.' : 'Signed in as ' + (j.user?.email || ''));
  } catch (err) { showAuth(true); setAuthMode('login'); authMsg('That link could not sign you in (' + err.message + '). Try signing in, or ask for a new link.'); $('#authResend').hidden = false; return true; }
  return false;
}
async function initAuth() { if (AUTH_HASH && authOn() && await handleAuthHash(AUTH_HASH)) { renderUser(); return; } await checkAuth(); if (S.user) await detect(); renderUser(); if (!S.user && !S.guest) showAuth(true); else maybeOnb(); }
// ---------- Connect Agnes AI (onboarding for people without live access) ----------
const needsKey = () => !S.status?.agnes;
function maybeOnb() { if (S.status && needsKey() && !store.get('onbSkip', false)) showOnb(true); renderDemoBar(); }
function showOnb(on) {
  $('#onb').hidden = !on; if (!on) { renderDemoBar(); return; }
  $('#onbRes').hidden = true; $('#onbGo').hidden = true; $('#onbSkip').hidden = false; $('#onbKey').value = '';
  $('#onbTest').disabled = false; $('#onbTest').textContent = 'Test connection';
  if (!S.status) onbRes('info', 'This hosted preview has no server, so it can only run demos. Run the app locally to connect a key.');
  setTimeout(() => $('#onbKey').focus(), 60);
}
function onbRes(kind, text) { const r = $('#onbRes'); r.className = 'onres ' + kind; r.hidden = false; r.innerHTML = (kind === 'ok' ? '<svg><use href="#i-okc"/></svg>' : '') + '<span>' + esc(text) + '</span>'; }
function renderDemoBar() {
  const show = S.mode === 'demo' && needsKey() && $('#auth').hidden && $('#onb').hidden && !sessionStorage.getItem('optk.demoBarHidden');
  $('#demoBar').hidden = !show;
}
$('#onbShow').onclick = () => { const i = $('#onbKey'); i.type = i.type === 'password' ? 'text' : 'password'; $('#onbShow').textContent = i.type === 'password' ? 'Show' : 'Hide'; };
$('#onbForm').onsubmit = async e => {
  e.preventDefault(); const k = $('#onbKey').value.trim();
  if (!k) { onbRes('err', 'Paste your key first.'); $('#onbKey').focus(); return; }
  const b = $('#onbTest'); b.disabled = true; b.textContent = 'Testing…'; onbRes('info', 'Calling Agnes AI with your key…');
  try {
    await testKey(k); await detect();
    onbRes('ok', `Connected to ${S.status?.model || 'Agnes AI'}. Live mode is on and uses your own Agnes credits.`);
    b.textContent = 'Connected'; $('#onbGo').hidden = false; $('#onbSkip').hidden = true; store.set('onbSkip', false);
    if (S.view === 'settings') renderSettings();
  } catch (err) { onbRes('err', err.message); b.disabled = false; b.textContent = 'Test connection'; }
};
$('#onbGo').onclick = () => { showOnb(false); toast('Live mode: pipeline and assistant call Agnes AI.'); };
$('#onbSkip').onclick = () => { store.set('onbSkip', true); showOnb(false); toast('Demo mode: recorded runs. Connect Agnes any time from the banner or Settings.'); };
$('#onb').onclick = e => { if (e.target.id === 'onb') $('#onbSkip').click(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#onb').hidden) $('#onbSkip').click(); });
$('#demoConnect').onclick = () => showOnb(true);
$('#demoHide').onclick = () => { sessionStorage.setItem('optk.demoBarHidden', '1'); renderDemoBar(); };

const ro = new ResizeObserver(() => { if (S.view === 'dashboard') { drawTrend(); drawPerf(S.run?.verify?.ok ? S.run.verify : null); } if (S.view === 'workflow') { fitCanvas(); } if (S.view === 'analytics') { drawDelta(filtered()); drawTokens(filtered()); } });
ro.observe(document.body);

const AUTH_HASH = readAuthHash();
route();
detect().then(initAuth).then(loadFromDb).then(refresh);
