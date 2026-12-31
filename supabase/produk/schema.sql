-- Product sales 2027: database, access rules and save checks.
-- Tables live in the private schema "produk", which the web API does not expose.
-- The website can only call produk_baca() and produk_simpan(); both check the personal link's token first.
create schema if not exists produk;
revoke all on schema produk from public;

create table if not exists produk.people(
  id text primary key, name text not null, branch text not null check (branch in ('hq','ipoh','kb','jb')),
  mgr boolean not null default false, active boolean not null default true,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''));
create table if not exists produk.products(
  id text primary key, cat text not null, name text not null, colours text[] not null default '{}',
  sort int not null default 1000, active boolean not null default true, unique (cat, name));
-- One figure per box. person is '' for channels the whole branch shares.
create table if not exists produk.sales(
  day date not null, branch text not null, channel text not null, person text not null default '',
  product text not null references produk.products(id), colour text not null default '',
  qty int not null check (qty between 1 and 100000), by text not null, at timestamptz not null default now(),
  primary key (day, branch, channel, person, product, colour));
-- Who has reported each day. none = "no sales today".
create table if not exists produk.done(
  day date not null, person text not null references produk.people(id), none boolean not null default false,
  at timestamptz not null default now(), primary key (day, person));
-- Every change to a figure, so a mistake can be traced and put back.
create table if not exists produk.log(
  at timestamptz not null default now(), by text, day date, branch text, channel text, person text, product text, colour text, was int, qty int);
alter table produk.people enable row level security;
alter table produk.products enable row level security;
alter table produk.sales enable row level security;
alter table produk.done enable row level security;
alter table produk.log enable row level security;

create or replace function produk.today() returns date language sql stable set search_path = '' as
$$ select (now() at time zone 'Asia/Kuala_Lumpur')::date $$;

create or replace function produk.who(token text) returns produk.people language plpgsql volatile set search_path = '' as $$
declare p produk.people;
begin
  select * into p from produk.people x where x.token = who.token and x.active;
  if p.id is null then perform pg_sleep(0.7); raise exception 'LINK'; end if;
  return p;
end $$;

