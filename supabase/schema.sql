-- OptiKernel AI: Supabase schema.
-- Run once in the Supabase SQL editor (or: supabase db push).
-- The Node server talks to these tables with the service role key, which stays
-- server-side. Row level security is ON with no public policies, so the
-- anon key in a browser can read or write nothing.

create table if not exists public.kernels (
  id           text primary key,
  name         text not null,
  backend      text not null check (backend in ('numba', 'triton')),
  status       text not null check (status in ('verified', 'rejected', 'unverified')),
  speedup      double precision,
  max_delta    double precision,
  attempts     integer not null default 1,
  tokens       integer not null default 0,
  baseline_ms  double precision,
  kernel_ms    double precision,
  mode         text not null default 'live',      -- live | demo | sample
  sample       boolean not null default false,    -- seeded sample history
  code         text,                              -- original PyTorch op
  kernel       text,                              -- generated kernel module
  entry        text,                              -- kernel entry function
  explain      text,                              -- Agnes explanation (markdown)
  created_at   timestamptz not null default now()
);
create index if not exists kernels_created_at_idx on public.kernels (created_at);
create index if not exists kernels_name_idx on public.kernels (name);

create table if not exists public.runs (
  id          text primary key,
  name        text not null,
  backend     text not null,
  mode        text not null,
  status      text not null,          -- awaiting | verified | rejected | unverified | error
  config      jsonb,                  -- atol, retries, fastmath, ...
  analysis    jsonb,                  -- Agnes analysis
  verify      jsonb,                  -- sandbox report of the last attempt
  attempts    jsonb,                  -- [{entry, notes, result}] (kernel text omitted)
  events      jsonb,                  -- pipeline timeline
  tokens      integer not null default 0,
  code        text,
  kernel      text,
  started_at  timestamptz,
  ended_at    timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists runs_created_at_idx on public.runs (created_at desc);

create table if not exists public.chat_messages (
  id          bigint generated always as identity primary key,
  session_id  text not null,           -- one per browser
  role        text not null check (role in ('user', 'assistant')),
  content     text not null,
  model       text,
  created_at  timestamptz not null default now()
);
create index if not exists chat_session_idx on public.chat_messages (session_id, id);

alter table public.kernels enable row level security;
alter table public.runs enable row level security;
alter table public.chat_messages enable row level security;
-- No policies on purpose: only the service role (the server) has access.
