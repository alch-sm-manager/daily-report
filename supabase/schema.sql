-- Daily report 2027: database, access rules and save checks.
-- Tables live in the private schema "app", which the web API does not expose.
-- The website can only call baca() and simpan(), and both check who is asking first.
create schema if not exists app;
revoke all on schema app from public;
create table if not exists app.docs(
  path text primary key, month text not null default '', branch text not null default '',
  updated bigint not null, doc jsonb not null);
create index if not exists docs_month on app.docs(month);
create table if not exists app.codes(id text primary key, label text not null, code text not null unique check (length(code) >= 6));
create table if not exists app.settings(key text primary key, value jsonb not null);
create table if not exists app.reminder_log(at timestamptz not null default now(), name text, status text);
alter table app.docs enable row level security;
alter table app.codes enable row level security;
alter table app.settings enable row level security;
alter table app.reminder_log enable row level security;

create or replace function app.ms() returns bigint language sql volatile as
$$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

-- Objects are merged at every level; anything else is replaced.
create or replace function app.merge(a jsonb, b jsonb) returns jsonb language plpgsql immutable as $$
declare o jsonb := case when jsonb_typeof(a) = 'object' then a else '{}'::jsonb end; k text; x jsonb;
begin
  for k, x in select * from jsonb_each(b) loop
    o := o || jsonb_build_object(k, case when jsonb_typeof(x) = 'object' then app.merge(o -> k, x) else x end);
  end loop;
  return o;
end $$;