-- Read. req = {token, op: 'me' | 'day' | 'report', day, branch, month}
create or replace function public.produk_baca(req jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me produk.people := produk.who(req ->> 'token'); op text := req ->> 'op'; b text; d date; m date; pm date; cut int;
begin
  if op = 'me' then
    return jsonb_build_object(
      'me', jsonb_build_object('id', me.id, 'name', me.name, 'branch', me.branch, 'mgr', me.mgr), 'today', produk.today(),
      'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'branch', p.branch, 'mgr', p.mgr, 'active', p.active)
        || case when me.mgr then jsonb_build_object('token', p.token) else '{}' end order by p.branch, p.name)
        from produk.people p where me.mgr or p.branch = me.branch),
      'products', (select coalesce(jsonb_agg(to_jsonb(p) order by p.sort, p.name), '[]') from produk.products p));
  elsif op = 'day' then
    b := case when me.mgr then coalesce(req ->> 'branch', me.branch) else me.branch end; d := (req ->> 'day')::date;
    return jsonb_build_object(
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('channel', s.channel, 'person', s.person, 'product', s.product, 'colour', s.colour, 'qty', s.qty, 'by', s.by)), '[]')
        from produk.sales s where s.day = d and s.branch = b),
      'done', (select coalesce(jsonb_agg(jsonb_build_object('person', x.person, 'none', x.none)), '[]')
        from produk.done x join produk.people p on p.id = x.person where x.day = d and p.branch = b));
  elsif op = 'report' then
    if coalesce(req ->> 'month', '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'DATA'; end if;
    m := (req ->> 'month' || '-01')::date; pm := (m - interval '1 month')::date;
    -- The current month is compared with the same days of the month before.
    cut := case when m = date_trunc('month', produk.today())::date then extract(day from produk.today())::int else 31 end;
    return jsonb_build_object('month', req ->> 'month', 'prev', to_char(pm, 'YYYY-MM'), 'cut', cut,
      'rows', (select coalesce(jsonb_agg(jsonb_build_array(x.cur, x.branch, x.channel, x.person, x.product, x.colour, x.q)), '[]') from (
        select (s.day >= m)::int cur, s.branch, s.channel, s.person, s.product, s.colour, sum(s.qty) q from produk.sales s
        where s.day >= pm and s.day < m + interval '1 month' and (s.day >= m or extract(day from s.day) <= cut) and (me.mgr or s.branch = me.branch)
        group by 1, 2, 3, 4, 5, 6) x),
      'daily', (select coalesce(jsonb_agg(jsonb_build_array(x.d, x.branch, x.channel, x.product, x.q)), '[]') from (
        select extract(day from s.day)::int d, s.branch, s.channel, s.product, sum(s.qty) q from produk.sales s
        where s.day >= m and s.day < m + interval '1 month' and (me.mgr or s.branch = me.branch) group by 1, 2, 3, 4) x),
      'trend', (select coalesce(jsonb_agg(jsonb_build_array(x.mm, x.branch, x.channel, x.product, x.q)), '[]') from (
        select to_char(s.day, 'YYYY-MM') mm, s.branch, s.channel, s.product, sum(s.qty) q from produk.sales s
        where s.day >= m - interval '11 months' and s.day < m + interval '1 month' and (me.mgr or s.branch = me.branch) group by 1, 2, 3, 4) x),
      'done', (select coalesce(jsonb_agg(jsonb_build_array(extract(day from x.day)::int, x.person, x.none)), '[]')
        from produk.done x join produk.people p on p.id = x.person
        where x.day >= m and x.day < m + interval '1 month' and (me.mgr or p.branch = me.branch)));
  end if;
  raise exception 'DATA';
end $$;

-- Save. req = {token, op: 'sales' | 'none' | 'person' | 'product', ...}
create or replace function public.produk_simpan(req jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me produk.people := produk.who(req ->> 'token'); op text := req ->> 'op'; d date; b text; x jsonb; ch text; per text; pr produk.products;
  col text; q int; old int; f text; tgt produk.people; cols text[];
begin
  if length(req::text) > 200000 then raise exception 'DATA'; end if;
  if op in ('sales', 'none') then
    d := (req ->> 'day')::date; b := case when me.mgr then coalesce(req ->> 'branch', me.branch) else me.branch end;
    if d is null or d > produk.today() or d < date '2026-12-01' or b not in ('hq','ipoh','kb','jb') then raise exception 'DATA'; end if;
  end if;

  if op = 'sales' then
    -- One save at a time for a branch and day, so two phones can't overwrite each other unnoticed.
    perform pg_advisory_xact_lock(hashtext('produk' || d::text || b));
    if jsonb_typeof(req -> 'cells') is distinct from 'array' then raise exception 'DATA'; end if;
    for x in select * from jsonb_array_elements(req -> 'cells') loop
      ch := x ->> 'channel'; per := coalesce(x ->> 'person', ''); col := coalesce(x ->> 'colour', ''); q := coalesce((x ->> 'qty')::int, 0);
      if q < 0 or q > 100000 then raise exception 'DATA'; end if;
      if ch in ('walkin','shopee','ttshop','lazada','website') then
        if per <> '' then raise exception 'DATA'; end if;
      elsif ch in ('personal','booth','bulk') then
        if not me.mgr and per <> me.id then raise exception 'AKSES'; end if;
        if not exists (select 1 from produk.people p where p.id = per and p.branch = b) then raise exception 'DATA'; end if;
      else raise exception 'DATA';
      end if;
      select * into pr from produk.products p where p.id = x ->> 'product';
      if pr.id is null then raise exception 'DATA'; end if;
      select s.qty into old from produk.sales s where s.day = d and s.branch = b and s.channel = ch and s.person = per and s.product = pr.id and s.colour = col;
      if old is null and not (case when pr.colours = '{}' then col = '' else col = any(pr.colours) end) then raise exception 'DATA'; end if;
      if coalesce(old, 0) <> coalesce((x ->> 'was')::int, 0) then raise exception 'BERUBAH'; end if;
      if coalesce(old, 0) = q then continue; end if;
      if q = 0 then delete from produk.sales s where s.day = d and s.branch = b and s.channel = ch and s.person = per and s.product = pr.id and s.colour = col;
      else insert into produk.sales values (d, b, ch, per, pr.id, col, q, me.id, now())
        on conflict (day, branch, channel, person, product, colour) do update set qty = excluded.qty, by = excluded.by, at = excluded.at;
      end if;
      insert into produk.log values (now(), me.id, d, b, ch, per, pr.id, col, old, q);
      -- Filling in someone's own box counts as their report; a shared box counts for whoever filled it in.
      per := case when per = '' then me.id else per end;
      insert into produk.done values (d, per, false, now()) on conflict (day, person) do update set none = false, at = now();
    end loop;
    return public.produk_baca(jsonb_build_object('token', me.token, 'op', 'day', 'day', d, 'branch', b));
  elsif op = 'none' then
    insert into produk.done values (d, me.id, true, now()) on conflict (day, person) do nothing;
    return public.produk_baca(jsonb_build_object('token', me.token, 'op', 'day', 'day', d, 'branch', b));
  end if;

  if not me.mgr then raise exception 'AKSES'; end if;
  if op = 'person' then
    f := nullif(trim(left(req ->> 'name', 40)), '');
    if req ? 'id' then
      select * into tgt from produk.people p where p.id = req ->> 'id';
      if tgt.id is null then raise exception 'DATA'; end if;
      -- The manager can't lock themself out.
      if tgt.id = me.id and (req ->> 'active')::boolean is false then raise exception 'DATA'; end if;
      update produk.people p set name = coalesce(f, p.name), branch = coalesce(req ->> 'branch', p.branch), active = coalesce((req ->> 'active')::boolean, p.active),
        token = case when req -> 'newlink' = 'true' then replace(gen_random_uuid()::text, '-', '') else p.token end where p.id = tgt.id;
      if tgt.id = me.id then select * into me from produk.people p where p.id = me.id; end if;
    else
      if f is null then raise exception 'DATA'; end if;
      insert into produk.people(id, name, branch) values ('p' || left(replace(gen_random_uuid()::text, '-', ''), 10), f, req ->> 'branch');
    end if;
  elsif op = 'product' then
    f := nullif(trim(left(req ->> 'name', 60)), '');
    if req ? 'colours' then
      select coalesce(array_agg(c order by n), '{}') into cols from (
        select distinct on (lower(trim(e))) trim(left(e, 40)) c, n from jsonb_array_elements_text(req -> 'colours') with ordinality t(e, n) where trim(e) <> '' order by lower(trim(e)), n) y;
    end if;
    if req ? 'id' then
      update produk.products p set name = coalesce(f, p.name), active = coalesce((req ->> 'active')::boolean, p.active), colours = coalesce(cols, p.colours) where p.id = req ->> 'id';
      if not found then raise exception 'DATA'; end if;
    else
      if f is null or nullif(trim(req ->> 'cat'), '') is null then raise exception 'DATA'; end if;
      insert into produk.products(id, cat, name, colours, sort)
        values ('x' || left(replace(gen_random_uuid()::text, '-', ''), 10), trim(left(req ->> 'cat', 40)), f, coalesce(cols, '{}'),
          coalesce((select max(p.sort) + 1 from produk.products p where p.cat = trim(req ->> 'cat')), 9000));
    end if;
  else raise exception 'DATA';
  end if;
  return public.produk_baca(jsonb_build_object('token', me.token, 'op', 'me'));
end $$;

revoke all on all tables in schema produk from public, anon, authenticated;
revoke all on all functions in schema produk from public, anon, authenticated;
revoke all on function public.produk_baca(jsonb), public.produk_simpan(jsonb) from public, anon, authenticated;
grant execute on function public.produk_baca(jsonb), public.produk_simpan(jsonb) to anon, authenticated;
