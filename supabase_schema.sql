-- =============================================================================
-- FJ Cameroun / FJ-Tech — Schema Supabase Harmonise (PostgreSQL + RLS)
-- Script idempotent sans erreur 42883 (text = uuid), organise dans l'ordre :
--   1. Extensions & Fonctions / Triggers
--   2. Tables, Colonnes & Vues
--   3. Index, Contraintes & Triggers
--   4. Activation RLS sur toutes les tables
--   5. Politiques RLS harmonisees (::text = ::text sur tous les identifiants)
--   6. Storage Bucket & Politiques (fj-tech-media)
--   7. Supabase Realtime
-- =============================================================================

-- =============================================================================
-- 1. EXTENSIONS & FONCTIONS HELPERS / TRIGGERS
-- =============================================================================
create extension if not exists pgcrypto;

create or replace function public.is_fj_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and lower(coalesce(u.email, '')) = 'fotsojunior756@gmail.com'
  );
$$;

revoke all on function public.is_fj_admin() from public;
grant execute on function public.is_fj_admin() to anon, authenticated;

create or replace function public.guard_technicians_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_fj_admin() then
    new.id := old.id;
    new.uid := old.uid;
    new.verified := old.verified;
    new.rating := old.rating;
    new.review_count := old.review_count;
  end if;
  return new;
end;
$$;

create or replace function public.guard_service_requests_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  actor text := coalesce(auth.uid()::text, '');
begin
  if public.is_fj_admin() then
    return new;
  end if;

  -- Lock immutable ownership and metadata fields
  new.id := old.id;
  new.client_uid := old.client_uid;
  new.technician_uid := old.technician_uid;
  new.created_at := old.created_at;

  if old.status in ('completed', 'cancelled') then
    raise exception 'Completed or cancelled service requests cannot be modified.';
  end if;

  if actor = old.client_uid::text then
    -- Client may only cancel a pending request
    if new.status <> old.status and not (old.status = 'pending' and new.status = 'cancelled') then
      raise exception 'Client may only cancel a pending service request.';
    end if;
    new.response_note := old.response_note;
  elsif actor = old.technician_uid::text then
    -- Technician follows valid lifecycle transitions
    if new.status <> old.status then
      if not (
        (old.status = 'pending' and new.status in ('accepted', 'cancelled'))
        or (old.status = 'accepted' and new.status in ('in_progress', 'completed', 'cancelled'))
        or (old.status = 'in_progress' and new.status in ('completed', 'cancelled'))
      ) then
        raise exception 'Invalid service request status transition.';
      end if;
    end if;
  else
    raise exception 'Unauthorized service request update.';
  end if;

  return new;
end;
$$;

create or replace function public.guard_notifications_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_fj_admin() then
    new.id := old.id;
    new.recipient_uid := old.recipient_uid;
    new.sender_uid := old.sender_uid;
    new.sender_name := old.sender_name;
    new.sender_avatar_url := old.sender_avatar_url;
    new.type := old.type;
    new.title := old.title;
    new.body := old.body;
    new.context_title := old.context_title;
    new.related_id := old.related_id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create or replace function public.guard_orders_update()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_fj_admin() then
    new.id := old.id;
    new.buyer_uid := old.buyer_uid;
    new.item_titles := old.item_titles;
    new.total_fcfa := old.total_fcfa;
    new.created_at := old.created_at;
    if new.status <> old.status and not (old.status = 'pending' and new.status = 'cancelled') then
      raise exception 'Buyers may only cancel pending orders.';
    end if;
  end if;
  return new;
end;
$$;

-- =============================================================================
-- 2. TABLES, COLONNES & VUES
-- =============================================================================

-- 2.1 Profiles (id uuid aligne avec auth.users(id) uuid)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text default '',
  full_name text default '',
  avatar_url text default '',
  role text default 'client',
  phone text default '',
  city text default 'Bertoua',
  account_type text default 'client',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.profiles add column if not exists email text default '';
