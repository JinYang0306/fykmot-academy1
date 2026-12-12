-- FYKMOT long-term platform: multi-year camps, resources, admin roles and audit history.
-- Apply AFTER 0001_init.sql in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'FYKMOT Administrator',
  created_at timestamptz not null default now()
);

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.platform_admins where user_id=auth.uid());
$$;

create table if not exists public.camps (
  id uuid primary key default gen_random_uuid(),
  year integer not null check (year between 2000 and 2200),
  title text not null,
  slug text not null unique,
  description text not null default '',
  status text not null default 'draft' check (status in ('draft','published','archived')),
  starts_on date,
  ends_on date,
  registration_url text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index if not exists camps_year_idx on public.camps(year desc);
create index if not exists camps_status_idx on public.camps(status);

alter table public.rooms add column if not exists camp_id uuid references public.camps(id) on delete set null;
alter table public.game_sessions add column if not exists camp_id uuid references public.camps(id) on delete set null;

create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid references public.camps(id) on delete set null,
  title text not null,
  description text not null default '',
  resource_type text not null default 'worksheet' check (resource_type in ('notes','worksheet','solution','video','link','other')),
  url text not null,
  is_published boolean not null default false,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists resources_camp_idx on public.resources(camp_id,sort_order,created_at desc);

create table if not exists public.platform_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists platform_audit_created_idx on public.platform_audit_log(created_at desc);

alter table public.platform_admins enable row level security;
alter table public.camps enable row level security;
alter table public.resources enable row level security;
alter table public.platform_audit_log enable row level security;

-- Public visitors can discover published camps and resources; only manually appointed admins can edit.
drop policy if exists "public read published camps" on public.camps;
create policy "public read published camps" on public.camps for select using(status='published' or public.is_platform_admin());
drop policy if exists "admins manage camps" on public.camps;
create policy "admins manage camps" on public.camps for all using(public.is_platform_admin()) with check(public.is_platform_admin());
drop policy if exists "public read published resources" on public.resources;
create policy "public read published resources" on public.resources for select using(is_published or public.is_platform_admin());
drop policy if exists "admins manage resources" on public.resources;
create policy "admins manage resources" on public.resources for all using(public.is_platform_admin()) with check(public.is_platform_admin());
drop policy if exists "admins read platform audit" on public.platform_audit_log;
create policy "admins read platform audit" on public.platform_audit_log for select using(public.is_platform_admin());
drop policy if exists "admins append platform audit" on public.platform_audit_log;
create policy "admins append platform audit" on public.platform_audit_log for insert with check(public.is_platform_admin() and actor_id=auth.uid());
-- Admin membership is intentionally managed by a trusted owner in SQL, not self-service signup.
revoke all on public.platform_admins from anon, authenticated;
grant execute on function public.is_platform_admin() to anon, authenticated;
grant select on public.camps, public.resources to anon, authenticated;
grant insert,update,delete on public.camps, public.resources to authenticated;
grant select,insert on public.platform_audit_log to authenticated;

-- Public bucket for durable teaching resources (separate from question attachments).
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('camp-resources','camp-resources',true,52428800,array['application/pdf','image/png','image/jpeg','image/webp','video/mp4'])
on conflict(id) do nothing;
drop policy if exists "admins upload camp resources" on storage.objects;
create policy "admins upload camp resources" on storage.objects for insert to authenticated
with check(bucket_id='camp-resources' and public.is_platform_admin());
drop policy if exists "public read camp resources" on storage.objects;
create policy "public read camp resources" on storage.objects for select using(bucket_id='camp-resources');
drop policy if exists "admins update camp resources" on storage.objects;
create policy "admins update camp resources" on storage.objects for update to authenticated
using(bucket_id='camp-resources' and public.is_platform_admin()) with check(bucket_id='camp-resources' and public.is_platform_admin());
drop policy if exists "admins delete camp resources" on storage.objects;
create policy "admins delete camp resources" on storage.objects for delete to authenticated
using(bucket_id='camp-resources' and public.is_platform_admin());

-- Keep a durable event trail when a room changes state. Detailed game answers remain in session snapshots.
create or replace function public.log_room_status_change() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if old.status is distinct from new.status then
    insert into public.platform_audit_log(actor_id,action,entity_type,entity_id,details)
    values(auth.uid(),'room_status_changed','room',new.id,jsonb_build_object('from',old.status,'to',new.status,'room_code',new.room_code));
  end if;
  return new;
end $$;
drop trigger if exists rooms_status_audit on public.rooms;
create trigger rooms_status_audit after update of status on public.rooms
for each row execute function public.log_room_status_change();

-- Ensure a newly created room's state can be resumed after reconnect; clients read this row on join.
comment on table public.camps is 'Multi-year FYKMOT camp archive. Create a new row for each annual edition.';
comment on table public.resources is 'Reusable teaching materials and public camp resources.';
comment on table public.platform_admins is 'Trusted platform administrators; manage membership manually from SQL Editor.';

-- Camp-aware room creation. Replace the initial one-argument signature to avoid RPC overload ambiguity.
drop function if exists public.create_room(text);
create or replace function public.create_room(p_game_mode text default 'buzzer', p_camp_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_room public.rooms; v_code text;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if p_game_mode not in ('buzzer','jeopardy','individual') then raise exception 'Invalid game mode'; end if;
 if p_camp_id is not null and not (public.is_platform_admin() or exists(select 1 from public.camps where id=p_camp_id and status='published')) then
   raise exception 'Camp not found or not available';
 end if;
 loop
   v_code:=lpad((floor(random()*1000000))::int::text,6,'0');
   exit when not exists(select 1 from public.rooms where room_code=v_code);
 end loop;
 insert into public.rooms(room_code,host_id,game_mode,camp_id)
 values(v_code,auth.uid(),p_game_mode,p_camp_id) returning * into v_room;
 insert into public.room_teams(room_id,name,emoji,color) values
 (v_room.id,'Alpha','🔵','#478bd5'),(v_room.id,'Beta','🟡','#d4a52d'),(v_room.id,'Gamma','🟢','#269b70'),(v_room.id,'Delta','🟣','#a477d8');
 insert into public.room_players(id,room_id,display_name,is_host) values(auth.uid(),v_room.id,'Host',true);
 insert into public.game_state(room_id) values(v_room.id);
 return to_jsonb(v_room);
end $$;
grant execute on function public.create_room(text,uuid) to authenticated;
