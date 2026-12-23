-- ======================================================================
-- Hilfsfunktionen (Schema app, nicht über die API aufrufbar)
-- ======================================================================
create or replace function app.clock() returns timestamptz language sql stable
as $$ select now() $$;

create or replace function app.today() returns date language sql stable
as $$ select (app.clock() at time zone 'Europe/Berlin')::date $$;

-- Ein Vereinsabend endet nach Mitternacht: bis 4 Uhr zählt noch der Vortag
create or replace function app.club_day() returns date language sql stable
as $$ select ((app.clock() at time zone 'Europe/Berlin') - interval '4 hours')::date $$;

create or replace function app.fail(msg text) returns void language plpgsql
as $$ begin raise exception '%', msg using errcode = 'P0001'; end $$;

create or replace function app.all_perms() returns text[] language sql immutable
as $$ select array['members.manage','roles.manage','settings.manage','events.manage',
  'lineup.manage','attendance.manage','roster.manage','brettle.manage'] $$;

create or replace function app.me() returns uuid language sql stable security definer
set search_path = app, pg_temp
as $$ select id from members where user_id = auth.uid() and active $$;

create or replace function app.need_me() returns uuid language plpgsql stable
set search_path = app, pg_temp as $$
declare m uuid := app.me(); begin
  if m is null then perform app.fail('Bitte melde dich an.'); end if;
  return m;
end $$;

-- Recht vorhanden? Rollen ohne Mannschaft gelten überall, sonst nur für diese Mannschaft.
create or replace function app.has(p_member uuid, p_perm text, p_team uuid default null) returns boolean
language sql stable set search_path = app, pg_temp as $$
  select exists (
    select 1 from member_roles mr join roles r on r.id = mr.role_id
    where mr.member_id = p_member
      and ('*' = any(r.permissions) or p_perm = any(r.permissions))
      and (mr.team_id is null or mr.team_id = p_team))
$$;

create or replace function app.need(p_perm text, p_team uuid default null) returns uuid
language plpgsql stable set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); begin
  if not app.has(m, p_perm, p_team) then perform app.fail('Dafür fehlt dir die Berechtigung.'); end if;
  return m;
end $$;

-- Wer Mitglieder verwaltet, darf keine höher Berechtigten übernehmen
create or replace function app.need_over(p_target uuid) returns uuid
language plpgsql stable set search_path = app, pg_temp as $$
declare m uuid := app.need('members.manage'); begin
  if (app.has(p_target, '*') and not app.has(m, '*'))
     or (app.has(p_target, 'roles.manage') and not app.has(m, 'roles.manage')) then
    perform app.fail('Dieses Mitglied hat höhere Rechte als du.');
  end if;
  return m;
end $$;

create or replace function app.nm(p uuid) returns text language sql stable
set search_path = app, pg_temp as $$ select display_name from members where id = p $$;

create or replace function app.log(t text) returns void language sql
set search_path = app, pg_temp as $$ insert into board_log(at, text) values (app.clock(), t) $$;

create or replace function app.berlin(d date, t time) returns timestamptz language sql immutable
as $$ select (d + t) at time zone 'Europe/Berlin' $$;

-- ----------------------------------------------------------------------
-- Termine
-- ----------------------------------------------------------------------
create or replace function app.series_match(s app.series, d date) returns boolean language sql immutable as $$
  select extract(isodow from d) = s.weekday and d >= s.from_date
    and (s.until_date is null or d <= s.until_date)
    and ((date_trunc('week', d::timestamp)::date - date_trunc('week', s.from_date::timestamp)::date) / 7) % s.interval_weeks = 0
$$;

create or replace function app.ensure_events() returns void language sql
set search_path = app, pg_temp as $$
  insert into events (kind, title, team_id, series_id, series_date, occurs_on, starts_at, ends_at, deadline, location, note)
  select s.kind, s.title, s.team_id, s.id, d, d, app.berlin(d, s.start_time),
    app.berlin(d + case when s.end_time <= s.start_time then 1 else 0 end, s.end_time),
    case when s.deadline_time is not null then app.berlin(d - s.deadline_days, s.deadline_time) end,
    s.location, s.note
  from series s
  cross join lateral (select x::date d from generate_series(greatest(s.from_date, app.today())::timestamp,
      least(coalesce(s.until_date, 'infinity'::date), app.today() + 182)::timestamp, interval '1 day') x) g
  where s.active and app.series_match(s, d)
  on conflict (series_id, series_date) do nothing
$$;

-- ----------------------------------------------------------------------
-- Push-Nachrichten
-- ----------------------------------------------------------------------
create or replace function app.de(t timestamptz) returns text language sql stable as $$
  select (array['Mo','Di','Mi','Do','Fr','Sa','So'])[extract(isodow from t at time zone 'Europe/Berlin')::int]
    || to_char(t at time zone 'Europe/Berlin', ', DD.MM., HH24:MI') || ' Uhr' $$;

-- Turniere ohne bekannte Uhrzeit stehen auf 0 Uhr und gelten als ganztägig
create or replace function app.all_day(p_kind text, t timestamptz) returns boolean language sql stable as $$
  select p_kind = 'turnier' and (t at time zone 'Europe/Berlin')::time = '00:00' $$;
create or replace function app.at(p_kind text, t timestamptz) returns text language sql stable as $$
  select case when app.all_day(p_kind, t) then split_part(app.de(t), ', ', 1) || ', ' || split_part(app.de(t), ', ', 2) else app.de(t) end $$;

-- Arten: forderung, aufstellung, aenderung, erinnerung, registrierung. Wer selbst handelt, bekommt keine Nachricht.
create or replace function app.notify(p_member uuid, p_kind text, p_title text, p_body text, p_url text) returns void language sql
set search_path = app, pg_temp as $$
  insert into push_queue(member_id, title, body, url, created_at)
  select m.id, p_title, p_body, p_url, app.clock() from members m
  where m.id = p_member and m.active and not (p_kind = any(m.push_off)) and m.id is distinct from app.me()
    and exists (select 1 from push_subs s where s.member_id = m.id)
$$;

create or replace function app.concerned(p_event uuid) returns setof uuid language sql stable
set search_path = app, pg_temp as $$
  select m.id from members m join events e on e.id = p_event
  where m.active and (e.team_id is null
    or exists (select 1 from member_teams t where t.member_id = m.id and t.team_id = e.team_id)
    or exists (select 1 from lineup l where l.event_id = e.id and l.member_id = m.id)
    or exists (select 1 from signups s where s.event_id = e.id and s.member_id = m.id and s.status = 'ja'))
$$;

create or replace function app.notify_change(p_event uuid, p_what text) returns void language plpgsql
set search_path = app, pg_temp as $$
declare e events; m uuid; begin
  select * into e from events where id = p_event;
  if e.starts_at < app.clock() then return; end if;
  -- Captains erfahren es immer, auch wenn sie selbst nicht spielen
  for m in (select app.concerned(p_event) except select member_id from signups where event_id = p_event and status = 'nein')
      union select member_id from member_roles where team_id = e.team_id loop
    perform app.notify(m, 'aenderung', p_what || ': ' || e.title, app.at(e.kind, e.starts_at) || coalesce(', ' || nullif(e.location, ''), ''), '#/termin/' || e.id);
  end loop;
end $$;

-- Ab 16 Stunden vor Ende der Frist (bei 10 Uhr also am Vorabend um 18 Uhr), einmal pro Termin
create or replace function app.queue_reminders() returns void language plpgsql
set search_path = app, pg_temp as $$
declare e record; m uuid; begin
  for e in select * from v_events where not cancelled and reminded_at is null and deadline > app.clock() and deadline <= app.clock() + interval '16 hours' loop
    update events set reminded_at = app.clock() where id = e.id;
    for m in select app.concerned(e.id) except select member_id from signups where event_id = e.id and status is not null loop
      perform app.notify(m, 'erinnerung', 'Bist du dabei? ' || e.title, rtrim(app.at(e.kind, e.starts_at), '.') || '.' || case when e.kind = 'turnier' and e.external_key is not null then ' Melde dich auch beim DVOS an.' else '' end || ' Bitte antworte bis ' || app.de(e.deadline) || '.', '#/termin/' || e.id);
    end loop;
  end loop;
end $$;

