-- Platform foundation, part 2: modules, per-user access, per-customer pricing, document numbering.
-- Run AFTER 01_schema_base.sql. Additive: it does not change the existing tables' data.

-- ---------- module catalogue (you edit prices per customer later) ----------
create table if not exists modules (
  key           text primary key check (key ~ '^[a-z0-9_]{1,20}$'),
  name          text not null,
  description   text,
  default_price numeric(10,2) not null default 0,   -- per month, in rupees; the starting price for new customers
  sort          int not null default 0
);
insert into modules(key, name, description, default_price, sort) values
 ('quotes',   'Quotation & Shop',   'Customers, quotations and orders',                       199, 1),
 ('invoices', 'Invoices & Dues',    'GST invoices, receipts and payment dues',                499, 2),
 ('po',       'PO & Purse',         'Customer POs, order steps, vendor POs and profit purse', 699, 3),
 ('stock',    'Inventory & Stock',  'Material register with unique numbers and stock ledger', 699, 4),
 ('sales',    'Sales & Reports',    'Sales register, date-range tables and dashboards',       399, 5),
 ('accounts', 'Accounts',           'Ledgers, vouchers, payables, receivables, GST summary',  999, 6)
on conflict (key) do nothing;

-- which modules each organisation has, and what each costs that customer per month
create table if not exists org_modules (
  org_id      uuid not null references organisations(id) on delete cascade,
  module_key  text not null references modules(key),
  enabled     boolean not null default true,
  price_month numeric(10,2) not null default 0,
  note        text,
  primary key (org_id, module_key)
);

-- richer people: name, and what each person may do in each module
alter table members add column if not exists full_name text;
alter table members drop constraint if exists members_role_check;
alter table members add constraint members_role_check check (role in ('owner','manager','operator','staff'));
create table if not exists member_modules (
  user_id    uuid not null references members(user_id) on delete cascade,
  module_key text not null references modules(key),
  level      text not null check (level in ('view','edit','full')),
  primary key (user_id, module_key)
);

-- numbering series: prefix + financial year + running number, per organisation
create table if not exists number_series (
  org_id  uuid not null references organisations(id) on delete cascade,
  key     text not null check (key ~ '^[a-z0-9_]{1,20}$'),
  fy      text not null,
  prefix  text not null,
  pad     int  not null default 4,
  last_no int  not null default 0,
  primary key (org_id, key, fy)
);

alter table modules        enable row level security;
alter table org_modules    enable row level security;
alter table member_modules enable row level security;
alter table number_series  enable row level security;

drop policy if exists modules_read on modules;
create policy modules_read on modules for select to authenticated using (true);
drop policy if exists orgmod_read on org_modules;
create policy orgmod_read on org_modules for select to authenticated using ( org_id = my_org_id() or is_super() );
drop policy if exists mm_read on member_modules;
create policy mm_read on member_modules for select to authenticated
  using ( user_id = auth.uid() or is_super()
          or exists (select 1 from members me where me.user_id = auth.uid() and me.role = 'owner' and me.active
                     and me.org_id = (select m.org_id from members m where m.user_id = member_modules.user_id)) );
drop policy if exists numser_read on number_series;
create policy numser_read on number_series for select to authenticated using ( org_id = my_org_id() or is_super() );

grant select on modules, org_modules, member_modules, number_series to authenticated;

-- ---------- access check used by every module's rules ----------
-- need: 'view' < 'edit' < 'full'. Owner has full access to every module the organisation has switched on.
create or replace function lvl(x text) returns int language sql immutable as $$
  select case x when 'view' then 1 when 'edit' then 2 when 'full' then 3 else 0 end $$;

create or replace function can_access(p_module text, p_need text default 'view') returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    is_super()
    or exists (
      select 1
      from members m
      join org_modules om on om.org_id = m.org_id and om.module_key = p_module and om.enabled
      left join member_modules mm on mm.user_id = m.user_id and mm.module_key = p_module
      where m.user_id = auth.uid() and m.active and org_live(m.org_id)
        and ( m.role = 'owner' or lvl(mm.level) >= lvl(p_need) )
    ), false);
