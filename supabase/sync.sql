-- One-way copy from the team's Google Sheet. settings.sheet = {"on":true,"tabs":{"2027-01":{"file":"...","hq":gid,"ipoh":gid,"kb":gid,"jb":gid}}}
create table if not exists app.sheet_seen(path text primary key, v jsonb not null default '{}', att jsonb not null default '{}');
alter table app.sheet_seen enable row level security;
revoke all on app.sheet_seen from public, anon, authenticated;

create or replace function app.rahsia(s text) returns void language plpgsql stable set search_path = '' as $$
begin if s is null or not exists (select 1 from app.settings where key = 'secret' and value = to_jsonb(s)) then raise exception 'KOD'; end if; end $$;
revoke all on function app.rahsia(text) from public, anon, authenticated;

-- This month every minute; last month every 10 minutes, for late entries; next month on the last day of this one. "bulan" reads one month for a test.
create or replace function public.sync_read(secret text, bulan text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s jsonb; n timestamp := now() at time zone 'Asia/Kuala_Lumpur'; ms text[];
begin
  perform app.rahsia(secret);
  select value into s from app.settings where key = 'sheet';
  if bulan is not null then ms := array[bulan];
  elsif not coalesce(s -> 'on' = 'true', false) then ms := '{}';
  else ms := array[to_char(n, 'YYYY-MM')]; if to_char(n + interval '1 day', 'YYYY-MM') <> ms[1] then ms := ms || to_char(n + interval '1 day', 'YYYY-MM'); end if;
    if extract(minute from n)::int % 10 = 0 then ms := ms || to_char(n - interval '1 month', 'YYYY-MM'); end if;
  end if;
  return jsonb_build_object('cfg', (select doc from app.docs where path = 'config/main'), 'tabs', (
    select coalesce(jsonb_agg(jsonb_build_object('month', m, 'file', s #>> array['tabs', m, 'file'], 'branch', b, 'gid', s #>> array['tabs', m, b])), '[]')
    from unnest(ms) m, unnest(array['hq', 'ipoh', 'kb', 'jb']) b where s #>> array['tabs', m, b] is not null));
end $$;

-- A live box can also hold the sales of each live, which only the app has. Leave it out when comparing, keep it when saving.
create or replace function app.tanpa_rm(o jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(o) <> 'object' or o is null then o else o || jsonb_build_object('rows',
    (select coalesce(jsonb_object_agg(k, jsonb_build_array(r -> 0, r -> 1)), '{}') from jsonb_each(coalesce(nullif(o -> 'rows', 'null'), '{}')) e(k, r))) end $$;
create or replace function app.kekal_rm(o jsonb, was jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(o) <> 'object' then o else o || jsonb_build_object('rows',
    (select coalesce(jsonb_object_agg(k, case when jsonb_typeof(was #> array['rows', k, '2']) = 'number' then r || jsonb_build_array(was #> array['rows', k, '2']) else r end), '{}') from jsonb_each(o -> 'rows') e(k, r))) end $$;
revoke all on function app.tanpa_rm(jsonb), app.kekal_rm(jsonb, jsonb) from public, anon, authenticated;

-- Only cells that changed in the sheet since the last copy are written, so edits made in the app stay until the sheet cell changes.
create or replace function public.sync_save(secret text, tabs jsonb, test boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare t jsonb; d text; x jsonb; p text; b text; cfg jsonb; sv jsonb; sa jsonb; old jsonb; pv jsonb; pa jsonb; c jsonb; k text; n int := 0; diff jsonb := '[]'; st jsonb;
begin
  perform app.rahsia(secret);
  select doc into cfg from app.docs where path = 'config/main';
  for t in select * from jsonb_array_elements(tabs) loop
    b := t ->> 'branch';
    for d, x in select * from jsonb_each(coalesce(t -> 'days', '{}')) loop
      p := 'entries/' || d || '_' || b; sv := '{}'; sa := '{}'; old := '{}'; pv := '{}'; pa := '{}';
      select s.v, s.att into sv, sa from app.sheet_seen s where s.path = p; sv := coalesce(sv, '{}'); sa := coalesce(sa, '{}');
      if sv = x -> 'v' and sa = x -> 'att' then continue; end if;
      select doc into old from app.docs where path = p for update; old := coalesce(old, '{}');
      for k in select jsonb_object_keys(sv || (x -> 'v')) loop
        if x -> 'v' ? k then
          if sv -> k is distinct from x -> 'v' -> k and app.tanpa_rm(old -> 'v' -> k) is distinct from x -> 'v' -> k then
            pv := pv || jsonb_build_object(k, app.kekal_rm(x -> 'v' -> k, old -> 'v' -> k)); end if;
        -- Emptied in the sheet: empty it here too, unless the app holds a different figure.
        elsif old -> 'v' -> k = sv -> k or (jsonb_typeof(sv -> k) = 'object' and app.tanpa_rm(old -> 'v' -> k) = sv -> k) then pv := pv || jsonb_build_object(k, null);
        end if;
      end loop;
      for k in select jsonb_object_keys(sa || (x -> 'att')) loop
        -- Leave set in the app is kept.
        if coalesce(old -> 'att' ->> k, '') in ('', coalesce(sa ->> k, '')) and coalesce(old -> 'att' ->> k, '') <> coalesce(x -> 'att' ->> k, '') then
          pa := pa || jsonb_build_object(k, coalesce(x -> 'att' ->> k, '')); end if;
      end loop;
      if pv <> '{}' or pa <> '{}' then
        n := n + 1;
        if test then diff := diff || jsonb_build_object('path', p, 'v', pv, 'att', pa, 'was', (select coalesce(jsonb_object_agg(e.k, old -> 'v' -> e.k), '{}') from jsonb_object_keys(pv) e(k)));
        else
          c := app.bersih(cfg, b, jsonb_build_object('v', pv, 'att', pa, 'last', jsonb_build_object('by', 'Google Sheet')));
          insert into app.docs(path, month, branch, updated, doc) values (p, left(d, 7), b, app.ms(), jsonb_build_object('date', d, 'month', left(d, 7), 'branch', b) || c)
          on conflict (path) do update set updated = app.ms(), doc = app.docs.doc || jsonb_build_object(
            'v', coalesce(app.docs.doc -> 'v', '{}') || (c -> 'v'), 'att', coalesce(app.docs.doc -> 'att', '{}') || (c -> 'att'), 'last', c -> 'last');
        end if;
      end if;
      if not test then insert into app.sheet_seen values (p, x -> 'v', x -> 'att') on conflict (path) do update set v = excluded.v, att = excluded.att; end if;
    end loop;
  end loop;
  if test then return jsonb_build_object('changed', n, 'diff', diff, 'tabs', (select jsonb_agg(e - 'days') from jsonb_array_elements(tabs) e)); end if;
  if jsonb_array_length(tabs) > 0 then
    st := jsonb_build_object('at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'errors', (select coalesce(jsonb_agg((e ->> 'branch') || ' ' || (e ->> 'month') || ': ' || (e ->> 'error')), '[]') from jsonb_array_elements(tabs) e where e ? 'error'),
      'bad', (select coalesce(jsonb_agg((e ->> 'branch') || ', ' || w), '[]') from jsonb_array_elements(tabs) e, jsonb_array_elements_text(coalesce(e -> 'bad', '[]')) w));
    if st -> 'errors' = '[]' then st := st || jsonb_build_object('ok', st -> 'at'); end if;
    insert into app.docs values ('manager/sync', '', '', app.ms(), st) on conflict (path) do update set doc = app.docs.doc || excluded.doc, updated = excluded.updated;
  end if;
  return jsonb_build_object('changed', n);
end $$;
revoke all on function public.sync_read(text, text), public.sync_save(text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.sync_read(text, text), public.sync_save(text, jsonb, boolean) to service_role;