-- ----------------------------------------------------------------------
-- Brettle: Geometrie (§ 1)
-- ----------------------------------------------------------------------
-- Reihen am echten Brett: 1,2,3,4,5,6,5 – danach wird es im Kreis wieder schmaler
create or replace function app.slot_pos(p_slot int, out r int, out x numeric) language plpgsql immutable as $$
declare sizes int[] := array[1,2,3,4,5,6,5,4,3]; n int := p_slot; s int; begin
  r := 1;
  loop
    s := coalesce(sizes[r], 3);
    if n <= s then x := (n - 1) - (s - 1) / 2.0; return; end if;
    n := n - s; r := r + 1;
  end loop;
end $$;

create or replace function app.may_challenge(a int, b int) returns boolean language plpgsql immutable as $$
declare pa record; pb record; begin
  if b >= a then return false; end if;  -- nur nach vorne
  if a <= 3 and b <= 3 then return true; end if;
  select * into pa from app.slot_pos(a); select * into pb from app.slot_pos(b);
  return (pa.r = pb.r and pb.x < pa.x) or (pb.r = pa.r - 1 and pb.x > pa.x);
end $$;

create or replace function app.is_match_day(d date) returns boolean language sql stable
set search_path = app, pg_temp as $$
  select exists (select 1 from v_events where kind = 'spiel' and occurs_on = d and not cancelled) $$;

create or replace function app.training_running(d date) returns boolean language sql stable
set search_path = app, pg_temp as $$
  select exists (select 1 from v_events where kind = 'training' and occurs_on = d and not cancelled
    and starts_at <= app.clock()) $$;

-- Ist diese Forderung erlaubt? reason = null heißt ja.
create or replace function app.check_challenge(c uuid, o uuid, out kind text, out reason text)
language plpgsql stable set search_path = app, pg_temp as $$
declare sc int; so int; last record; y record; begin
  kind := 'regulaer';
  select slot into sc from board where member_id = c;
  select slot into so from board where member_id = o;
  if sc is null then reason := 'Du hängst noch nicht am Brettle.'; return; end if;
  if so is null then reason := 'Hängt nicht am Brettle.'; return; end if;
  if c = o then reason := 'Das bist du selbst.'; return; end if;
  -- gilt auch für die Revanche; das Nachholspiel (§ 6) läuft nicht über diese Prüfung
  if so > sc then reason := 'Hängt hinter dir. Du kannst nur nach vorne fordern (§ 1).'; return; end if;

  select * into last from challenges ch where ch.status = 'gespielt' and ch.finished_day = app.club_day()
    and ((ch.challenger = c and ch.opponent = o) or (ch.challenger = o and ch.opponent = c))
    order by ch.finished_at desc limit 1;
  if found and last.winner = o then kind := 'revanche'; end if;

  if kind = 'regulaer' and not app.may_challenge(sc, so) then
    reason := 'Von deinem Platz aus nicht erlaubt (§ 1).'; return; end if;

  select * into y from yellows where member_id = o and resolved_at is null;
  if found then
    reason := case when y.by_member = c then 'Ihr habt noch ein Nachholspiel offen (§ 6).'
      else 'Hat Gelb – erst ist das Nachholspiel dran (§ 5).' end; return; end if;

  if exists (select 1 from challenges ch where ch.kind <> 'nachhol' and ch.status in ('offen','angenommen','ergebnis')
      and c in (ch.challenger, ch.opponent)) then
    reason := 'Du hast schon eine offene Forderung (§ 2).'; return; end if;
  if exists (select 1 from challenges ch where ch.kind <> 'nachhol' and ch.status in ('offen','angenommen','ergebnis')
      and o in (ch.challenger, ch.opponent)) then
    reason := 'Hat schon eine offene Forderung (§ 2).'; return; end if;
end $$;

-- Darf ohne Gelb abgelehnt werden? Liefert den Grund oder null.
create or replace function app.voluntary(ch app.challenges) returns text
language plpgsql stable set search_path = app, pg_temp as $$
declare lt timestamp := ch.created_at at time zone 'Europe/Berlin'; begin
  if ch.kind = 'nachhol' then return null; end if;
  if ch.kind = 'revanche' then return 'Revanche'; end if;
  if lt::time >= '23:30' or lt::time < '04:00' then return 'nach 23:30 Uhr gefordert'; end if;
  if app.is_match_day(ch.day) then return 'heute ist Spieltag'; end if;
  if not exists (select 1 from v_events where kind = 'training' and occurs_on = ch.day and not cancelled
      and starts_at <= ch.created_at) then return 'außerhalb des Trainings gefordert'; end if;
  if (select count(*) from challenges x where x.status = 'gespielt' and x.finished_day = ch.day
      and not x.walkover and ch.opponent in (x.challenger, x.opponent)) >= 2 then return 'schon zwei Brettlespiele heute'; end if;
  if exists (select 1 from challenges x where x.kind = 'nachhol' and x.status in ('angenommen','ergebnis')
      and x.day = ch.day and ch.opponent in (x.challenger, x.opponent)) then return 'gerade im Pflichtspiel'; end if;
  return null;
end $$;

create or replace function app.board_lock() returns void language sql as $$ select pg_advisory_xact_lock(724001) $$;

create or replace function app.swap(a uuid, b uuid) returns void language plpgsql
set search_path = app, pg_temp as $$
declare sa int; sb int; begin
  select slot into sa from board where member_id = a; select slot into sb from board where member_id = b;
  update board set slot = case when member_id = a then sb else sa end where member_id in (a, b);
end $$;

-- Ans Ende setzen, alle dahinter rücken einen belegten Platz auf
create or replace function app.to_last(p uuid) returns void language plpgsql
set search_path = app, pg_temp as $$
declare free int; r record; begin
  select slot into free from board where member_id = p;
  for r in select member_id, slot from board where slot > free order by slot loop
    update board set slot = free where member_id = r.member_id; free := r.slot;
  end loop;
  update board set slot = free where member_id = p;
end $$;

create or replace function app.finish(p uuid) returns void language plpgsql
set search_path = app, pg_temp as $$
declare ch challenges; sc int; so int; res text; begin
  update challenges set status = 'gespielt', finished_at = app.clock(), finished_day = app.club_day()
    where id = p returning * into ch;
  select slot into sc from board where member_id = ch.challenger;
  select slot into so from board where member_id = ch.opponent;
  res := case when ch.walkover then 'kampflos' else greatest(ch.legs_c, ch.legs_o) || ':' || least(ch.legs_c, ch.legs_o) end;
  res := app.nm(ch.winner) || ' gewinnt ' || res || ' gegen ' ||
    app.nm(case when ch.winner = ch.challenger then ch.opponent else ch.challenger end)
    || case ch.kind when 'revanche' then ' (Revanche)' when 'nachhol' then ' (Nachholspiel)' else '' end;
  if ch.winner = ch.challenger and sc > so then
    perform app.swap(ch.challenger, ch.opponent);
    res := res || ' – Plätze ' || so || ' und ' || sc || ' getauscht';
  end if;
  if ch.kind = 'nachhol' then
    update yellows set resolved_at = app.clock() where member_id = ch.opponent and by_member = ch.challenger and resolved_at is null;
  end if;
  perform app.log(res);
end $$;

-- § 7: N Trainingswochen in Folge gefehlt. Gezählt werden nur abgeschlossene Wochen,
-- in denen die Anwesenheit für jedes Training eingetragen ist.
create or replace function app.check_absence() returns void language plpgsql
set search_path = app, pg_temp as $$
declare b record; wk date; n int; total int; open_n int; here int;
  need int := (select absence_weeks from settings);
  this_week date := date_trunc('week', app.today()::timestamp)::date; begin
  for b in select * from board order by slot loop
    if b.dropped_on is not null and not exists (select 1 from signups s join v_events e on e.id = s.event_id
        where s.member_id = b.member_id and s.present and e.kind = 'training' and e.occurs_on >= b.dropped_on) then continue; end if;
    n := 0; wk := this_week - 7;
    for i in 1..30 loop
      exit when wk < greatest(b.since, coalesce(b.dropped_on, b.since));
      select count(*), count(*) filter (where e.attendance_closed_at is null), count(*) filter (where s.present)
        into total, open_n, here
        from v_events e left join signups s on s.event_id = e.id and s.member_id = b.member_id
        where e.kind = 'training' and e.team_id is null and not e.cancelled and e.occurs_on between wk and wk + 6;
      if total > 0 then
        exit when open_n > 0 or here > 0;
        n := n + 1;
        if n >= need then
          perform app.to_last(b.member_id);
          update board set dropped_on = app.today() where member_id = b.member_id;
          perform app.log(app.nm(b.member_id) || ' fehlte ' || need || ' Wochen in Folge und rutscht auf den letzten Platz');
          exit;
        end if;
      end if;
      wk := wk - 7;
    end loop;
  end loop;
