create table settings (
  key text primary key,
  value text not null
);

create table threads (
  ticket text primary key default substr(replace(gen_random_uuid()::text, '-', ''), 1, 22),
  state text not null default 'queued' check (state in ('queued', 'weaving', 'woven', 'failed')),
  caption text not null,
  scene text not null,
  seq integer unique,
  hidden boolean not null default false,
  seed_key text,
  message text,
  created_at timestamptz not null default now(),
  woven_at timestamptz
);

create unique index threads_seed_key on threads (seed_key) where seed_key is not null and state <> 'failed';

create table visits (
  day date not null,
  visitor text not null,
  ticket text not null,
  primary key (day, visitor)
);

create table salts (
  day date primary key,
  salt text not null
);

create table counters (
  day date not null,
  name text not null,
  n integer not null default 0,
  primary key (day, name)
);