alter table public.profiles add column if not exists full_name text default '';
alter table public.profiles add column if not exists avatar_url text default '';
alter table public.profiles add column if not exists role text default 'client';
alter table public.profiles add column if not exists phone text default '';
alter table public.profiles add column if not exists city text default 'Bertoua';
alter table public.profiles add column if not exists account_type text default 'client';
alter table public.profiles add column if not exists updated_at timestamptz default now();

create or replace view public.public_profiles
with (security_invoker = false) as
select
  id,
  full_name,
  avatar_url,
  city,
  account_type
from public.profiles;

grant select on public.public_profiles to anon, authenticated;

-- 2.2 Feed Posts & Statuts 24h
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  caption text not null default '',
  media_url text not null default '',
  media_type text not null default 'text' check (media_type in ('video', 'image', 'text')),
  created_at timestamptz not null default now()
);

create table if not exists public.statuts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  media_url text not null default '',
  media_type text not null default 'text' check (media_type in ('video', 'image', 'text')),
  caption text not null default '',
  title text not null default '',
  city text not null default 'Cameroun',
  category text not null default 'Statut 24 h',
  accent_color text not null default '#2563EB',
  whatsapp_phone text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

alter table public.statuts add column if not exists caption text not null default '';
alter table public.statuts add column if not exists title text not null default '';
alter table public.statuts add column if not exists city text not null default 'Cameroun';
alter table public.statuts add column if not exists category text not null default 'Statut 24 h';
alter table public.statuts add column if not exists accent_color text not null default '#2563EB';
alter table public.statuts add column if not exists whatsapp_phone text not null default '';

-- Composite ID (${statutId}_${viewerUid}) -> text obligatoire
create table if not exists public.statut_interactions (
  id text primary key,
  statut_id text not null,
  viewer_uid text not null,
  viewer_name text not null,
  viewer_avatar_url text default '',
  reaction text default '',
  viewed_at timestamptz not null default now(),
  reacted_at timestamptz
);

-- 2.3 Technicians Directory
create table if not exists public.technicians (
  id text primary key,
  uid text not null,
  name text not null,
  avatar_url text default '',
  whatsapp_phone text default '',
  specialty text not null,
  city text not null,
  neighborhood text default '',
  bio text default '',
  hourly_rate_fcfa integer default 5000,
  experience_years integer default 1,
  rating numeric default 5,
  review_count integer default 0,
  available boolean default true,
  verified boolean default false,
  media_type text default 'none',
  media_urls jsonb default '[]'::jsonb,
  thumbnail_url text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2.4 Service Requests
create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  client_uid text not null,
  client_name text not null,
  client_phone text not null,
  technician_uid text not null,
  technician_name text not null,
  category text not null,
  city text not null,
  neighborhood text default '',
  description text not null,
  preferred_date text default 'Aujourd''hui',
  estimated_budget_fcfa integer default 0,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'in_progress', 'completed', 'cancelled')),
  response_note text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2.5 Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_uid text not null,
  sender_uid text not null,
  sender_name text not null,
  sender_avatar_url text default '',
  type text not null check (
    type in (
      'message',
      'service_request',
      'service_response',
      'follow',
      'publication',
      'statut',
      'comment',
      'like',
      'review',
      'order',
      'quote'
    )
  ),
  title text not null,
  body text not null,
  context_title text default '',
  related_id text default '',
  read boolean not null default false,
  created_at timestamptz default now()
);

-- 2.6 Direct FJ Messaging
create table if not exists public.fj_messages (
  id uuid primary key default gen_random_uuid(),
  sender_uid text not null,
  sender_name text not null,
  sender_avatar_url text default '',
  recipient_uid text not null,
  recipient_name text not null,
  context_title text default '',
  text text not null,
  created_at timestamptz default now()
);