end $$;

create or replace function app.tick() returns void language plpgsql
set search_path = app, pg_temp as $$ begin
  perform app.board_lock();
  perform app.ensure_events();
  update challenges set status = 'verfallen' where status = 'offen' and day < app.club_day();
  perform app.check_absence();
end $$;

-- ======================================================================
-- Öffentliche API (Schema public)
-- ======================================================================
create or replace function public.public_board() returns jsonb language sql stable security definer
set search_path = app, pg_temp as $$
  select jsonb_build_object('club', s.club_name, 'impressum', s.impressum, 'public', s.brettle_public,
    'board', case when s.brettle_public then coalesce((select jsonb_agg(jsonb_build_object('slot', b.slot, 'name', m.display_name,
      'yellow', exists (select 1 from yellows y where y.member_id = b.member_id and y.resolved_at is null)) order by b.slot)
      from board b join members m on m.id = b.member_id), '[]') else '[]' end)
  from settings s
$$;

create or replace function public.app_state() returns jsonb language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.me(); see_mail boolean; from_d date; begin
  if m is null then return jsonb_build_object('me', null, 'waiting', (select jsonb_build_object('name', name, 'email', email) from registrations where user_id = auth.uid())); end if;
  perform app.tick();
  see_mail := app.has(m, 'members.manage');
  from_d := app.today() - 60;
  return jsonb_build_object(
    'now', app.clock(), 'club_day', app.club_day(),
    'me', (select jsonb_build_object('id', id, 'email', email, 'must_change_password', must_change_password,
        'calendar_token', calendar_token, 'push_off', push_off, 'devices', (select count(*) from push_subs where member_id = m)) from members where id = m),
    'perms', (select coalesce(jsonb_agg(jsonb_build_object('p', case when '*' = any(r.permissions) then app.all_perms() || array['*'] else r.permissions end, 'team', mr.team_id)), '[]')
        from member_roles mr join roles r on r.id = mr.role_id where mr.member_id = m),
    'settings', (select to_jsonb(s) - 'id' from settings s),
    'teams', (select coalesce(jsonb_agg(to_jsonb(t) order by t.sort, t.name), '[]') from teams t),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.display_name, 'full_name', x.full_name,
        'active', x.active, 'login', x.user_id is not null, 'pending', x.must_change_password, 'invited_at', x.invited_at,
        'email', case when see_mail then x.email end,
        'teams', (select coalesce(jsonb_agg(team_id), '[]') from member_teams where member_id = x.id),
        'roles', (select coalesce(jsonb_agg(jsonb_build_object('role_id', role_id, 'team_id', team_id)), '[]') from member_roles where member_id = x.id)
        ) order by lower(x.display_name)), '[]') from members x where x.active or see_mail),
    'registrations', case when see_mail then (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'email', g.email) order by g.created_at), '[]') from registrations g where g.user_id is not null) else '[]' end,
    'roles', (select coalesce(jsonb_agg(to_jsonb(r) order by r.sort, r.name), '[]') from roles r),
    'roster', (select coalesce(jsonb_agg(to_jsonb(r) order by r.name), '[]') from roster r),
    'series', (select coalesce(jsonb_agg(to_jsonb(s) order by s.weekday, s.start_time), '[]') from series s where s.active),
    'events', (select coalesce(jsonb_agg(to_jsonb(e) - 'external_key' - 'external_date' - 'reminded_at' || jsonb_build_object(
        'signups', (select coalesce(jsonb_object_agg(s.member_id, jsonb_build_object('s', s.status, 'c', s.comment, 'p', s.present)), '{}') from signups s where s.event_id = e.id),
        'lineup', (select coalesce(jsonb_agg(l.member_id), '[]') from lineup l where l.event_id = e.id)
        ) order by e.starts_at), '[]') from v_events e where e.occurs_on >= from_d or e.kind = 'spiel'),
    'board', (select coalesce(jsonb_agg(jsonb_build_object('slot', b.slot, 'member_id', b.member_id,
        'may', (select may_challenge(me.slot, b.slot) from board me where me.member_id = m),
        'check', case when exists (select 1 from board where member_id = m) then (select to_jsonb(k) from app.check_challenge(m, b.member_id) k) end
        ) order by b.slot), '[]') from board b),
    'yellows', (select coalesce(jsonb_agg(to_jsonb(y) || jsonb_build_object('ready', y.day < app.club_day() and app.training_running(app.club_day()))), '[]') from yellows y where y.resolved_at is null),
    'challenges', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('voluntary', app.voluntary(c)) order by c.created_at desc), '[]')
        from (select * from challenges where status in ('offen','angenommen','ergebnis') or day >= app.today() - 30) c),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'text', l.text) order by l.id desc), '[]') from (select * from board_log order by id desc limit 60) l)
  );
end $$;

-- --- Eigenes Konto ----------------------------------------------------
create or replace function public.password_changed() returns void language sql security definer
set search_path = app, pg_temp as $$ update members set must_change_password = false where id = app.need_me() $$;

create or replace function public.new_calendar_token() returns uuid language sql security definer
set search_path = app, pg_temp as $$ update members set calendar_token = gen_random_uuid() where id = app.need_me() returning calendar_token $$;

-- --- Termine ----------------------------------------------------------
create or replace function public.set_signup(p_event uuid, p_status text, p_comment text default '', p_member uuid default null)
returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); t uuid := coalesce(p_member, m); e v_events; mgr boolean; begin
  select * into e from v_events where id = p_event;
  if not found then perform app.fail('Termin nicht gefunden.'); end if;
  mgr := app.has(m, 'attendance.manage', e.team_id);
  if t <> m and not mgr then perform app.fail('Du kannst nur dich selbst an- oder abmelden.'); end if;
  if e.cancelled then perform app.fail('Der Termin ist abgesagt.'); end if;
  if not mgr and app.clock() > coalesce(e.deadline, e.starts_at) then
    perform app.fail('Die Anmeldefrist ist abgelaufen. Bitte melde dich direkt bei Captain oder Trainer.'); end if;
  if not exists (select 1 from members where id = t and active) then perform app.fail('Mitglied nicht gefunden.'); end if;
  insert into signups(event_id, member_id, status, comment, updated_at) values (p_event, t, p_status, left(coalesce(p_comment,''), 200), app.clock())
    on conflict (event_id, member_id) do update set status = excluded.status, comment = excluded.comment, updated_at = excluded.updated_at;
end $$;

create or replace function public.set_lineup(p_event uuid, p_members uuid[]) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare e events; x uuid; old uuid[]; begin
  select * into e from events where id = p_event;
  if not found or e.kind <> 'spiel' then perform app.fail('Eine Aufstellung gibt es nur für Spiele.'); end if;
  perform app.need('lineup.manage', e.team_id);
  old := array(select member_id from lineup where event_id = p_event);
  delete from lineup where event_id = p_event;
  insert into lineup select p_event, id from members where id = any(p_members) and active;
  if e.starts_at > app.clock() then
    for x in select member_id from lineup where event_id = p_event and member_id <> all(old) loop
      perform app.notify(x, 'aufstellung', 'Du spielst: ' || e.title, app.de(e.starts_at) || coalesce(', ' || nullif(e.location, ''), ''), '#/termin/' || e.id);
    end loop;
    for x in select unnest(old) except select member_id from lineup where event_id = p_event loop
      perform app.notify(x, 'aufstellung', 'Nicht mehr aufgestellt', e.title || ', ' || app.de(e.starts_at), '#/termin/' || e.id);
    end loop;
  end if;
end $$;

create or replace function public.set_attendance(p_event uuid, p_present uuid[]) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare e events; begin
  select * into e from events where id = p_event;
  if not found then perform app.fail('Termin nicht gefunden.'); end if;
  perform app.need('attendance.manage', e.team_id);
  if e.starts_at > app.clock() then perform app.fail('Der Termin hat noch nicht begonnen.'); end if;
  update signups set present = false where event_id = p_event;
  insert into signups(event_id, member_id, present) select p_event, id, true from members where id = any(p_present)
    on conflict (event_id, member_id) do update set present = true;
  update events set attendance_closed_at = app.clock() where id = p_event;
  perform app.tick();
end $$;

