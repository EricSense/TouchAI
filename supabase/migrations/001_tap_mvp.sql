-- TouchAI TAP MVP schema.
-- Portable PostgreSQL. On Supabase, apply this in the SQL editor or with the Supabase CLI.
-- profiles.id is the auth subject. It is not a foreign key to auth.users so the same
-- migration can run on local PostgreSQL and on Supabase.

create extension if not exists pgcrypto;

create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists profiles (
  id uuid primary key,
  email text not null unique,
  display_name text not null,
  password_hash text,
  created_at timestamptz not null default now()
);

create table if not exists memberships (
  organization_id uuid not null references organizations (id),
  user_id uuid not null references profiles (id),
  role text not null check (role in ('viewer', 'operator', 'approver', 'admin')),
  primary key (organization_id, user_id)
);

create table if not exists actors (
  id text primary key,
  organization_id uuid not null references organizations (id),
  name text not null,
  organization_name text not null
);

create table if not exists actor_grants (
  actor_id text not null references actors (id),
  user_id uuid not null references profiles (id),
  primary key (actor_id, user_id)
);

create table if not exists actor_scopes (
  actor_id text not null references actors (id),
  action_name text not null,
  primary key (actor_id, action_name)
);

create table if not exists actor_devices (
  actor_id text not null references actors (id),
  device_id text not null,
  primary key (actor_id, device_id)
);

create table if not exists devices (
  id text primary key,
  organization_id uuid not null references organizations (id),
  name text not null,
  manufacturer text not null,
  dialect text not null,
  cell text not null,
  kind text not null check (kind in ('arm', 'gantry'))
);

create table if not exists device_capabilities (
  device_id text not null references devices (id),
  action_name text not null,
  summary text not null,
  primary key (device_id, action_name)
);

create table if not exists device_states (
  device_id text primary key references devices (id),
  object_id text not null,
  object_zone text not null,
  object_x double precision not null,
  object_y double precision not null,
  held boolean not null,
  effector_x double precision not null,
  effector_y double precision not null,
  gripper text not null,
  estop boolean not null,
  ready boolean not null,
  updated_at timestamptz not null default now()
);

create table if not exists gateway_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations (id),
  user_id uuid not null references profiles (id),
  current_action_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists tap_actions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references gateway_sessions (id),
  requested_by uuid not null references profiles (id),
  trace_id text not null,
  action_key text,
  idempotency_key text not null,
  model_id text not null,
  actor_id text not null references actors (id),
  device_id text not null references devices (id),
  intent text not null,
  proposal jsonb,
  state text not null,
  approval text not null,
  fault text not null default 'none',
  decision jsonb,
  frames jsonb not null default '[]'::jsonb,
  cursor integer not null default -1,
  execution_complete boolean not null default false,
  replayed boolean not null default false,
  sensors jsonb,
  verification jsonb,
  controller_claim text,
  baseline_zone text not null,
  error text,
  audit jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, idempotency_key)
);

alter table gateway_sessions
  drop constraint if exists gateway_sessions_current_action_id_fkey;

alter table gateway_sessions
  add constraint gateway_sessions_current_action_id_fkey
  foreign key (current_action_id) references tap_actions (id);

create table if not exists policy_decisions (
  action_id uuid primary key references tap_actions (id),
  effect text not null,
  code text not null,
  summary text not null,
  checks jsonb not null
);

create table if not exists approvals (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references tap_actions (id),
  decided_by uuid not null references profiles (id),
  decision text not null check (decision in ('approved', 'rejected')),
  decided_at timestamptz not null default now()
);

create table if not exists execution_steps (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references tap_actions (id),
  step_index integer not null,
  dialect text not null,
  command text not null,
  payload jsonb not null,
  controller_claim text not null,
  frame jsonb not null,
  created_at timestamptz not null default now(),
  unique (action_id, step_index)
);

create table if not exists sensor_readings (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references tap_actions (id),
  available boolean not null,
  reading jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists verifications (
  action_id uuid primary key references tap_actions (id),
  outcome text not null check (outcome in ('verified', 'failed', 'unknown')),
  expected jsonb not null,
  observed jsonb not null,
  evidence jsonb not null
);

create table if not exists audit_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references organizations (id),
  session_id uuid references gateway_sessions (id),
  action_id uuid references tap_actions (id),
  user_id uuid references profiles (id),
  actor_id text,
  state text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists idempotency_keys (
  organization_id uuid not null references organizations (id),
  key text not null,
  action_id uuid not null references tap_actions (id),
  primary key (organization_id, key)
);

create index if not exists audit_events_session_idx on audit_events (session_id, id);
create index if not exists tap_actions_session_idx on tap_actions (session_id, created_at desc);
create index if not exists gateway_sessions_user_idx on gateway_sessions (user_id, updated_at desc);

create or replace function forbid_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_events is append-only';
end;
$$;

drop trigger if exists audit_events_immutable on audit_events;
create trigger audit_events_immutable
before update or delete on audit_events
for each row execute function forbid_audit_mutation();

alter table organizations enable row level security;
alter table profiles enable row level security;
alter table memberships enable row level security;
alter table actors enable row level security;
alter table actor_grants enable row level security;
alter table actor_scopes enable row level security;
alter table actor_devices enable row level security;
alter table devices enable row level security;
alter table device_capabilities enable row level security;
alter table device_states enable row level security;
alter table gateway_sessions enable row level security;
alter table tap_actions enable row level security;
alter table policy_decisions enable row level security;
alter table approvals enable row level security;
alter table execution_steps enable row level security;
alter table sensor_readings enable row level security;
alter table verifications enable row level security;
alter table audit_events enable row level security;
alter table idempotency_keys enable row level security;