-- 2.7 Follows, Favorites, and Reviews
-- Composite ID (${followerUid}_${targetTechId}) -> text obligatoire
create table if not exists public.follows (
  id text primary key,
  follower_uid text not null,
  target_tech_id text not null,
  target_name text not null,
  follower_name text default '',
  follower_avatar_url text default '',
  target_avatar_url text default '',
  created_at timestamptz default now()
);

-- Composite ID (${userUid}_${techUid}) -> text obligatoire
create table if not exists public.favorites (
  id text primary key,
  user_uid text not null,
  technician_id text not null,
  technician_uid text not null,
  technician_name text not null,
  specialty text not null,
  city text not null,
  neighborhood text default '',
  hourly_rate_fcfa integer default 0,
  avatar_url text default '',
  whatsapp_phone text default '',
  created_at timestamptz default now()
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  author_uid text not null,
  author_name text not null,
  technician_id text not null,
  rating integer not null check (rating >= 1 and rating <= 5),
  comment text not null,
  created_at timestamptz default now()
);

-- 2.8 Shops, Boutique Products, and Orders
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_uid text not null,
  owner_name text not null,
  owner_avatar_url text default '',
  whatsapp_phone text default '',
  name text not null,
  city text not null,
  category text not null,
  description text not null,
  logo_url text default '',
  accent_color text default '#2563EB',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.boutique_items (
  id uuid primary key default gen_random_uuid(),
  owner_uid text not null,
  owner_name text not null,
  owner_avatar_url text default '',
  whatsapp_phone text default '',
  shop_id text not null,
  shop_name text not null,
  shop_logo_url text default '',
  title text not null,
  category text not null,
  brand text not null,
  price_fcfa integer not null default 0,
  stock_city text not null,
  description text not null,
  image_urls jsonb default '[]'::jsonb,
  accent_color text default '#2563EB',
  created_at timestamptz default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_uid text not null,
  buyer_name text not null,
  buyer_phone text not null,
  city text not null,
  delivery_address text not null,
  item_titles jsonb not null default '[]'::jsonb,
  total_fcfa integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'delivered', 'cancelled')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2.9 Partner Companies and Quotes
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  owner_uid text not null,
  owner_name text not null,
  owner_avatar_url text default '',
  whatsapp_phone text default '',
  name text not null,
  sector text not null,
  city text not null,
  neighborhood text default '',
  team_size text default '',
  certifications text default '',
  description text not null,
  starting_budget_fcfa integer default 0,
  media_type text default 'none',
  media_urls jsonb default '[]'::jsonb,
  thumbnail_url text default '',
  created_at timestamptz default now()
);

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  client_uid text not null,
  client_name text not null,
  client_phone text not null,
  company_id text not null,
  company_name text not null,
  city text not null,
  project_type text not null,
  details text not null,
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'closed')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2.10 Video Likes and Comments
-- Composite ID (${videoId}_${userUid}) -> text obligatoire
create table if not exists public.video_likes (
  id text primary key,
  video_id text not null,
  user_uid text not null,
  created_at timestamptz default now()
);

create table if not exists public.video_comments (
  id uuid primary key default gen_random_uuid(),
  video_id text not null,
  author_uid text not null,
  author_name text not null,
  author_avatar_url text default '',
  text text not null,
  created_at timestamptz default now()
);

-- 2.11 Web Push Subscriptions
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  first_visit_at timestamptz not null default now(),
  last_visit_at timestamptz not null default now(),
  retention_sent_count integer not null default 0,
  last_retention_sent_at timestamptz,
  retention_active boolean not null default true,
  app_installed boolean not null default false,
  updated_at timestamptz default now()
);

alter table public.push_subscriptions add column if not exists first_visit_at timestamptz not null default now();
alter table public.push_subscriptions add column if not exists last_visit_at timestamptz not null default now();
alter table public.push_subscriptions add column if not exists retention_sent_count integer not null default 0;
alter table public.push_subscriptions add column if not exists last_retention_sent_at timestamptz;
alter table public.push_subscriptions add column if not exists retention_active boolean not null default true;
alter table public.push_subscriptions add column if not exists app_installed boolean not null default false;