create or replace function public.save_event(p jsonb) returns uuid language plpgsql security definer
set search_path = app, pg_temp as $$
declare old events; v uuid := (p->>'id')::uuid; tm uuid := (p->>'team_id')::uuid; k text := p->>'kind';
  st timestamptz := (p->>'starts')::timestamp at time zone 'Europe/Berlin';
  en timestamptz := (p->>'ends')::timestamp at time zone 'Europe/Berlin';
  dl timestamptz := (nullif(p->>'deadline',''))::timestamp at time zone 'Europe/Berlin'; begin
  perform app.need('events.manage', tm);
  if coalesce(trim(p->>'title'), '') = '' then perform app.fail('Bitte gib einen Titel ein.'); end if;
  if st is null or en is null or en <= st then perform app.fail('Das Ende muss nach dem Beginn liegen.'); end if;
  if k = 'spiel' and tm is null then perform app.fail('Bitte wähle eine Mannschaft.'); end if;
  if v is not null then
    select * into old from events where id = v;
    if not found then perform app.fail('Termin nicht gefunden.'); end if;
    perform app.need('events.manage', old.team_id);
    update events set kind = k, title = trim(p->>'title'), team_id = tm, occurs_on = (p->>'starts')::timestamp::date,
      starts_at = st, ends_at = en, deadline = dl, location = coalesce(p->>'location',''), note = coalesce(p->>'note',''),
      opponent = nullif(p->>'opponent',''), home = (p->>'home')::boolean, result = nullif(p->>'result',''),
      cancelled = coalesce((p->>'cancelled')::boolean, false), detached = true,
      reminded_at = case when deadline is distinct from dl then null else reminded_at end where id = v;
    if old.cancelled <> coalesce((p->>'cancelled')::boolean, false) then
      perform app.notify_change(v, case when old.cancelled then 'Findet doch statt' else 'Abgesagt' end);
    elsif old.starts_at <> st and not old.cancelled then perform app.notify_change(v, 'Verlegt'); end if;
  else
    insert into events(kind, title, team_id, occurs_on, starts_at, ends_at, deadline, location, note, opponent, home, result)
    values (k, trim(p->>'title'), tm, (p->>'starts')::timestamp::date, st, en, dl, coalesce(p->>'location',''), coalesce(p->>'note',''),
      nullif(p->>'opponent',''), (p->>'home')::boolean, nullif(p->>'result','')) returning id into v;
  end if;
  return v;
end $$;

create or replace function public.delete_event(p_event uuid) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare e events; begin
  select * into e from events where id = p_event;
  if not found then return; end if;
  perform app.need('events.manage', e.team_id);
  if e.series_id is not null or e.external_key is not null then
    update events set cancelled = true, detached = true where id = p_event;  -- würde sonst neu angelegt
    if not e.cancelled then perform app.notify_change(p_event, 'Abgesagt'); end if;
  else delete from events where id = p_event; end if;
end $$;

create or replace function public.save_series(p jsonb) returns uuid language plpgsql security definer
set search_path = app, pg_temp as $$
declare v uuid := (p->>'id')::uuid; tm uuid := (p->>'team_id')::uuid; s series; begin
  perform app.need('events.manage', tm);
  if coalesce(trim(p->>'title'), '') = '' then perform app.fail('Bitte gib einen Titel ein.'); end if;
  if v is null then
    insert into series(kind, title, team_id, weekday, interval_weeks, start_time, end_time, location, note, from_date, until_date, deadline_days, deadline_time, skip_home_match)
    values (p->>'kind', trim(p->>'title'), tm, (p->>'weekday')::int, coalesce((p->>'interval_weeks')::int, 1), (p->>'start_time')::time, (p->>'end_time')::time,
      coalesce(p->>'location',''), coalesce(p->>'note',''), coalesce(nullif(p->>'from_date','')::date, app.today()), nullif(p->>'until_date','')::date,
      coalesce(nullif(p->>'deadline_days','')::int, 0), nullif(p->>'deadline_time','')::time, coalesce((p->>'skip_home_match')::boolean, false)) returning id into v;
  else
    select * into s from series where id = v;
    if not found then perform app.fail('Serie nicht gefunden.'); end if;
    perform app.need('events.manage', s.team_id);
    update series set kind = p->>'kind', title = trim(p->>'title'), team_id = tm, weekday = (p->>'weekday')::int,
      interval_weeks = coalesce((p->>'interval_weeks')::int, 1), start_time = (p->>'start_time')::time, end_time = (p->>'end_time')::time,
      location = coalesce(p->>'location',''), note = coalesce(p->>'note',''), from_date = coalesce(nullif(p->>'from_date','')::date, from_date),
      until_date = nullif(p->>'until_date','')::date, deadline_days = coalesce(nullif(p->>'deadline_days','')::int, 0),
      deadline_time = nullif(p->>'deadline_time','')::time, skip_home_match = coalesce((p->>'skip_home_match')::boolean, false)
      where id = v returning * into s;
    delete from events where series_id = v and starts_at > app.clock() and not detached and not app.series_match(s, series_date);
    update events set kind = s.kind, title = s.title, team_id = s.team_id, starts_at = app.berlin(series_date, s.start_time),
      ends_at = app.berlin(series_date + case when s.end_time <= s.start_time then 1 else 0 end, s.end_time),
      deadline = case when s.deadline_time is not null then app.berlin(series_date - s.deadline_days, s.deadline_time) end,
      location = s.location, note = s.note
      where series_id = v and starts_at > app.clock() and not detached;
  end if;
  perform app.ensure_events();
  return v;
end $$;

create or replace function public.end_series(p_series uuid) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare s series; begin
  select * into s from series where id = p_series;
  if not found then return; end if;
  perform app.need('events.manage', s.team_id);
  update series set active = false where id = p_series;
  delete from events where series_id = p_series and starts_at > app.clock();
end $$;

-- Spielplan vom Verband übernehmen: [{key,date,home,opponent,result,round}]
create or replace function app.do_import(p_team uuid, p_matches jsonb, p_table jsonb default null) returns int language plpgsql
set search_path = app, pg_temp as $$
declare x jsonb; st settings; d date; loc text; n int := 0; tn text := (select name from teams where id = p_team); old events; begin
  select * into st from settings;
  for x in select * from jsonb_array_elements(p_matches) loop
    d := (x->>'date')::date;
    select * into old from events where team_id = p_team and external_key = x->>'key';
    loc := case when (x->>'home')::boolean then st.home_location
      else coalesce((select location from venues where x->>'opponent' like prefix || '%' order by length(prefix) desc limit 1), '') end;
    insert into events(kind, title, team_id, occurs_on, starts_at, ends_at, deadline, location, note, opponent, home, result, external_key, external_date)
    values ('spiel', case when (x->>'home')::boolean then tn || ' – ' || (x->>'opponent') else (x->>'opponent') || ' – ' || tn end,
      p_team, d, app.berlin(d, st.match_time), app.berlin(d, st.match_time) + interval '3 hours',
      app.berlin(d - st.match_deadline_days, st.match_deadline_time), loc, 'Spieltag ' || (x->>'round'),
      x->>'opponent', (x->>'home')::boolean, x->>'result', x->>'key', d)
    on conflict (team_id, external_key) do update set
      result = coalesce(excluded.result, events.result),
      -- Datum nur ändern, wenn der Verband es verlegt hat; eigene Änderungen bleiben sonst stehen
      occurs_on = case when events.external_date <> excluded.external_date then excluded.occurs_on else events.occurs_on end,
      starts_at = case when events.external_date <> excluded.external_date then excluded.starts_at else events.starts_at end,
      ends_at   = case when events.external_date <> excluded.external_date then excluded.ends_at else events.ends_at end,
      deadline  = case when events.external_date <> excluded.external_date then excluded.deadline else events.deadline end,
      reminded_at = case when events.external_date <> excluded.external_date then null else events.reminded_at end,
      external_date = excluded.external_date;
    if old.external_date <> d and not old.cancelled then perform app.notify_change(old.id, 'Verlegt'); end if;
    n := n + 1;
  end loop;
  update teams set synced_at = app.clock(), league_table = case when jsonb_array_length(coalesce(p_table, '[]')) > 0 then p_table else league_table end where id = p_team;
  return n;
end $$;