-- Branches open by name, without a code (the manager's decision, 31 Dec 2026). Only the manager needs a code.
create or replace function app.siapa(kod text) returns text language plpgsql volatile as $$
declare who text;
begin
  select id into who from app.codes where code = upper(trim(coalesce(kod, ''))) or (id <> 'manager' and upper(id) = upper(trim(coalesce(kod, '')))) limit 1;
  if who is null then perform pg_sleep(0.7); raise exception 'KOD'; end if;
  return who;
end $$;

-- Check one branch's daily entry before it is saved.
create or replace function app.bersih(cfg jsonb, b text, patch jsonb) returns jsonb language plpgsql stable as $$
declare v jsonb := '{}'; att jsonb := '{}'; rows jsonb; k text; x jsonb; f jsonb; s text; r jsonb;
begin
  if not exists (select 1 from jsonb_array_elements(cfg -> 'branches') e where e ->> 'id' = b) then raise exception 'DATA'; end if;
  for k, x in select * from jsonb_each(coalesce(patch -> 'v', '{}')) loop
    select e into f from jsonb_array_elements(cfg -> 'fields') e where e ->> 'id' = k and e ->> 'branch' = b;
    if f is null then raise exception 'DATA'; end if;
    if jsonb_typeof(x) = 'null' then null;
    elsif f ->> 'type' = 'live' then
      if jsonb_typeof(x) <> 'object' then raise exception 'DATA'; end if;
      rows := '{}';
      for s, r in select * from jsonb_each(coalesce(nullif(x -> 'rows', 'null'), '{}')) loop
        if exists (select 1 from jsonb_array_elements(cfg -> 'staff') e where e ->> 'id' = s) then
          rows := rows || jsonb_build_object(s, jsonb_build_array(
            case when r ->> 0 ~ '^\d{2}:\d{2}$' then r ->> 0 else '' end,
            case when r ->> 1 ~ '^\d{2}:\d{2}$' then r ->> 1 else '' end)
            -- Third value: sales from this person's live, in RM.
            || case when jsonb_typeof(r -> 2) = 'number' and (r ->> 2)::numeric between 0 and 10000000 then jsonb_build_array(r -> 2) else '[]'::jsonb end);
        end if;
      end loop;
      x := jsonb_build_object('rows', rows, 'note', left(coalesce(x ->> 'note', ''), 300), 'none', coalesce(x -> 'none' = 'true', false));
    elsif jsonb_typeof(x) <> 'number' then raise exception 'DATA';
    end if;
    v := v || jsonb_build_object(k, x);
  end loop;
  for k, s in select * from jsonb_each_text(coalesce(patch -> 'att', '{}')) loop
    if not exists (select 1 from jsonb_array_elements(cfg -> 'staff') e where e ->> 'id' = k)
      or coalesce(s, '?') not in ('', 'off', 'al', 'mc', 'el', 'ul', 'ph', 'event', 'half', 'alp') then raise exception 'DATA'; end if;
    att := att || jsonb_build_object(k, s);
  end loop;
  return jsonb_build_object('v', v, 'att', att, 'last', jsonb_build_object(
    'by', left(coalesce(patch #>> '{last,by}', ''), 40), 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')));
end $$;

-- Read changes. req = {kod, months: {"2027-01": last time}, since}
create or replace function public.baca(req jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare who text := app.siapa(req ->> 'kod'); mgr boolean := who = 'manager'; t bigint := app.ms();
  since bigint := coalesce((req ->> 'since')::bigint, 0); months jsonb := coalesce(req -> 'months', '{}'); out jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_array(d.path,
    case when d.path = 'config/main' and not mgr then jsonb_build_object(
      'start', d.doc -> 'start', 'targets', '{}'::jsonb,
      'branches', (select coalesce(jsonb_agg(e.x order by e.n), '[]') from jsonb_array_elements(d.doc -> 'branches') with ordinality e(x, n) where e.x ->> 'id' = who),
      'staff', (select coalesce(jsonb_agg(e.x order by e.n), '[]') from jsonb_array_elements(d.doc -> 'staff') with ordinality e(x, n) where e.x ->> 'branch' = who),
      'fields', (select coalesce(jsonb_agg(e.x order by e.n), '[]') from jsonb_array_elements(d.doc -> 'fields') with ordinality e(x, n) where e.x ->> 'branch' = who))
    else d.doc end) order by d.path), '[]') into out
  from app.docs d
  where case when d.path like 'entries/%' then months ? d.month and d.updated > (months ->> d.month)::bigint and (mgr or d.branch = who)
             else d.updated > since and (mgr or d.path = 'config/main') end;
  return jsonb_build_object('mgr', mgr, 'now', t, 'docs', out);
end $$;

-- Save changes. req = {kod, path, patch}
create or replace function public.simpan(req jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare who text := app.siapa(req ->> 'kod'); mgr boolean := who = 'manager'; p text := req ->> 'path';
  patch jsonb := coalesce(nullif(req -> 'patch', 'null'), '{}'); m text[]; cfg jsonb; old jsonb; new jsonb; c jsonb; k text; s text; was text; mth text := ''; br text := ''; x jsonb; l jsonb; today text := (now() at time zone 'Asia/Kuala_Lumpur')::date::text;
begin
  if p is null or jsonb_typeof(patch) <> 'object' or length(req::text) > 300000 then raise exception 'DATA'; end if;
  m := regexp_match(p, '^entries/(\d{4}-\d{2}-\d{2})_([a-z0-9]+)$');
  if m is not null then
    if not mgr and m[2] <> who then raise exception 'AKSES'; end if;
    mth := left(m[1], 7); br := m[2];
  elsif not mgr then raise exception 'AKSES';
  elsif p !~ '^(config/main|manager/emails|manager/targets|weeks/\d{4}-\d{2}-\d{2})$' then raise exception 'DATA';
  end if;
  insert into app.docs(path, month, branch, updated, doc) values (p, mth, br, 0, '{}') on conflict do nothing;
  select doc into old from app.docs where path = p for update;

  if m is not null then
    select doc into cfg from app.docs where path = 'config/main';
    c := app.bersih(cfg, br, patch);
    -- Only the manager approves annual leave or changes leave already approved.
    if not mgr then
      for k, s in select * from jsonb_each_text(c -> 'att') loop
        was := coalesce(old -> 'att' ->> k, '');
        if was <> s and 'al' in (was, s) then raise exception 'AKSES'; end if;
      end loop;
    end if;
    new := jsonb_build_object('date', m[1], 'month', mth, 'branch', br) || old || jsonb_build_object(
      'v', coalesce(old -> 'v', '{}') || (c -> 'v'), 'att', coalesce(old -> 'att', '{}') || (c -> 'att'), 'last', c -> 'last');
  elsif p = 'config/main' then
    if jsonb_typeof(patch -> 'fields') is distinct from 'array' or jsonb_typeof(patch -> 'staff') is distinct from 'array'
      or jsonb_typeof(patch -> 'branches') is distinct from 'array' then raise exception 'DATA'; end if;
    -- Reminder switched on after today's send time: start tomorrow, so no email goes out by surprise.
    if coalesce(patch #> '{reminder,on}' = 'true', false) and not coalesce(old #> '{reminder,on}' = 'true', false)
      and extract(hour from now() at time zone 'Asia/Kuala_Lumpur') >= (patch #>> '{reminder,hour}')::int then
      insert into app.settings values ('sent', jsonb_build_object('d', (now() at time zone 'Asia/Kuala_Lumpur')::date::text, 'all', true))
        on conflict (key) do update set value = excluded.value;
    end if;
    new := app.merge(old, patch);
  elsif p = 'manager/emails' then
    new := old;
    for k, s in select * from jsonb_each_text(patch) loop
      s := trim(coalesce(s, ''));
      if s <> '' and s !~ '^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$' then raise exception 'DATA'; end if;
      new := new || jsonb_build_object(k, s);
    end loop;
  elsif p = 'manager/targets' then
    -- "staff|month": [[date saved, amount], ...]. A correction on the same day, or before the month starts, replaces the last figure.
    select doc into cfg from app.docs where path = 'config/main';
    new := old;
    for k, x in select * from jsonb_each(patch) loop
      if k !~ '^[a-z0-9]+\|\d{4}-(0[1-9]|1[0-2])$' or jsonb_typeof(x) not in ('number', 'null')
        or not exists (select 1 from jsonb_array_elements(cfg -> 'staff') e where e ->> 'id' = split_part(k, '|', 1)) then raise exception 'DATA'; end if;
      if jsonb_typeof(x) = 'number' then
        if (x #>> '{}')::numeric not between 0 and 100000000 then raise exception 'DATA'; end if;
      end if;
      l := coalesce(new -> k, '[]');
      if jsonb_array_length(l) > 0 and (l -> -1 ->> 0 = today or left(today, 7) < split_part(k, '|', 2)) then l := l - (-1); end if;
      if coalesce(l -> -1 -> 1, 'null') <> x then l := l || jsonb_build_array(jsonb_build_array(today, x)); end if;
      new := new || jsonb_build_object(k, l);
    end loop;
  else
    new := old;
    foreach k in array array['done', 'issue', 'next'] loop
      if patch ? k then new := new || jsonb_build_object(k, left(coalesce(patch ->> k, ''), 5000)); end if;
    end loop;
  end if;
  update app.docs set doc = new, updated = app.ms() where path = p;
  return new;
end $$;

-- For the reminder function only (service role).
create or replace function public.remind_read(kod text default null, secret text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if kod is not null then if app.siapa(kod) <> 'manager' then raise exception 'AKSES'; end if;
  elsif secret is null or not exists (select 1 from app.settings where key = 'secret' and value = to_jsonb(secret)) then raise exception 'KOD';
  end if;
  return jsonb_build_object(
    'cfg', (select doc from app.docs where path = 'config/main'),
    'emails', coalesce((select doc from app.docs where path = 'manager/emails'), '{}'),
    'sent', coalesce((select value from app.settings where key = 'sent'), '{}'),
    'entries', (select coalesce(jsonb_agg(doc), '[]') from app.docs where path like 'entries/%'
      and split_part(path, '/', 2) >= ((now() at time zone 'Asia/Kuala_Lumpur')::date - 8)::text));
end $$;
create or replace function public.remind_done(sent jsonb, who text default null, status text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into app.settings values ('sent', sent) on conflict (key) do update set value = excluded.value;
  if who is not null then insert into app.reminder_log(name, status) values (who, remind_done.status); end if;
end $$;

revoke all on all tables in schema app from public, anon, authenticated;
revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.baca(jsonb), public.simpan(jsonb), public.remind_read(text, text), public.remind_done(jsonb, text, text) from public, anon, authenticated;
grant execute on function public.baca(jsonb), public.simpan(jsonb) to anon, authenticated;
grant execute on function public.remind_read(text, text), public.remind_done(jsonb, text, text) to service_role;
alter function app.ms() set search_path = '';
alter function app.merge(jsonb, jsonb) set search_path = '';
alter function app.siapa(text) set search_path = '';
alter function app.bersih(jsonb, text, jsonb) set search_path = '';