-- =============================================================================
-- 3. INDEX, CONTRAINTES & TRIGGERS
-- =============================================================================

-- Contrainte de type pour notifications (mise a jour idempotente)
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.notifications drop constraint if exists %I', c_name);
  end loop;
end $$;

alter table public.notifications add constraint notifications_type_check check (
  type in (
    'message',
    'service_request',
    'service_response',
    'follow',
    'publication',
    'statut',
    'comment',
    'like',
    'review',
    'order',
    'quote'
  )
);

-- Index sur les colonnes de jointure et filtres RLS
create index if not exists idx_posts_created_at on public.posts (created_at desc);
create index if not exists idx_posts_user_id on public.posts (user_id);

create index if not exists idx_statuts_expires_at on public.statuts (expires_at desc, created_at desc);
create index if not exists idx_statuts_user_id on public.statuts (user_id);

create index if not exists idx_statut_interactions_statut on public.statut_interactions (statut_id, viewed_at desc);
create index if not exists idx_statut_interactions_viewer on public.statut_interactions (viewer_uid);

create index if not exists idx_technicians_uid on public.technicians (uid);

create index if not exists idx_service_requests_client on public.service_requests (client_uid, created_at desc);
create index if not exists idx_service_requests_tech on public.service_requests (technician_uid, created_at desc);

create index if not exists idx_notifications_recipient on public.notifications (recipient_uid, created_at desc);

create index if not exists idx_fj_messages_sender on public.fj_messages (sender_uid, created_at desc);
create index if not exists idx_fj_messages_recipient on public.fj_messages (recipient_uid, created_at desc);

create index if not exists idx_follows_follower on public.follows (follower_uid);
create index if not exists idx_follows_target on public.follows (target_tech_id);

create index if not exists idx_favorites_user on public.favorites (user_uid);

create index if not exists idx_reviews_tech on public.reviews (technician_id, created_at desc);

create index if not exists idx_shops_owner on public.shops (owner_uid);
create index if not exists idx_boutique_items_shop on public.boutique_items (shop_id, created_at desc);

create index if not exists idx_orders_buyer on public.orders (buyer_uid, created_at desc);

create index if not exists idx_quotes_client on public.quotes (client_uid, created_at desc);

create index if not exists idx_video_likes_video on public.video_likes (video_id);
create index if not exists idx_video_comments_video on public.video_comments (video_id, created_at desc);

create index if not exists idx_push_subscriptions_user on public.push_subscriptions (user_id);
create index if not exists idx_push_subscriptions_retention
  on public.push_subscriptions (retention_active, retention_sent_count, last_visit_at);

-- Triggers de protection metier
drop trigger if exists trg_guard_technicians_update on public.technicians;
create trigger trg_guard_technicians_update
  before update on public.technicians
  for each row execute function public.guard_technicians_update();

drop trigger if exists trg_guard_service_requests_update on public.service_requests;
create trigger trg_guard_service_requests_update
  before update on public.service_requests
  for each row execute function public.guard_service_requests_update();

drop trigger if exists trg_guard_notifications_update on public.notifications;
create trigger trg_guard_notifications_update
  before update on public.notifications
  for each row execute function public.guard_notifications_update();

drop trigger if exists trg_guard_orders_update on public.orders;
create trigger trg_guard_orders_update
  before update on public.orders
  for each row execute function public.guard_orders_update();

-- =============================================================================
-- 4. ACTIVATION RLS SUR TOUTES LES TABLES
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.statuts enable row level security;
alter table public.statut_interactions enable row level security;
alter table public.technicians enable row level security;
alter table public.service_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.fj_messages enable row level security;
alter table public.follows enable row level security;
alter table public.favorites enable row level security;
alter table public.reviews enable row level security;
alter table public.shops enable row level security;
alter table public.boutique_items enable row level security;
alter table public.orders enable row level security;
alter table public.companies enable row level security;
alter table public.quotes enable row level security;
alter table public.video_likes enable row level security;
alter table public.video_comments enable row level security;
alter table public.push_subscriptions enable row level security;