$$;

-- The home screen: the modules this person can open, with their level.
create or replace function my_modules() returns table (module_key text, name text, description text, level text, sort int)
language sql stable security definer set search_path = public as $$
  select mo.key, mo.name, mo.description,
         case when m.role = 'owner' then 'full' else mm.level end,
         mo.sort
  from members m
  join org_modules om on om.org_id = m.org_id and om.enabled
  join modules mo on mo.key = om.module_key
  left join member_modules mm on mm.user_id = m.user_id and mm.module_key = om.module_key
  where m.user_id = auth.uid() and m.active and org_live(m.org_id)
    and ( m.role = 'owner' or mm.level is not null )
  order by mo.sort;
$$;

-- What this customer pays per month, per module (shown on their Billing tab).
create or replace function my_billing() returns table (module_key text, name text, price_month numeric, total numeric, paid_until date, days_left int)
language sql stable security definer set search_path = public as $$
  select mo.key, mo.name, om.price_month,
         sum(om.price_month) over (),
         o.paid_until, (o.paid_until - current_date)
  from members m
  join organisations o on o.id = m.org_id
  join org_modules om on om.org_id = o.id and om.enabled
  join modules mo on mo.key = om.module_key
  where m.user_id = auth.uid() and m.active and m.role = 'owner'
  order by mo.sort;
$$;

-- ---------- numbering: MAT-2627-0001 ----------
create or replace function fy_label(d date default current_date) returns text
language sql immutable as $$
  select case when extract(month from d) >= 4
              then to_char(d, 'YY') || to_char(d + interval '1 year', 'YY')
              else to_char(d - interval '1 year', 'YY') || to_char(d, 'YY') end $$;

create or replace function next_number(p_key text, p_prefix text default null, p_date date default current_date) returns text
language plpgsql security definer set search_path = public as $$
declare oid uuid; f text; n int; pf text; pd int;
begin
  oid := my_org_id();
  if oid is null or not org_live(oid) then raise exception 'no access'; end if;
  if p_key is null or p_key !~ '^[a-z0-9_]{1,20}$' then raise exception 'bad series'; end if;
  f := fy_label(p_date);
  insert into number_series(org_id, key, fy, prefix)
    values (oid, p_key, f, upper(coalesce(p_prefix, p_key)))
    on conflict (org_id, key, fy) do nothing;
  update number_series set last_no = last_no + 1
   where org_id = oid and key = p_key and fy = f
   returning last_no, prefix, pad into n, pf, pd;
  return pf || '/' || f || '/' || lpad(n::text, pd, '0');
end $$;

-- ---------- admin functions (provider) ----------
create or replace function admin_set_module(p_org uuid, p_module text, p_enabled boolean, p_price numeric default null) returns void
language plpgsql security definer set search_path = public as $$
declare dp numeric;
begin
  perform admin_check();
  select default_price into dp from modules where key = p_module;
  if not found then raise exception 'unknown module'; end if;
  insert into org_modules(org_id, module_key, enabled, price_month)
    values (p_org, p_module, p_enabled, coalesce(p_price, dp))
  on conflict (org_id, module_key) do update
    set enabled = excluded.enabled, price_month = coalesce(p_price, org_modules.price_month);
  insert into audit_log(user_id, org_id, action, detail)
    values (auth.uid(), p_org, 'module', jsonb_build_object('module', p_module, 'enabled', p_enabled, 'price', p_price));
end $$;

