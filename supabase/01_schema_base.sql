-- Quote Desk SaaS: database schema for Supabase (Postgres).
-- Run once in Supabase > SQL Editor. Safe to read top to bottom.
-- Model: every shop is an "organisation". Its whole app state is one JSON document in org_data.
-- Row level security makes sure a user can only touch their own organisation, and only while it is paid up.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table if not exists organisations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  plan        text not null default 'standard',
  paid_until  date not null default (current_date + 14),   -- 14 day free trial by default
  grace_days  int  not null default 5,                     -- days after paid_until before access stops
  suspended   boolean not null default false,              -- manual kill switch
  features    jsonb not null default '{}'::jsonb,
  notes       text,
  created_at  timestamptz not null default now()
);

create table if not exists members (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  org_id     uuid not null references organisations(id) on delete cascade,
  role       text not null default 'operator' check (role in ('owner','manager','operator')),
  active     boolean not null default true,
  email      text,
  created_at timestamptz not null default now()
);
create index if not exists members_org on members(org_id);

-- One row per shop per product ("app"), e.g. 'tracker' or 'quote'. Created on first sign-in via ensure_data().
create table if not exists org_data (
  org_id     uuid not null references organisations(id) on delete cascade,
  app        text not null default 'quote' check (app ~ '^[a-z0-9_]{1,20}$'),
  data       jsonb not null default '{}'::jsonb,
  version    int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (org_id, app)
);

create table if not exists invites (
  code       text primary key,
  org_id     uuid not null references organisations(id) on delete cascade,
  role       text not null default 'operator' check (role in ('owner','manager','operator')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '14 days'),
  used_by    uuid,
  used_at    timestamptz
);

create table if not exists payments (
  id         bigserial primary key,
  org_id     uuid not null references organisations(id) on delete cascade,
  amount     numeric(12,2) not null default 0,
  months     int not null default 1,
  paid_on    date not null default current_date,
  reference  text,
  created_at timestamptz not null default now()
);

create table if not exists super_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists audit_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  user_id uuid,
  org_id  uuid,
  action  text not null,
  detail  jsonb
);

-- ---------- helper functions ----------
create or replace function is_super() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from super_admins where user_id = auth.uid());
$$;

create or replace function my_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from members where user_id = auth.uid() and active limit 1;
$$;

create or replace function org_live(oid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from organisations o
    where o.id = oid and not o.suspended and o.paid_until + o.grace_days >= current_date
  );
$$;

-- ---------- row level security ----------
alter table organisations enable row level security;
alter table members       enable row level security;
alter table org_data      enable row level security;
alter table invites       enable row level security;
alter table payments      enable row level security;
alter table super_admins  enable row level security;
alter table audit_log     enable row level security;

-- Shop data: only own org, only while live. Super admin can read for support/export.
drop policy if exists org_data_read on org_data;
create policy org_data_read on org_data for select to authenticated
  using ( (org_id = my_org_id() and org_live(org_id)) or is_super() );

drop policy if exists org_data_write on org_data;
create policy org_data_write on org_data for update to authenticated
  using ( org_id = my_org_id() and org_live(org_id) )
  with check ( org_id = my_org_id() and org_live(org_id) );

-- Everything else is read only for super admin; changes go through the functions below.
drop policy if exists org_read on organisations;
create policy org_read on organisations for select to authenticated using ( is_super() );
drop policy if exists members_read on members;
create policy members_read on members for select to authenticated using ( is_super() );
drop policy if exists invites_read on invites;
create policy invites_read on invites for select to authenticated using ( is_super() );
drop policy if exists payments_read on payments;
create policy payments_read on payments for select to authenticated using ( is_super() );
drop policy if exists audit_read on audit_log;
create policy audit_read on audit_log for select to authenticated using ( is_super() );
-- super_admins: no policy = nobody can read it directly (is_super() is security definer).

-- Version counter and audit stamp on every shop-data save (optimistic concurrency).
create or replace function org_data_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.version    := old.version + 1;
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.org_id     := old.org_id;
  new.app        := old.app;
  return new;
end $$;
drop trigger if exists org_data_stamp on org_data;
create trigger org_data_stamp before update on org_data for each row execute function org_data_stamp();

-- ---------- functions the app calls ----------
-- Status of my own organisation (works even when suspended, so the app can show why).
create or replace function my_status() returns table (
  org_id uuid, org_name text, role text, paid_until date, grace_days int,
  suspended boolean, live boolean, days_left int, features jsonb
) language sql stable security definer set search_path = public as $$
  select o.id, o.name, m.role, o.paid_until, o.grace_days, o.suspended,
         (not o.suspended and o.paid_until + o.grace_days >= current_date),
         (o.paid_until - current_date),
         o.features
  from members m
  join organisations o on o.id = m.org_id
  where m.user_id = auth.uid() and m.active
  limit 1;
$$;

