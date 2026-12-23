-- Dart-Schützen Gomaringen – Datenbank (Supabase / Postgres)
-- Alle Tabellen liegen im Schema "app", das NICHT über die API erreichbar ist.
-- Zugriff nur über die Funktionen in 02_functions.sql; diese prüfen die Rechte.

create schema if not exists app;
revoke all on schema app from public, anon, authenticated;

create table app.settings (
  id boolean primary key default true check (id),
  club_name text not null default 'Dart-Schützen Gomaringen',
  home_location text not null default 'Altes Rathaus, Rathausstr. 4, 72810 Gomaringen',
  brettle_public boolean not null default true,
  absence_weeks int not null default 3 check (absence_weeks between 1 and 26),
  match_time time not null default '20:00',
  match_deadline_days int not null default 1 check (match_deadline_days between 0 and 14),
  match_deadline_time time not null default '10:00',
  impressum text not null default ''
);
insert into app.settings default values;

create table app.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  league text not null default '',
  league_url text not null default '',
  league_table jsonb not null default '[]',  -- Tabelle vom DVOS
  synced_at timestamptz,
  sort int not null default 0
);

create table app.members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  display_name text not null check (length(display_name) between 1 and 40),
  full_name text not null default '',
  email text unique,
  active boolean not null default true,
  must_change_password boolean not null default false,
  calendar_token uuid not null unique default gen_random_uuid(),
  invited_at timestamptz,
  recovery_at timestamptz,
  push_off text[] not null default '{}',   -- abgeschaltete Arten von Nachrichten
  created_at timestamptz not null default now()
);

-- Selbst registrierte Konten. Ohne user_id: E-Mail noch nicht bestätigt. Mit user_id: wartet auf Freischaltung.
create table app.registrations (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null check (length(name) between 1 and 40),
  token uuid not null default gen_random_uuid(),
  sent_at timestamptz not null,
  sends int not null default 1,
  user_id uuid unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table app.member_teams (
  member_id uuid references app.members on delete cascade,
  team_id uuid references app.teams on delete cascade,
  primary key (member_id, team_id)
);

-- Beim Verband gemeldete Spieler (unabhängig davon, ob sie schon ein Konto haben)
create table app.roster (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references app.teams on delete cascade,
  name text not null,
  member_id uuid references app.members on delete set null,
  unique (team_id, name)
);

create table app.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  permissions text[] not null default '{}',
  team_scoped boolean not null default false,
  system boolean not null default false,
  sort int not null default 100
);

create table app.member_roles (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references app.members on delete cascade,
  role_id uuid not null references app.roles on delete cascade,
  team_id uuid references app.teams on delete cascade,
  unique nulls not distinct (member_id, role_id, team_id)
);

create table app.series (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('training','versammlung','sonstiges')),
  title text not null,
  team_id uuid references app.teams on delete cascade,
  weekday int not null check (weekday between 1 and 7),
  interval_weeks int not null default 1 check (interval_weeks between 1 and 8),
  start_time time not null,
  end_time time not null,
  location text not null default '',
  note text not null default '',
  from_date date not null,
  until_date date,
  deadline_days int not null default 0 check (deadline_days between 0 and 30),
  deadline_time time,
  skip_home_match boolean not null default false,
  active boolean not null default true
);

create table app.events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('training','spiel','turnier','versammlung','sonstiges')),
  title text not null,
  team_id uuid references app.teams on delete cascade,
  series_id uuid references app.series on delete set null,
  series_date date,
  detached boolean not null default false,
  occurs_on date not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  deadline timestamptz,
  location text not null default '',
  note text not null default '',
  opponent text,
  home boolean,
  result text,
  cancelled boolean not null default false,
  external_key text,
  external_date date,
  reminded_at timestamptz,
  attendance_closed_at timestamptz,
  unique (series_id, series_date),
  unique (team_id, external_key),
  check (ends_at > starts_at)
);
create index on app.events (occurs_on);

create table app.signups (
  event_id uuid references app.events on delete cascade,
  member_id uuid references app.members on delete cascade,
  status text check (status in ('ja','nein','vielleicht')),
  comment text not null default '',
  present boolean,
  updated_at timestamptz not null default now(),
  primary key (event_id, member_id)
);

create table app.lineup (
  event_id uuid references app.events on delete cascade,
  member_id uuid references app.members on delete cascade,
  primary key (event_id, member_id)
);

-- Brettle ---------------------------------------------------------------
create table app.board (
  member_id uuid primary key references app.members on delete cascade,
  slot int not null check (slot between 1 and 60),
  since date not null default current_date,
  dropped_on date,
  constraint board_slot_unique unique (slot) deferrable initially deferred
);

create table app.challenges (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('regulaer','revanche','nachhol')),
  challenger uuid not null references app.members on delete cascade,
  opponent uuid not null references app.members on delete cascade,
  day date not null,
  created_at timestamptz not null,
  status text not null default 'offen'
    check (status in ('offen','angenommen','ergebnis','gespielt','abgelehnt','gelb','zurueckgezogen','verfallen')),
  legs_c int, legs_o int,
  walkover boolean not null default false,
  winner uuid references app.members on delete cascade,
  reported_by uuid references app.members on delete set null,
  finished_day date,
  finished_at timestamptz,
  note text not null default '',
  check (challenger <> opponent)
);
create index on app.challenges (status);

create table app.yellows (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references app.members on delete cascade,
  by_member uuid not null references app.members on delete cascade,
  challenge_id uuid references app.challenges on delete set null,
  day date not null,
  resolved_at timestamptz
);
create unique index yellow_one_active on app.yellows (member_id) where resolved_at is null;

create table app.board_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  text text not null
);

-- Push-Nachrichten: angemeldete Geräte und Warteschlange
create table app.push_subs (
  endpoint text primary key,
  member_id uuid not null references app.members on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create table app.push_queue (
  id bigint generated always as identity primary key,
  member_id uuid not null references app.members on delete cascade,
  title text not null, body text not null, url text not null,
  created_at timestamptz not null default now()
);

create table app.venues (
  prefix text primary key,   -- Anfang des Gegnernamens
  location text not null
);

-- Zusätzliche Absicherung, falls das Schema je freigegeben würde
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
end $$;

-- Terminübersicht: Training mit "entfällt bei Heimspiel" verschwindet automatisch
create view app.v_events as
select e.* from app.events e
where not exists (
  select 1 from app.series s
  join app.events m on m.occurs_on = e.occurs_on
  where s.id = e.series_id and s.skip_home_match
    and m.kind = 'spiel' and m.home and not m.cancelled
);