-- =============================================================================
-- 5. POLITIQUES RLS HARMONISEES (::text = ::text -> ZERO ERREUR 42883)
-- =============================================================================

-- 5.1 profiles
drop policy if exists "profiles_select_all" on public.profiles;
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select using (
    auth.uid()::text = id::text
    or public.is_fj_admin()
  );

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (
    auth.uid()::text = id::text
    and coalesce(role, 'client') in ('client', 'technician')
    and coalesce(account_type, 'client') in ('client', 'technician')
  );

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (
    auth.uid()::text = id::text
    or public.is_fj_admin()
  )
  with check (
    (auth.uid()::text = id::text or public.is_fj_admin())
    and coalesce(role, 'client') in ('client', 'technician')
    and coalesce(account_type, 'client') in ('client', 'technician')
  );

-- 5.2 posts
drop policy if exists "posts_select_all" on public.posts;
create policy "posts_select_all" on public.posts
  for select using (true);

drop policy if exists "posts_insert_own" on public.posts;
create policy "posts_insert_own" on public.posts
  for insert with check (
    auth.uid()::text = user_id::text
    and char_length(caption) <= 2000
    and char_length(media_url) <= 1000
  );

drop policy if exists "posts_delete_own_or_admin" on public.posts;
create policy "posts_delete_own_or_admin" on public.posts
  for delete using (
    auth.uid()::text = user_id::text
    or public.is_fj_admin()
  );

-- 5.3 statuts
drop policy if exists "statuts_select_all" on public.statuts;
create policy "statuts_select_all" on public.statuts
  for select using (true);

drop policy if exists "statuts_insert_own" on public.statuts;
create policy "statuts_insert_own" on public.statuts
  for insert with check (
    auth.uid()::text = user_id::text
    and char_length(media_url) <= 1000
    and char_length(coalesce(caption, '')) <= 1000
    and char_length(coalesce(title, '')) <= 150
    and char_length(coalesce(city, '')) <= 80
    and char_length(coalesce(category, '')) <= 80
    and char_length(coalesce(accent_color, '')) <= 20
    and char_length(coalesce(whatsapp_phone, '')) <= 30
  );

drop policy if exists "statuts_delete_own_or_admin" on public.statuts;
create policy "statuts_delete_own_or_admin" on public.statuts
  for delete using (
    auth.uid()::text = user_id::text
    or public.is_fj_admin()
  );

-- 5.4 statut_interactions
drop policy if exists "statut_interactions_select_all" on public.statut_interactions;
drop policy if exists "statut_interactions_select_author_or_own" on public.statut_interactions;
create policy "statut_interactions_select_author_or_own" on public.statut_interactions
  for select using (
    auth.uid()::text = viewer_uid::text
    or exists (
      select 1 from public.statuts s
      where s.id::text = statut_id::text
        and s.user_id::text = auth.uid()::text
    )
  );

drop policy if exists "statut_interactions_insert_own" on public.statut_interactions;
create policy "statut_interactions_insert_own" on public.statut_interactions
  for insert with check (
    auth.uid()::text = viewer_uid::text
    and char_length(viewer_name) <= 100
    and char_length(coalesce(reaction, '')) <= 16
  );

drop policy if exists "statut_interactions_update_own" on public.statut_interactions;
create policy "statut_interactions_update_own" on public.statut_interactions
  for update using (auth.uid()::text = viewer_uid::text)
  with check (
    auth.uid()::text = viewer_uid::text
    and char_length(viewer_name) <= 100
    and char_length(coalesce(reaction, '')) <= 16
  );

drop policy if exists "statut_interactions_delete_own_or_admin" on public.statut_interactions;
create policy "statut_interactions_delete_own_or_admin" on public.statut_interactions
  for delete using (
    auth.uid()::text = viewer_uid::text
    or public.is_fj_admin()
  );