-- Ranglistenturniere: der DVOS nennt nur Datum, Ort und Anmeldeschluss
create or replace function public.svc_import_rlt(p_list jsonb) returns int language plpgsql security definer
set search_path = app, pg_temp as $$
declare x jsonb; d date; dl date; old events; n int := 0; begin
  perform app.board_lock();
  for x in select * from jsonb_array_elements(p_list) loop
    d := (x->>'date')::date; dl := (x->>'deadline')::date;
    select * into old from events where team_id is null and external_key = x->>'key';
    if not found then
      insert into events(kind, title, occurs_on, starts_at, ends_at, deadline, location, note, external_key, external_date)
      values ('turnier', x->>'title', d, app.berlin(d, '00:00'), app.berlin(d, '23:59'), app.berlin(dl, '23:59'), x->>'place',
        'Hier siehst du nur, wer aus dem Verein mitkommt. Die eigentliche Anmeldung mit Startgeld läuft über den DVOS.', x->>'key', d);
    else
      if old.external_date <> d then
        update events set occurs_on = d, starts_at = app.berlin(d, '00:00'), ends_at = app.berlin(d, '23:59'), deadline = app.berlin(dl, '23:59'),
          external_date = d, reminded_at = null where id = old.id;
        if not old.cancelled then perform app.notify_change(old.id, 'Verlegt'); end if;
      end if;
      -- von Hand bearbeitete Termine behalten Titel, Ort und Frist
      update events set title = x->>'title', location = x->>'place', deadline = app.berlin(dl, '23:59') where id = old.id and not detached;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.import_matches(p_team uuid, p_matches jsonb, p_table jsonb default null) returns int language plpgsql security definer
set search_path = app, pg_temp as $$ begin
  perform app.need('events.manage', p_team);
  return app.do_import(p_team, p_matches, p_table);
end $$;

create or replace function public.team_url(p_team uuid) returns jsonb language plpgsql stable security definer
set search_path = app, pg_temp as $$ begin
  perform app.need('events.manage', p_team);
  return (select jsonb_build_object('url', league_url, 'name', name) from teams where id = p_team);
end $$;

-- --- Mitglieder, Rollen, Einstellungen ---------------------------------
create or replace function public.save_member(p jsonb) returns uuid language plpgsql security definer
set search_path = app, pg_temp as $$
declare v uuid := (p->>'id')::uuid; begin
  if v is null then perform app.need('members.manage'); else perform app.need_over(v); end if;
  if coalesce(trim(p->>'name'), '') = '' then perform app.fail('Bitte gib einen Namen ein.'); end if;
  if v is null then
    insert into members(display_name, full_name) values (trim(p->>'name'), coalesce(trim(p->>'full_name'),'')) returning id into v;
  else
    update members set display_name = trim(p->>'name'), full_name = coalesce(trim(p->>'full_name'),''),
      active = coalesce((p->>'active')::boolean, active) where id = v;
    if not (select active from members where id = v) then perform app.board_drop(v); end if;
  end if;
  delete from member_teams where member_id = v;
  insert into member_teams select v, id from teams where p->'teams' ? id::text;
  perform app.need_admin();
  return v;
end $$;

create or replace function app.need_admin() returns void language plpgsql set search_path = app, pg_temp as $$ begin
  if not exists (select 1 from members m where m.active and m.user_id is not null and app.has(m.id, '*')) then
    perform app.fail('Es muss mindestens ein aktiver Admin übrig bleiben.'); end if;
end $$;

create or replace function public.set_member_roles(p_member uuid, p_roles jsonb) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need('roles.manage'); had boolean := app.has(p_member, '*');
  admin boolean := app.has(m, '*');  -- vor der Änderung prüfen, sonst könnte man sich selbst befördern
  x jsonb; r roles; begin
  delete from member_roles where member_id = p_member;
  for x in select * from jsonb_array_elements(p_roles) loop
    select * into r from roles where id = (x->>'role_id')::uuid;
    if not found then continue; end if;
    if r.team_scoped and x->>'team_id' is null then perform app.fail('Bitte wähle für „' || r.name || '“ eine Mannschaft.'); end if;
    insert into member_roles(member_id, role_id, team_id) values (p_member, r.id, case when r.team_scoped then (x->>'team_id')::uuid end)
      on conflict do nothing;
  end loop;
  if had <> app.has(p_member, '*') and not admin then
    perform app.fail('Nur Admins können die Admin-Rolle vergeben oder entziehen.'); end if;
  perform app.need_admin();
end $$;

create or replace function public.save_role(p jsonb) returns uuid language plpgsql security definer
set search_path = app, pg_temp as $$
declare v uuid := (p->>'id')::uuid; pr text[]; begin
  perform app.need('roles.manage');
  if coalesce(trim(p->>'name'),'') = '' then perform app.fail('Bitte gib einen Namen ein.'); end if;
  select coalesce(array_agg(q), '{}') into pr from jsonb_array_elements_text(p->'permissions') q where q = any(app.all_perms());
  if v is null then
    insert into roles(name, permissions, team_scoped) values (trim(p->>'name'), pr, coalesce((p->>'team_scoped')::boolean, false)) returning id into v;
  else
    if (select system from roles where id = v) then perform app.fail('Die Admin-Rolle kann nicht geändert werden.'); end if;
    if coalesce((p->>'team_scoped')::boolean, false) <> (select team_scoped from roles where id = v)
       and exists (select 1 from member_roles where role_id = v) then
      perform app.fail('Die Rolle ist schon vergeben. „Gilt für eine Mannschaft“ lässt sich erst ändern, wenn sie niemand mehr hat.'); end if;
    update roles set name = trim(p->>'name'), permissions = pr, team_scoped = coalesce((p->>'team_scoped')::boolean, false) where id = v;
  end if;
  return v;
end $$;

create or replace function public.delete_role(p_role uuid) returns void language plpgsql security definer
set search_path = app, pg_temp as $$ begin
  perform app.need('roles.manage');
  if (select system from roles where id = p_role) then perform app.fail('Die Admin-Rolle kann nicht gelöscht werden.'); end if;
  delete from roles where id = p_role;
end $$;

create or replace function public.save_settings(p jsonb) returns void language plpgsql security definer
set search_path = app, pg_temp as $$ begin
  perform app.need('settings.manage');
  update settings set home_location = coalesce(p->>'home_location', home_location), brettle_public = coalesce((p->>'brettle_public')::boolean, brettle_public),
    absence_weeks = coalesce((p->>'absence_weeks')::int, absence_weeks), impressum = coalesce(p->>'impressum', impressum),
    match_time = coalesce((p->>'match_time')::time, match_time), match_deadline_days = coalesce((p->>'match_deadline_days')::int, match_deadline_days),
    match_deadline_time = coalesce((p->>'match_deadline_time')::time, match_deadline_time);
end $$;

create or replace function public.save_team(p jsonb) returns uuid language plpgsql security definer
set search_path = app, pg_temp as $$
declare v uuid := (p->>'id')::uuid; begin
  perform app.need('settings.manage');
  if coalesce(trim(p->>'name'),'') = '' then perform app.fail('Bitte gib einen Namen ein.'); end if;
  if v is null then insert into teams(name, league, league_url, sort) values (trim(p->>'name'), coalesce(p->>'league',''), coalesce(p->>'league_url',''), (select coalesce(max(sort),0)+1 from teams)) returning id into v;
  else update teams set name = trim(p->>'name'), league = coalesce(p->>'league',''), league_url = coalesce(p->>'league_url','') where id = v; end if;
  return v;
end $$;

create or replace function public.save_roster(p_team uuid, p jsonb) returns void language plpgsql security definer
set search_path = app, pg_temp as $$ begin
  perform app.need('roster.manage', p_team);
  if coalesce(trim(p->>'name'),'') = '' then perform app.fail('Bitte gib einen Namen ein.'); end if;
  if p->>'id' is null then insert into roster(team_id, name, member_id) values (p_team, trim(p->>'name'), nullif(p->>'member_id','')::uuid);
  else update roster set name = trim(p->>'name'), member_id = nullif(p->>'member_id','')::uuid where id = (p->>'id')::uuid and team_id = p_team; end if;
end $$;

create or replace function public.delete_roster(p_id uuid) returns void language plpgsql security definer
set search_path = app, pg_temp as $$ begin
  perform app.need('roster.manage', (select team_id from roster where id = p_id));
  delete from roster where id = p_id;
end $$;

-- --- Brettle ------------------------------------------------------------
create or replace function public.challenge(p_opponent uuid, p_challenger uuid default null) returns uuid language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); c uuid := coalesce(p_challenger, m); k record; v uuid; begin
  if c <> m then perform app.need('brettle.manage'); end if;
  perform app.tick();
  select * into k from app.check_challenge(c, p_opponent);
  if k.reason is not null then perform app.fail(k.reason); end if;
  insert into challenges(kind, challenger, opponent, day, created_at) values (k.kind, c, p_opponent, app.club_day(), app.clock()) returning id into v;
  perform app.notify(p_opponent, 'forderung', app.nm(c) || ' fordert dich', case when k.kind = 'revanche' then 'Revanche am Brettle. ' else 'Forderung am Brettle. ' end || 'Tippe zum Antworten.', '#/brettle');
  return v;
