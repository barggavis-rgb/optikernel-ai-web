# OptiKernel AI (web app)

**Write like Python. Run like CUDA. Verified in seconds.**
CODERED'26 · Track 03 (Agnes AI) · Open Challenge 01

Paste a slow PyTorch op. Agnes AI analyzes it, writes a fused Numba (CPU) or Triton (GPU)
kernel, and a sandbox proves the kernel matches the original to `atol 1e-5` before you
approve and export it. Failures go back to Agnes (up to 3 self-correction tries); nothing
unverified is exported as verified.

## Screens

| # | Screen | What it does |
|---|---|---|
| 1 | Dashboard | Hero, KPI cards, inline workbench (Run All), results + performance chart, AI Assistant panel, Quick Access, pipeline bar |
| 2 | Code Workbench | Editor with Python highlighting, Optimize (Ctrl/Cmd+Enter), Kernel / Diff / Explanation / Verify report tabs, Approve and export |
| 3 | Workflow Builder | Live node graph: Ingest → Analyze → Synthesize → Verify → Self-correct ↺ → Explain → Approve. Drag nodes, click to configure (backend, fastmath, atol, retries, explain, auto-approve) |
| 4 | AI Assistant | Chat with Agnes (streaming), aware of the current op, kernel and verification result |
| 5 | Analytics | Kernel registry: best speedup per op, max delta vs the gate, token cost; search, filter; export CSV / JSON / Markdown report / `.py` module |

Also: History and Settings pages, search (Ctrl+K), notifications, and a light/dark theme toggle.

All tabs link to each other (Workbench → Workflow, any kernel → Ask Agnes, history row → Workbench).

## Run it

Needs Node 18+ (no npm install, zero dependencies).

```bash
cp .env.example .env        # put your key in AGNES_API_KEY (leave empty for demo mode)
node server.js              # → http://localhost:5173
```

For real verification, give the server a Python with NumPy and Numba:

```bash
python3 -m venv .venv && .venv/bin/pip install numpy numba   # torch optional
PYTHON=.venv/bin/python node server.js
```

- Without `torch`, the reference op runs on a small NumPy stand-in for common torch calls.
- Triton kernels need a CUDA GPU (with `torch` + `triton`) to verify; otherwise they are marked unverified.

## Supabase backend

The kernel registry (approved kernels), a log of every pipeline run, and assistant chat
history are stored in Supabase when it is configured. Without it, the app keeps them in the
browser's localStorage.

1. Create a Supabase project (Free plan is fine).
2. In the SQL editor, run `supabase/schema.sql` (tables `kernels`, `runs`, `chat_messages`,
   row level security on, no public policies).
3. In `.env` set `SUPABASE_URL` (Project URL) and `SUPABASE_SERVICE_ROLE_KEY`
   (service_role or `sb_secret_...` key). Restart `node server.js`; it prints `Database: Supabase (...)`.

The key stays on the server: the browser only calls `/api/kernels`, `/api/runs` and `/api/chat`.
On first start with an empty table the server stores the sample history (flagged `sample`,
removable from Analytics → Clear history → Remove only sample history).

## Sign-in and whose Agnes credits are used

- The first screen is a login page (Supabase Auth, email + password) with **Continue as guest (demo)**, so a demo is never blocked. Sign-in works once `SUPABASE_URL` and the service key are in `.env`. The session is kept in an httpOnly cookie; no Supabase key reaches the browser.
- **Email links (confirm sign-up, reset password)** go back to whatever address the person used (your cloudflared link or localhost). Supabase only allows addresses you list: in Supabase go to **Authentication > URL Configuration**, set **Site URL** to `http://localhost:5173`, and add these **Redirect URLs**: `http://localhost:5173/**` and `https://*.trycloudflare.com/**` (or your fixed tunnel domain). Expired or reused links show a friendly message with a **Resend confirmation email** button.
- If Supabase has "Confirm email" turned on (Authentication > Sign In / Providers > Email), new accounts get a confirmation mail first. Turn it off for the hackathon demo if you want instant sign-up.
- **Agnes credits.** Your `AGNES_API_KEY` is used only for requests from this laptop (localhost) and for signed-in emails listed in `AGNES_OWNER_EMAILS`. Everyone else on your public link sees Demo mode until they paste their own Agnes key in **Settings > Your Agnes API key** (kept in their browser, passed through to Agnes, never stored on the server). After signing in, anyone without access sees a **Connect Agnes AI** step (open the Agnes platform, go to API Keys, create and copy a key, paste it, then Test connection), or can skip to Demo mode. A Demo mode banner reopens it any time. Set `AGNES_SHARE_KEY=signed-in` or `everyone` to share your key more widely.

## Modes

- **Live**: `AGNES_API_KEY` set. Pipeline stages and chat call Agnes (`agnes-2.5-flash`,
  fallback `agnes-2.0-flash`, 429 backoff with jitter). The key never reaches the browser.
- **Demo**: no key, or the pill in the top bar switched to Demo. Replays recorded runs of the
  four samples, so the demo works offline or if the API is rate-limited on stage.
  The Numba sample figures were measured with `verify/verify.py` on a 4-core CPU against the
  NumPy reference; the Triton `rms_norm` figures are sample numbers (no GPU was available).

## Layout

```
server.js           Node server: static files, /api/status, /api/agnes (proxy), /api/verify,
                    /api/kernels, /api/runs, /api/chat (Supabase)
supabase/schema.sql Tables + row level security
verify/verify.py    Sandbox: parity on stress shapes (np.allclose), then best-of-N profiling
public/index.html   The whole app (built from src/ by ./build.sh)
src/                head.html (styles), body.html (markup), data.js (samples), app.js (logic)
```

Edit files in `src/`, then run `./build.sh`.

## Demo script (2 minutes)

1. Dashboard: point at the latest verified kernel readout.
2. Click **custom_gelu** → Workbench → **Watch in Workflow**.
3. Watch attempt 1 fail in the sandbox (Numba can't call `torch.tanh`), Self-correct send the
   traceback to Agnes, attempt 2 pass with max |Δ| 4.8e-7.
4. Back in the Workbench: **Diff** and **Verify report** tabs, then **Approve and export**.
5. **Ask Agnes** → "Make it a GPU kernel".
6. Analytics: the gate chart and exports.