-- 5.5 technicians
drop policy if exists "technicians_select_all" on public.technicians;
create policy "technicians_select_all" on public.technicians
  for select using (true);

drop policy if exists "technicians_insert_own" on public.technicians;
create policy "technicians_insert_own" on public.technicians
  for insert with check (
    auth.uid()::text = uid::text
    and id::text = uid::text
    and (verified = false or public.is_fj_admin())
    and review_count = 0
  );

drop policy if exists "technicians_update_own_or_admin" on public.technicians;
create policy "technicians_update_own_or_admin" on public.technicians
  for update using (
    auth.uid()::text = uid::text
    or public.is_fj_admin()
  )
  with check (
    auth.uid()::text = uid::text
    or public.is_fj_admin()
  );

drop policy if exists "technicians_delete_admin" on public.technicians;
create policy "technicians_delete_admin" on public.technicians
  for delete using (
    auth.uid()::text = uid::text
    or public.is_fj_admin()
  );

-- 5.6 service_requests
drop policy if exists "service_requests_select_participant" on public.service_requests;
create policy "service_requests_select_participant" on public.service_requests
  for select using (
    auth.uid()::text = client_uid::text
    or auth.uid()::text = technician_uid::text
    or public.is_fj_admin()
  );

drop policy if exists "service_requests_insert_client" on public.service_requests;
create policy "service_requests_insert_client" on public.service_requests
  for insert with check (
    auth.uid()::text = client_uid::text
    and client_uid::text <> technician_uid::text
    and status = 'pending'
    and estimated_budget_fcfa >= 0
  );

drop policy if exists "service_requests_update_participant" on public.service_requests;
create policy "service_requests_update_participant" on public.service_requests
  for update using (
    auth.uid()::text = client_uid::text
    or auth.uid()::text = technician_uid::text
    or public.is_fj_admin()
  )
  with check (
    auth.uid()::text = client_uid::text
    or auth.uid()::text = technician_uid::text
    or public.is_fj_admin()
  );

-- 5.7 notifications
drop policy if exists "notifications_select_recipient" on public.notifications;
create policy "notifications_select_recipient" on public.notifications
  for select using (
    auth.uid()::text = recipient_uid::text
    or public.is_fj_admin()
  );

drop policy if exists "notifications_insert_sender" on public.notifications;
create policy "notifications_insert_sender" on public.notifications
  for insert with check (
    auth.uid()::text = sender_uid::text
    and sender_uid::text <> recipient_uid::text
    and read = false
  );

drop policy if exists "notifications_update_recipient" on public.notifications;
create policy "notifications_update_recipient" on public.notifications
  for update using (
    auth.uid()::text = recipient_uid::text
    or public.is_fj_admin()
  )
  with check (
    auth.uid()::text = recipient_uid::text
    or public.is_fj_admin()
  );

drop policy if exists "notifications_delete_recipient" on public.notifications;
create policy "notifications_delete_recipient" on public.notifications
  for delete using (
    auth.uid()::text = recipient_uid::text
    or public.is_fj_admin()
  );

-- 5.8 fj_messages
drop policy if exists "fj_messages_select_participant" on public.fj_messages;
create policy "fj_messages_select_participant" on public.fj_messages
  for select using (
    auth.uid()::text = sender_uid::text
    or auth.uid()::text = recipient_uid::text
    or public.is_fj_admin()
  );

drop policy if exists "fj_messages_insert_sender" on public.fj_messages;
create policy "fj_messages_insert_sender" on public.fj_messages
  for insert with check (
    auth.uid()::text = sender_uid::text
    and sender_uid::text <> recipient_uid::text
    and char_length(trim(text)) >= 1
    and char_length(text) <= 1500
  );

-- 5.9 follows
drop policy if exists "follows_select_participant" on public.follows;
create policy "follows_select_participant" on public.follows
  for select using (
    auth.uid()::text = follower_uid::text
    or auth.uid()::text = target_tech_id::text
    or public.is_fj_admin()
  );