end $$;

create or replace function public.answer_challenge(p_id uuid, p_answer text) returns text language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); ch challenges; begin
  perform app.tick();
  select * into ch from challenges where id = p_id;
  if not found or ch.status <> 'offen' then perform app.fail('Diese Forderung ist nicht mehr offen.'); end if;
  if m <> ch.opponent then perform app.need('brettle.manage'); end if;
  if p_answer = 'annehmen' then
    update challenges set status = 'angenommen' where id = p_id;
    perform app.notify(ch.challenger, 'forderung', app.nm(ch.opponent) || ' nimmt an', 'Eure Forderung am Brettle gilt. Gut Dart!', '#/brettle'); return 'angenommen';
  elsif p_answer = 'abwesend' then
    update challenges set status = 'abgelehnt', note = 'nicht im Vereinsheim' where id = p_id;
    perform app.notify(ch.challenger, 'forderung', app.nm(ch.opponent) || ' ist nicht im Vereinsheim', 'Die Forderung ist damit erledigt.', '#/brettle'); return 'abgelehnt';
  elsif p_answer = 'ablehnen' then
    if app.voluntary(ch) is not null then
      update challenges set status = 'abgelehnt', note = app.voluntary(ch) where id = p_id;
      perform app.notify(ch.challenger, 'forderung', app.nm(ch.opponent) || ' lehnt ab', 'Ohne Gelb: ' || app.voluntary(ch) || '.', '#/brettle'); return 'abgelehnt';
    end if;
    update challenges set status = 'gelb' where id = p_id;
    insert into yellows(member_id, by_member, challenge_id, day) values (ch.opponent, ch.challenger, ch.id, ch.day);
    perform app.log(app.nm(ch.opponent) || ' lehnt die Forderung von ' || app.nm(ch.challenger) || ' ab und bekommt Gelb');
    perform app.notify(ch.challenger, 'forderung', app.nm(ch.opponent) || ' lehnt ab und bekommt Gelb', 'Das Nachholspiel ist beim nächsten gemeinsamen Training Pflicht.', '#/brettle');
    perform app.notify(ch.opponent, 'forderung', 'Du hast eine gelbe Markierung', 'Nachholspiel gegen ' || app.nm(ch.challenger) || ' beim nächsten gemeinsamen Training.', '#/brettle');
    return 'gelb';
  end if;
  perform app.fail('Ungültige Antwort.'); return null;
end $$;

create or replace function public.withdraw_challenge(p_id uuid) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); ch challenges; begin
  perform app.board_lock();
  select * into ch from challenges where id = p_id;
  if not found or ch.status not in ('offen','angenommen','ergebnis') then perform app.fail('Diese Forderung ist nicht mehr offen.'); end if;
  if not (m = ch.challenger and ch.status = 'offen') then perform app.need('brettle.manage'); end if;
  update challenges set status = 'zurueckgezogen' where id = p_id;
end $$;

create or replace function public.start_makeup(p_yellow uuid) returns uuid language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); y yellows; v uuid; begin
  perform app.tick();
  select * into y from yellows where id = p_yellow and resolved_at is null;
  if not found then perform app.fail('Keine offene gelbe Markierung.'); end if;
  if m not in (y.member_id, y.by_member) then perform app.need('brettle.manage'); end if;
  if y.day >= app.club_day() or not app.training_running(app.club_day()) then
    perform app.fail('Das Nachholspiel findet beim nächsten gemeinsamen Training statt.'); end if;
  if exists (select 1 from challenges where kind = 'nachhol' and status in ('angenommen','ergebnis') and challenger = y.by_member and opponent = y.member_id) then
    perform app.fail('Das Nachholspiel läuft schon.'); end if;
  insert into challenges(kind, challenger, opponent, day, created_at, status)
    values ('nachhol', y.by_member, y.member_id, app.club_day(), app.clock(), 'angenommen') returning id into v;
  return v;
end $$;

create or replace function public.report_result(p_id uuid, p_c int, p_o int, p_walkover uuid default null) returns text language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); ch challenges; w uuid; begin
  perform app.board_lock();
  select * into ch from challenges where id = p_id;
  if not found or ch.status <> 'angenommen' then perform app.fail('Für dieses Spiel kann gerade kein Ergebnis eingetragen werden.'); end if;
  if m not in (ch.challenger, ch.opponent) then perform app.need('brettle.manage'); end if;
  if p_walkover is not null then
    if p_walkover not in (ch.challenger, ch.opponent) then perform app.fail('Ungültiger Sieger.'); end if;
    w := p_walkover;
  else
    if p_c is null or p_o is null or greatest(p_c, p_o) <> 3 or least(p_c, p_o) not between 0 and 2 then
      perform app.fail('Best of 5: Eine Person braucht genau 3 Legs, die andere höchstens 2.'); end if;
    w := case when p_c = 3 then ch.challenger else ch.opponent end;
  end if;
  update challenges set status = 'ergebnis', legs_c = case when p_walkover is null then p_c end, legs_o = case when p_walkover is null then p_o end,
    walkover = p_walkover is not null, winner = w, reported_by = m where id = p_id;
  if m not in (ch.challenger, ch.opponent) then perform app.finish(p_id); return 'gespielt'; end if;
  perform app.notify(case when m = ch.challenger then ch.opponent else ch.challenger end, 'forderung', 'Bitte Ergebnis bestätigen', app.nm(m) || ' hat euer Brettle-Spiel eingetragen.', '#/brettle');
  return 'ergebnis';
end $$;

create or replace function public.confirm_result(p_id uuid, p_ok boolean) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); ch challenges; begin
  perform app.board_lock();
  select * into ch from challenges where id = p_id;
  if not found or ch.status <> 'ergebnis' then perform app.fail('Hier gibt es nichts zu bestätigen.'); end if;
  if m not in (ch.challenger, ch.opponent) or m = ch.reported_by then perform app.need('brettle.manage'); end if;
  if p_ok then perform app.finish(p_id);
  else update challenges set status = 'angenommen', legs_c = null, legs_o = null, walkover = false, winner = null, reported_by = null where id = p_id; end if;
end $$;

create or replace function app.board_drop(p uuid) returns void language plpgsql set search_path = app, pg_temp as $$ begin
  if not exists (select 1 from board where member_id = p) then return; end if;
  perform app.board_lock();
  perform app.to_last(p);
  delete from board where member_id = p;
  update challenges set status = 'zurueckgezogen' where status in ('offen','angenommen','ergebnis') and p in (challenger, opponent);
  update yellows set resolved_at = app.clock() where resolved_at is null and p in (member_id, by_member);
  perform app.log(app.nm(p) || ' wurde vom Brettle genommen');
end $$;

-- p_action: add | remove | place | compact | clear_yellow
create or replace function public.board_admin(p_action text, p_member uuid default null, p_slot int default null) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare m uuid := app.need('brettle.manage'); other uuid; begin
  perform app.board_lock();
  if p_action = 'add' then
    if exists (select 1 from board where member_id = p_member) then perform app.fail('Hängt schon am Brettle.'); end if;
    insert into board(member_id, slot, since) values (p_member, (select coalesce(max(slot), 0) + 1 from board), app.today());
    perform app.log(app.nm(p_member) || ' steigt ganz unten am Brettle ein');
  elsif p_action = 'remove' then perform app.board_drop(p_member);
  elsif p_action = 'place' then
    if not exists (select 1 from board where member_id = p_member) then perform app.fail('Hängt nicht am Brettle.'); end if;
    select member_id into other from board where slot = p_slot;
    if other = p_member then return; end if;
    if other is not null then perform app.swap(p_member, other); else update board set slot = p_slot where member_id = p_member; end if;
    perform app.log(app.nm(m) || ' setzt ' || app.nm(p_member) || ' auf Platz ' || p_slot || coalesce(' (Tausch mit ' || app.nm(other) || ')', ''));
  elsif p_action = 'compact' then
    update board b set slot = n.rn from (select member_id, row_number() over (order by slot) rn from board) n where n.member_id = b.member_id;
    perform app.log(app.nm(m) || ' schließt die Lücken am Brettle');
  elsif p_action = 'clear_yellow' then
    update yellows set resolved_at = app.clock() where member_id = p_member and resolved_at is null;
    update challenges set status = 'zurueckgezogen' where kind = 'nachhol' and opponent = p_member and status in ('angenommen','ergebnis');
    perform app.log(app.nm(m) || ' entfernt die gelbe Markierung von ' || app.nm(p_member));
  else perform app.fail('Unbekannte Aktion.'); end if;