-- Creates this shop's data row for a product the first time it is opened (only while the shop is paid up).
create or replace function ensure_data(p_app text) returns void
language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  oid := my_org_id();
  if oid is null or not org_live(oid) then raise exception 'no access'; end if;
  if p_app is null or p_app !~ '^[a-z0-9_]{1,20}$' then raise exception 'bad app name'; end if;
  insert into org_data(org_id, app) values (oid, p_app) on conflict do nothing;
end $$;

-- A new user joins an organisation with an invite code.
create or replace function claim_invite(p_code text, p_email text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then raise exception 'already a member'; end if;
  select * into inv from invites where code = upper(trim(p_code)) for update;
  if not found or inv.used_by is not null or inv.expires_at < now() then
    raise exception 'invalid or expired invite code';
  end if;
  insert into members(user_id, org_id, role, email) values (auth.uid(), inv.org_id, inv.role, p_email);
  update invites set used_by = auth.uid(), used_at = now() where code = inv.code;
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), inv.org_id, 'claim_invite', jsonb_build_object('role', inv.role));
  return inv.org_id;
end $$;

-- ---------- super admin functions ----------
create or replace function admin_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin if not is_super() then raise exception 'admin only'; end if; end $$;

create or replace function admin_overview() returns table (
  id uuid, name text, plan text, paid_until date, days_left int, grace_days int, suspended boolean,
  live boolean, users bigint, last_saved timestamptz, notes text, created_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return query
  select o.id, o.name, o.plan, o.paid_until, (o.paid_until - current_date), o.grace_days, o.suspended,
         (not o.suspended and o.paid_until + o.grace_days >= current_date),
         (select count(*) from members m where m.org_id = o.id and m.active),
         (select max(d.updated_at) from org_data d where d.org_id = o.id), o.notes, o.created_at
  from organisations o
  order by o.created_at desc;
end $$;

create or replace function admin_new_org(p_name text, p_trial_days int default 14) returns text
language plpgsql security definer set search_path = public as $$
declare oid uuid; c text;
begin
  perform admin_check();
  insert into organisations(name, paid_until) values (trim(p_name), current_date + greatest(p_trial_days, 0)) returning id into oid;
  c := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into invites(code, org_id, role) values (c, oid, 'owner');
  insert into audit_log(user_id, org_id, action) values (auth.uid(), oid, 'new_org');
  return c;
end $$;

create or replace function admin_new_invite(p_org uuid, p_role text default 'operator') returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  perform admin_check();
  c := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into invites(code, org_id, role) values (c, p_org, p_role);
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), p_org, 'new_invite', jsonb_build_object('role', p_role));
  return c;
end $$;

create or replace function admin_record_payment(p_org uuid, p_amount numeric, p_months int default 1, p_ref text default null) returns date
language plpgsql security definer set search_path = public as $$
declare nd date;
begin
  perform admin_check();
  update organisations
     set paid_until = (greatest(paid_until, current_date) + make_interval(months => greatest(p_months, 1)))::date
   where id = p_org returning paid_until into nd;
  if nd is null then raise exception 'unknown organisation'; end if;
  insert into payments(org_id, amount, months, reference) values (p_org, p_amount, greatest(p_months,1), p_ref);
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), p_org, 'payment', jsonb_build_object('amount', p_amount, 'months', p_months));
  return nd;
end $$;

create or replace function admin_extend(p_org uuid, p_days int) returns date
language plpgsql security definer set search_path = public as $$
declare nd date;
begin
  perform admin_check();
  update organisations set paid_until = paid_until + p_days where id = p_org returning paid_until into nd;
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), p_org, 'extend', jsonb_build_object('days', p_days));
  return nd;
end $$;

create or replace function admin_set_suspended(p_org uuid, p_value boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform admin_check();
  update organisations set suspended = p_value where id = p_org;
  insert into audit_log(user_id, org_id, action, detail) values (auth.uid(), p_org, 'suspend', jsonb_build_object('value', p_value));
end $$;

create or replace function admin_set_member_active(p_user uuid, p_value boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform admin_check();
  update members set active = p_value where user_id = p_user;
end $$;

-- ---------- permissions ----------
revoke all on all tables in schema public from anon, authenticated;
grant select on organisations, members, invites, payments, audit_log to authenticated;
grant select, update on org_data to authenticated;
revoke all on function admin_check(), admin_overview(), admin_new_org(text,int), admin_new_invite(uuid,text),
  admin_record_payment(uuid,numeric,int,text), admin_extend(uuid,int), admin_set_suspended(uuid,boolean),
  admin_set_member_active(uuid,boolean) from public, anon;
grant execute on function is_super(), my_status(), claim_invite(text,text), ensure_data(text) to authenticated;
grant execute on function admin_overview(), admin_new_org(text,int), admin_new_invite(uuid,text),
  admin_record_payment(uuid,numeric,int,text), admin_extend(uuid,int), admin_set_suspended(uuid,boolean),
  admin_set_member_active(uuid,boolean) to authenticated;
-- (the admin_* functions all start with admin_check(), so a normal user calling them just gets "admin only")

-- ---------- make yourself the super admin (run AFTER you sign up once in the app) ----------
-- insert into super_admins(user_id) select id from auth.users where email = 'YOU@EXAMPLE.COM';