drop policy if exists "follows_insert_own" on public.follows;
create policy "follows_insert_own" on public.follows
  for insert with check (
    auth.uid()::text = follower_uid::text
    and follower_uid::text <> target_tech_id::text
  );

drop policy if exists "follows_delete_own" on public.follows;
create policy "follows_delete_own" on public.follows
  for delete using (auth.uid()::text = follower_uid::text);

-- 5.10 favorites
drop policy if exists "favorites_select_own" on public.favorites;
create policy "favorites_select_own" on public.favorites
  for select using (auth.uid()::text = user_uid::text);

drop policy if exists "favorites_insert_own" on public.favorites;
create policy "favorites_insert_own" on public.favorites
  for insert with check (auth.uid()::text = user_uid::text);

drop policy if exists "favorites_delete_own" on public.favorites;
create policy "favorites_delete_own" on public.favorites
  for delete using (auth.uid()::text = user_uid::text);

-- 5.11 reviews
drop policy if exists "reviews_select_all" on public.reviews;
create policy "reviews_select_all" on public.reviews
  for select using (true);

drop policy if exists "reviews_insert_own" on public.reviews;
create policy "reviews_insert_own" on public.reviews
  for insert with check (
    auth.uid()::text = author_uid::text
    and author_uid::text <> technician_id::text
    and exists (
      select 1 from public.technicians t
      where t.id::text = technician_id::text
         or t.uid::text = technician_id::text
    )
  );

-- 5.12 shops
drop policy if exists "shops_select_all" on public.shops;
create policy "shops_select_all" on public.shops
  for select using (true);

drop policy if exists "shops_insert_own" on public.shops;
create policy "shops_insert_own" on public.shops
  for insert with check (auth.uid()::text = owner_uid::text);

drop policy if exists "shops_delete_own_or_admin" on public.shops;
create policy "shops_delete_own_or_admin" on public.shops
  for delete using (
    auth.uid()::text = owner_uid::text
    or public.is_fj_admin()
  );

-- 5.13 boutique_items
drop policy if exists "boutique_items_select_all" on public.boutique_items;
create policy "boutique_items_select_all" on public.boutique_items
  for select using (true);

drop policy if exists "boutique_items_insert_own" on public.boutique_items;
create policy "boutique_items_insert_own" on public.boutique_items
  for insert with check (
    auth.uid()::text = owner_uid::text
    and price_fcfa >= 0
    and exists (
      select 1 from public.shops s
      where s.id::text = shop_id::text
        and s.owner_uid::text = auth.uid()::text
    )
  );

drop policy if exists "boutique_items_delete_own_or_admin" on public.boutique_items;
create policy "boutique_items_delete_own_or_admin" on public.boutique_items
  for delete using (
    auth.uid()::text = owner_uid::text
    or public.is_fj_admin()
  );

-- 5.14 orders
drop policy if exists "orders_select_own_or_admin" on public.orders;
create policy "orders_select_own_or_admin" on public.orders
  for select using (
    auth.uid()::text = buyer_uid::text
    or public.is_fj_admin()
  );

drop policy if exists "orders_insert_own" on public.orders;
create policy "orders_insert_own" on public.orders
  for insert with check (
    auth.uid()::text = buyer_uid::text
    and status = 'pending'
    and total_fcfa >= 0
  );

drop policy if exists "orders_update_own_or_admin" on public.orders;
create policy "orders_update_own_or_admin" on public.orders
  for update using (
    auth.uid()::text = buyer_uid::text
    or public.is_fj_admin()
  )
  with check (
    public.is_fj_admin()
    or (auth.uid()::text = buyer_uid::text and status in ('pending', 'cancelled'))
  );

-- 5.15 companies
drop policy if exists "companies_select_all" on public.companies;
create policy "companies_select_all" on public.companies
  for select using (true);