end $$;

-- --- Push-Nachrichten --------------------------------------------------
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); begin
  -- Nur echte Push-Dienste, damit der Server keine fremden Adressen aufruft
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
     or length(p_endpoint) > 1000 or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$' or p_auth !~ '^[A-Za-z0-9_-]{16,40}$' then
    perform app.fail('Dieser Browser wird für Nachrichten nicht unterstützt.'); end if;
  insert into push_subs(endpoint, member_id, p256dh, auth) values (p_endpoint, m, p_p256dh, p_auth)
    on conflict (endpoint) do update set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create or replace function public.push_unsubscribe(p_endpoint text) returns void language sql security definer
set search_path = app, pg_temp as $$ delete from push_subs where endpoint = p_endpoint and member_id = app.need_me() $$;

create or replace function public.push_prefs(p_off text[]) returns void language sql security definer
set search_path = app, pg_temp as $$
  update members set push_off = array(select x from unnest(p_off) x where x in ('forderung','aufstellung','aenderung','erinnerung','registrierung')) where id = app.need_me() $$;

create or replace function public.push_test() returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid := app.need_me(); begin
  insert into push_queue(member_id, title, body, url, created_at) values (m, 'Dart-Schützen Gomaringen', 'Nachrichten funktionieren auf diesem Gerät.', '#/benachrichtigungen', app.clock());
end $$;

-- Holt fällige Nachrichten ab. Jede wird höchstens einmal ausgeliefert.
create or replace function public.svc_push_claim() returns jsonb language plpgsql security definer
set search_path = app, pg_temp as $$
declare r jsonb; begin
  perform app.board_lock();
  perform app.ensure_events();
  perform app.queue_reminders();
  delete from push_queue where created_at < app.clock() - interval '12 hours';
  with q as (delete from push_queue where id in (select id from push_queue order by id limit 200) returning *)
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'title', q.title, 'body', q.body, 'url', q.url)), '[]')
    into r from q join push_subs s on s.member_id = q.member_id;
  return r;
end $$;

create or replace function public.svc_push_gone(p_endpoint text) returns void language sql security definer
set search_path = app, pg_temp as $$ delete from push_subs where endpoint = p_endpoint $$;

-- --- Nächtlicher Abgleich mit dem DVOS -----------------------------------
create or replace function public.svc_teams() returns jsonb language sql stable security definer
set search_path = app, pg_temp as $$ select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'url', league_url)), '[]') from teams where league_url <> '' $$;

create or replace function public.svc_import(p_team uuid, p_matches jsonb, p_table jsonb) returns int language sql security definer
set search_path = app, pg_temp as $$ select app.do_import(p_team, p_matches, p_table) $$;

-- --- Datensicherung -------------------------------------------------------
create or replace function app.backup_tables() returns text[] language sql immutable as $$
  select array['settings','teams','members','member_teams','roster','roles','member_roles','series','events','signups','lineup','board','challenges','yellows','board_log','venues'] $$;

create or replace function public.export_data() returns jsonb language plpgsql security definer
set search_path = app, pg_temp as $$
declare t text; r jsonb := '{}'; x jsonb; begin
  perform app.need('members.manage'); perform app.need('settings.manage');
  foreach t in array app.backup_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(y)), ''[]'') from app.%I y', t) into x;
    r := r || jsonb_build_object(t, x);
  end loop;
  return jsonb_build_object('app', 'dart-schuetzen', 'version', 1, 'created_at', app.clock(), 'data', r);
end $$;

-- Nur im SQL-Editor: ersetzt ALLE Daten durch die Sicherung
create or replace function app.restore(p jsonb) returns text language plpgsql
set search_path = app, pg_temp as $$
declare t text; d jsonb := p->'data'; begin
  if p->>'app' is distinct from 'dart-schuetzen' or (p->>'version')::int <> 1 then perform app.fail('Das ist keine Sicherung dieser App.'); end if;
  foreach t in array app.backup_tables() loop
    if d->t is null then perform app.fail('In der Sicherung fehlt: ' || t); end if;
  end loop;
  -- Konten, die es in diesem Projekt nicht gibt, müssen neu eingeladen werden
  d := jsonb_set(d, '{members}', (select coalesce(jsonb_agg(case when exists (select 1 from auth.users u where u.id = (m->>'user_id')::uuid) then m
    else m || '{"user_id": null}' end), '[]') from jsonb_array_elements(d->'members') m));
  execute 'truncate ' || (select string_agg(format('app.%I', x), ', ') from unnest(app.backup_tables()) x) || ' cascade';
  foreach t in array app.backup_tables() loop
    execute format('insert into app.%I overriding system value select * from jsonb_populate_recordset(null::app.%I, $1)', t, t) using d->t;
  end loop;
  perform setval(pg_get_serial_sequence('app.board_log', 'id'), (select coalesce(max(id), 0) + 1 from board_log), false);
  return (select count(*) from members) || ' Mitglieder und ' || (select count(*) from events) || ' Termine wiederhergestellt';
end $$;