create or replace function admin_org_modules(p_org uuid) returns table (module_key text, name text, enabled boolean, price_month numeric, default_price numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return query
  select mo.key, mo.name, coalesce(om.enabled, false), coalesce(om.price_month, mo.default_price), mo.default_price
  from modules mo left join org_modules om on om.module_key = mo.key and om.org_id = p_org
  order by mo.sort;
end $$;

create or replace function admin_org_members(p_org uuid) returns table (user_id uuid, email text, full_name text, role text, active boolean, access jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return query
  select m.user_id, m.email, m.full_name, m.role, m.active,
         coalesce((select jsonb_object_agg(mm.module_key, mm.level) from member_modules mm where mm.user_id = m.user_id), '{}'::jsonb)
  from members m where m.org_id = p_org order by m.created_at;
end $$;

-- Give or change one person's access to one module ('none' removes it). Provider, or the shop owner for their own people.
create or replace function set_member_access(p_user uuid, p_module text, p_level text) returns void
language plpgsql security definer set search_path = public as $$
declare tgt members%rowtype; me members%rowtype;
begin
  select * into tgt from members where user_id = p_user;
  if not found then raise exception 'unknown user'; end if;
  if not is_super() then
    select * into me from members where user_id = auth.uid() and active;
    if not found or me.role <> 'owner' or me.org_id <> tgt.org_id then raise exception 'not allowed'; end if;
    if not exists (select 1 from org_modules where org_id = tgt.org_id and module_key = p_module and enabled) then
      raise exception 'module not available to this organisation';
    end if;
  end if;
  if p_level = 'none' then
    delete from member_modules where user_id = p_user and module_key = p_module;
  else
    insert into member_modules(user_id, module_key, level) values (p_user, p_module, p_level)
    on conflict (user_id, module_key) do update set level = excluded.level;
  end if;
  insert into audit_log(user_id, org_id, action, detail)
    values (auth.uid(), tgt.org_id, 'access', jsonb_build_object('user', p_user, 'module', p_module, 'level', p_level));
end $$;

-- Used ONLY by the admin-users edge function (service role): attach a freshly created login to an organisation.
create or replace function service_attach_member(p_user uuid, p_org uuid, p_email text, p_name text, p_role text, p_access jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare k text; v text;
begin
  if p_role not in ('owner','manager','staff') then raise exception 'bad role'; end if;
  insert into members(user_id, org_id, role, email, full_name) values (p_user, p_org, p_role, p_email, p_name);
  for k, v in select * from jsonb_each_text(coalesce(p_access, '{}'::jsonb)) loop
    if v in ('view','edit','full') then
      insert into member_modules(user_id, module_key, level) values (p_user, k, v);
    end if;
  end loop;
end $$;

-- ---------- permissions ----------
revoke all on function service_attach_member(uuid,uuid,text,text,text,jsonb) from public, anon, authenticated;
revoke all on function admin_set_module(uuid,text,boolean,numeric), admin_org_modules(uuid), admin_org_members(uuid) from public, anon;
revoke all on function set_member_access(uuid,text,text) from public, anon;
grant execute on function can_access(text,text), my_modules(), my_billing(), next_number(text,text,date), fy_label(date), lvl(text) to authenticated;
grant execute on function admin_set_module(uuid,text,boolean,numeric), admin_org_modules(uuid), admin_org_members(uuid), set_member_access(uuid,text,text) to authenticated;

-- A newly created organisation gets every module switched ON at its default price, so you only switch off what they did not buy.
create or replace function admin_new_org2(p_name text, p_trial_days int default 14, p_modules text[] default null) returns text
language plpgsql security definer set search_path = public as $$
declare c text; oid uuid; k text;
begin
  perform admin_check();
  c := admin_new_org(p_name, p_trial_days);
  select org_id into oid from invites where code = c;
  for k in select key from modules loop
    perform admin_set_module(oid, k, (p_modules is null or k = any(p_modules)), null);
  end loop;
  return c;
end $$;
revoke all on function admin_new_org2(text,int,text[]) from public, anon;
grant execute on function admin_new_org2(text,int,text[]) to authenticated;
grant execute on function service_attach_member(uuid,uuid,text,text,text,jsonb) to service_role;