drop policy if exists "companies_insert_own" on public.companies;
create policy "companies_insert_own" on public.companies
  for insert with check (
    auth.uid()::text = owner_uid::text
    and starting_budget_fcfa >= 0
  );

drop policy if exists "companies_delete_own_or_admin" on public.companies;
create policy "companies_delete_own_or_admin" on public.companies
  for delete using (
    auth.uid()::text = owner_uid::text
    or public.is_fj_admin()
  );

-- 5.16 quotes
drop policy if exists "quotes_select_own_or_admin" on public.quotes;
create policy "quotes_select_own_or_admin" on public.quotes
  for select using (
    auth.uid()::text = client_uid::text
    or public.is_fj_admin()
  );

drop policy if exists "quotes_insert_own" on public.quotes;
create policy "quotes_insert_own" on public.quotes
  for insert with check (
    auth.uid()::text = client_uid::text
    and status = 'pending'
  );

drop policy if exists "quotes_update_admin" on public.quotes;
create policy "quotes_update_admin" on public.quotes
  for update using (public.is_fj_admin())
  with check (public.is_fj_admin());

-- 5.17 video_likes
drop policy if exists "video_likes_select_all" on public.video_likes;
create policy "video_likes_select_all" on public.video_likes
  for select using (true);

drop policy if exists "video_likes_insert_own" on public.video_likes;
create policy "video_likes_insert_own" on public.video_likes
  for insert with check (auth.uid()::text = user_uid::text);

drop policy if exists "video_likes_delete_own" on public.video_likes;
create policy "video_likes_delete_own" on public.video_likes
  for delete using (auth.uid()::text = user_uid::text);

-- 5.18 video_comments
drop policy if exists "video_comments_select_all" on public.video_comments;
create policy "video_comments_select_all" on public.video_comments
  for select using (true);

drop policy if exists "video_comments_insert_own" on public.video_comments;
create policy "video_comments_insert_own" on public.video_comments
  for insert with check (
    auth.uid()::text = author_uid::text
    and char_length(trim(text)) >= 1
    and char_length(text) <= 800
  );

drop policy if exists "video_comments_delete_own_or_admin" on public.video_comments;
create policy "video_comments_delete_own_or_admin" on public.video_comments
  for delete using (
    auth.uid()::text = author_uid::text
    or public.is_fj_admin()
  );

-- 5.19 push_subscriptions
drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (auth.uid()::text = user_id::text);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert with check (auth.uid()::text = user_id::text);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions
  for update using (auth.uid()::text = user_id::text)
  with check (auth.uid()::text = user_id::text);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete using (auth.uid()::text = user_id::text);

-- =============================================================================
-- 6. SUPABASE STORAGE BUCKET & POLITIQUES (fj-tech-media)
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'fj-tech-media',
  'fj-tech-media',
  true,
  26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "fj_tech_media_public_read" on storage.objects;
create policy "fj_tech_media_public_read" on storage.objects
  for select using (bucket_id = 'fj-tech-media');

drop policy if exists "fj_tech_media_auth_insert_own" on storage.objects;
create policy "fj_tech_media_auth_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'fj-tech-media'
    and (storage.foldername(name))[1] in ('posts', 'statuts', 'uploads')
    and (storage.foldername(name))[2]::text = auth.uid()::text
  );

drop policy if exists "fj_tech_media_delete_own_or_admin" on storage.objects;
create policy "fj_tech_media_delete_own_or_admin" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'fj-tech-media'
    and (
      (storage.foldername(name))[2]::text = auth.uid()::text
      or public.is_fj_admin()
    )
  );

-- =============================================================================
-- 7. SUPABASE REALTIME
-- =============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'posts',
    'statuts',
    'statut_interactions',
    'service_requests',
    'notifications',
    'fj_messages',
    'follows',
    'favorites',
    'reviews',
    'technicians',
    'shops',
    'boutique_items',
    'orders',
    'companies',
    'quotes',
    'video_likes',
    'video_comments'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