-- --- Kalender-Abo -------------------------------------------------------
create or replace function app.ics_line(k text, v text) returns text language plpgsql immutable as $$
declare s text := k || ':' || replace(replace(replace(replace(replace(coalesce(v,''), '\', '\\'), ';', '\;'), ',', '\,'), E'\r', ''), E'\n', '\n'); o text; begin
  o := left(s, 60); s := substr(s, 61);
  while length(s) > 0 loop o := o || E'\r\n ' || left(s, 60); s := substr(s, 61); end loop;
  return o || E'\r\n';
end $$;

create or replace function public.calendar_feed(p_token uuid) returns text language plpgsql security definer
set search_path = app, pg_temp as $$
declare m uuid; o text; e record; f text := 'YYYYMMDD"T"HH24MISS"Z"'; begin
  select id into m from members where calendar_token = p_token and active;
  if m is null then return null; end if;
  perform app.ensure_events();
  o := E'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Dart-Schuetzen Gomaringen//App//DE\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n'
    || app.ics_line('X-WR-CALNAME', 'Dart-Schützen Gomaringen') || E'REFRESH-INTERVAL;VALUE=DURATION:PT6H\r\nX-PUBLISHED-TTL:PT6H\r\n';
  for e in select v.*, exists (select 1 from lineup l where l.event_id = v.id and l.member_id = m) plays from v_events v
    where v.occurs_on >= app.today() - 60 and (v.team_id is null
      or v.team_id in (select team_id from member_teams where member_id = m)
      or exists (select 1 from lineup l where l.event_id = v.id and l.member_id = m)
      or exists (select 1 from signups s where s.event_id = v.id and s.member_id = m and s.status = 'ja'))
    order by v.starts_at loop
    o := o || E'BEGIN:VEVENT\r\n' || app.ics_line('UID', e.id || '@dart-schuetzen-gomaringen')
      || 'DTSTAMP:' || to_char(app.clock() at time zone 'UTC', f) || E'\r\n'
      || case when app.all_day(e.kind, e.starts_at) then 'DTSTART;VALUE=DATE:' || to_char(e.occurs_on, 'YYYYMMDD') || E'\r\nDTEND;VALUE=DATE:' || to_char((e.ends_at at time zone 'Europe/Berlin')::date + 1, 'YYYYMMDD') || E'\r\n'
        else 'DTSTART:' || to_char(e.starts_at at time zone 'UTC', f) || E'\r\nDTEND:' || to_char(e.ends_at at time zone 'UTC', f) || E'\r\n' end
      || app.ics_line('SUMMARY', case when e.cancelled then 'ABGESAGT: ' else '' end || e.title)
      || app.ics_line('LOCATION', e.location)
      || app.ics_line('DESCRIPTION', concat_ws(E'\n', case when e.plays then 'Du bist aufgestellt.' end,
          case when e.deadline is not null then 'Anmelden bis ' || to_char(e.deadline at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI') || ' Uhr' end, nullif(e.note, '')))
      || case when e.cancelled then E'STATUS:CANCELLED\r\n' else E'STATUS:CONFIRMED\r\n' end || E'END:VEVENT\r\n';
  end loop;
  return o || E'END:VCALENDAR\r\n';
end $$;

-- --- Nur für die Server-Funktion "konto" ---------------------------------
-- Läuft mit dem Login der einladenden Person und prüft deren Rechte
create or replace function public.invite_check(p_member uuid, p_email text) returns jsonb language plpgsql security definer
set search_path = app, pg_temp as $$
declare x members; e text := lower(trim(p_email)); begin
  perform app.need_over(p_member);
  select * into x from members where id = p_member;
  if not found or not x.active then perform app.fail('Mitglied nicht gefunden oder inaktiv.'); end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform app.fail('Bitte gib eine gültige E-Mail-Adresse ein.'); end if;
  if exists (select 1 from members where email = e and id <> p_member) then perform app.fail('Diese E-Mail-Adresse gehört schon zu einem anderen Mitglied.'); end if;
  if exists (select 1 from registrations where email = e and user_id is not null) then perform app.fail('Mit dieser E-Mail-Adresse hat sich schon jemand registriert. Schalte das Konto oben unter „Wartet auf Freischaltung“ frei.'); end if;
  delete from registrations where email = e;  -- Einladung ersetzt eine unbestätigte Registrierung
  return jsonb_build_object('member_id', x.id, 'user_id', x.user_id, 'name', x.display_name, 'email', e);
end $$;

create or replace function public.remove_check(p_member uuid) returns jsonb language plpgsql security definer
set search_path = app, pg_temp as $$ begin
  if p_member = app.need_over(p_member) then perform app.fail('Du kannst dich nicht selbst löschen.'); end if;
  return jsonb_build_object('user_id', (select user_id from members where id = p_member));
end $$;

create or replace function public.svc_link(p_member uuid, p_user uuid, p_email text) returns void language sql security definer
set search_path = app, pg_temp as $$
  update members set user_id = p_user, email = p_email, must_change_password = true, invited_at = app.clock() where id = p_member $$;

create or replace function public.svc_remove(p_member uuid) returns void language plpgsql security definer
set search_path = app, pg_temp as $$ begin
  perform app.board_drop(p_member); delete from members where id = p_member; end $$;

-- Höchstens alle 5 Minuten ein Link pro Person
create or replace function public.svc_recovery(p_email text) returns text language sql security definer
set search_path = app, pg_temp as $$
  update members set recovery_at = app.clock() where email = lower(trim(p_email)) and active and user_id is not null
    and (recovery_at is null or recovery_at < app.clock() - interval '5 minutes') returning display_name $$;

-- --- Registrierung ------------------------------------------------------
-- Legt noch kein Konto an, sondern merkt sich nur den Link. Grenzen schützen das Mail-Kontingent.
create or replace function public.svc_register(p_email text, p_name text) returns jsonb language plpgsql security definer
set search_path = app, pg_temp as $$
declare e text := lower(trim(p_email)); n text := trim(p_name); r registrations; begin
  if coalesce(e, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then perform app.fail('Bitte gib eine gültige E-Mail-Adresse ein.'); end if;
  -- keine Links im Namen, weil er in der E-Mail steht
  if coalesce(n, '') = '' or length(n) > 40 or n ~ '[<>/:@0-9]|\.[[:alpha:]]{2}' then perform app.fail('Bitte gib deinen Vor- und Nachnamen ein, höchstens 40 Zeichen.'); end if;
  perform pg_advisory_xact_lock(724002);
  delete from registrations where user_id is null and sent_at < app.clock() - interval '2 days';
  if exists (select 1 from members where email = e and user_id is not null) then return jsonb_build_object('mail', 'vorhanden', 'email', e); end if;
  select * into r from registrations where email = e;
  if found then
    if r.user_id is not null or r.sent_at > app.clock() - interval '5 minutes' or r.sends >= 5 then return jsonb_build_object('mail', null); end if;
    update registrations set name = n, token = gen_random_uuid(), sent_at = app.clock(), sends = sends + 1 where id = r.id returning * into r;
  else
    if (select count(*) from registrations where created_at > app.clock() - interval '1 day') >= 40 then
      perform app.fail('Heute haben sich schon sehr viele registriert. Bitte versuche es morgen noch einmal.'); end if;
    insert into registrations(email, name, sent_at, created_at) values (e, n, app.clock(), app.clock()) returning * into r;
  end if;
  return jsonb_build_object('mail', 'neu', 'email', e, 'name', n, 'token', r.token);
end $$;

create or replace function public.svc_register_open(p_token uuid) returns text language sql stable security definer
set search_path = app, pg_temp as $$
  select email from registrations where token = p_token and user_id is null and sent_at > app.clock() - interval '2 days' $$;

create or replace function public.svc_register_done(p_token uuid, p_user uuid) returns void language plpgsql security definer
set search_path = app, pg_temp as $$
declare r registrations; m uuid; begin
  update registrations set user_id = p_user where token = p_token and user_id is null returning * into r;
  if not found then perform app.fail('Der Link ist abgelaufen. Bitte registriere dich noch einmal.'); end if;
  for m in select id from members where active and app.has(id, 'members.manage') loop
    perform app.notify(m, 'registrierung', 'Neue Registrierung: ' || r.name, 'Tippe, um das Konto freizuschalten.', '#/mitglieder');
  end loop;
end $$;

-- Mit vorhandenem Spieler verknüpfen (p_member) oder neuen anlegen
create or replace function public.approve_registration(p_id uuid, p_member uuid, p_name text, p_teams uuid[]) returns jsonb language plpgsql security definer
set search_path = app, pg_temp as $$
declare r registrations; x members; v uuid := p_member; begin
  perform app.need('members.manage');
  select * into r from registrations where id = p_id and user_id is not null for update;
  if not found then perform app.fail('Diese Registrierung gibt es nicht mehr.'); end if;
  if exists (select 1 from members where email = r.email and id is distinct from p_member) then perform app.fail('Diese E-Mail-Adresse gehört schon zu einem anderen Mitglied.'); end if;
  if v is not null then
    perform app.need_over(v);
    select * into x from members where id = v for update;
    if not found or not x.active then perform app.fail('Mitglied nicht gefunden oder inaktiv.'); end if;
    if x.user_id is not null then perform app.fail(x.display_name || ' hat schon ein Konto.'); end if;
  else
    if coalesce(trim(p_name), '') = '' then perform app.fail('Bitte gib einen Namen ein.'); end if;
    insert into members(display_name, full_name) values (trim(p_name), r.name) returning id into v;
    insert into member_teams select v, id from teams where id = any(p_teams);
  end if;
  update members set user_id = r.user_id, email = r.email, must_change_password = false where id = v;
  delete from registrations where id = r.id;
  return jsonb_build_object('email', r.email, 'name', app.nm(v));
end $$;

create or replace function public.reject_check(p_id uuid) returns uuid language plpgsql stable security definer
set search_path = app, pg_temp as $$
declare u uuid; begin
  perform app.need('members.manage');
  select user_id into u from registrations where id = p_id;
  if u is null then perform app.fail('Diese Registrierung gibt es nicht mehr.'); end if;
  return u;
end $$;

-- Erster Admin (einmalig im SQL-Editor aufrufen)
create or replace function app.bootstrap_admin(p_email text, p_name text) returns uuid language plpgsql
set search_path = app, pg_temp as $$
declare u uuid; v uuid; begin
  select id into u from auth.users where lower(email) = lower(p_email);
  if u is null then perform app.fail('Lege zuerst unter Authentication > Users einen Benutzer mit dieser E-Mail an.'); end if;
  select id into v from members where display_name = p_name;
  if v is null then insert into members(display_name) values (p_name) returning id into v; end if;
  update members set user_id = u, email = lower(p_email), active = true where id = v;
  insert into member_roles(member_id, role_id) select v, id from roles where name = 'Admin' on conflict do nothing;
  return v;
end $$;

-- ======================================================================
-- Freigaben: erst alles sperren, dann gezielt erlauben
-- ======================================================================
do $$ declare f record; anon_ok text[] := array['public_board','calendar_feed'];
  svc_only text[] := array['svc_link','svc_remove','svc_recovery','svc_push_claim','svc_push_gone','svc_teams','svc_import','svc_import_rlt','svc_register','svc_register_open','svc_register_done'];
  user_ok text[] := array['app_state','password_changed','new_calendar_token','set_signup','set_lineup','set_attendance','save_event','delete_event',
    'save_series','end_series','import_matches','team_url','save_member','set_member_roles','save_role','delete_role','save_settings','save_team','save_roster',
    'delete_roster','challenge','answer_challenge','withdraw_challenge','start_makeup','report_result','confirm_result','board_admin','invite_check','remove_check',
    'push_subscribe','push_unsubscribe','push_prefs','push_test','export_data','approve_registration','reject_check'];
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(anon_ok || svc_only || user_ok) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = any(anon_ok) then execute format('grant execute on function %s to anon, authenticated, service_role', f.sig);
    elsif f.proname = any(svc_only) then execute format('grant execute on function %s to service_role', f.sig);
    else execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
