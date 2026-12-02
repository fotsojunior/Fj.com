-- =============================================================================
-- FJ Cameroun / FJ-Tech — Full Supabase SQL Schema (PostgreSQL + RLS + Realtime)
-- Run this script once in: Supabase Dashboard -> SQL Editor -> Run
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Extend existing profiles table
alter table public.profiles add column if not exists role text default 'client';
alter table public.profiles add column if not exists phone text default '';
alter table public.profiles add column if not exists city text default 'Bertoua';
alter table public.profiles add column if not exists account_type text default 'client';
alter table public.profiles add column if not exists updated_at timestamptz default now();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_all" on public.profiles;
create policy "profiles_select_all" on public.profiles
  for select using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid()::text = id::text);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (
    auth.uid()::text = id::text
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

-- 2. Technicians directory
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

alter table public.technicians enable row level security;

drop policy if exists "technicians_select_all" on public.technicians;
create policy "technicians_select_all" on public.technicians
  for select using (true);

drop policy if exists "technicians_insert_own" on public.technicians;
create policy "technicians_insert_own" on public.technicians
  for insert with check (
    auth.uid()::text = uid
    and (
      verified = false
      or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
    )
  );

drop policy if exists "technicians_update_own_or_admin" on public.technicians;
create policy "technicians_update_own_or_admin" on public.technicians
  for update using (
    auth.uid()::text = uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

drop policy if exists "technicians_delete_admin" on public.technicians;
create policy "technicians_delete_admin" on public.technicians
  for delete using (
    auth.uid()::text = uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

-- 3. Service requests (client_uid / technician_uid as text for legacy profile compatibility)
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

create index if not exists idx_service_requests_client on public.service_requests (client_uid, created_at desc);
create index if not exists idx_service_requests_tech on public.service_requests (technician_uid, created_at desc);

alter table public.service_requests enable row level security;

drop policy if exists "service_requests_select_participant" on public.service_requests;
create policy "service_requests_select_participant" on public.service_requests
  for select using (
    auth.uid()::text = client_uid
    or auth.uid()::text = technician_uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

drop policy if exists "service_requests_insert_client" on public.service_requests;
create policy "service_requests_insert_client" on public.service_requests
  for insert with check (
    auth.uid()::text = client_uid
    and client_uid <> technician_uid
    and status = 'pending'
  );

drop policy if exists "service_requests_update_participant" on public.service_requests;
create policy "service_requests_update_participant" on public.service_requests
  for update using (
    auth.uid()::text = client_uid
    or auth.uid()::text = technician_uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

-- 4. In-app realtime notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_uid text not null,
  sender_uid text not null,
  sender_name text not null,
  sender_avatar_url text default '',
  type text not null check (type in ('message', 'service_request', 'service_response')),
  title text not null,
  body text not null,
  context_title text default '',
  related_id text default '',
  read boolean not null default false,
  created_at timestamptz default now()
);

create index if not exists idx_notifications_recipient on public.notifications (recipient_uid, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "notifications_select_recipient" on public.notifications;
create policy "notifications_select_recipient" on public.notifications
  for select using (
    auth.uid()::text = recipient_uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

drop policy if exists "notifications_insert_sender" on public.notifications;
create policy "notifications_insert_sender" on public.notifications
  for insert with check (
    auth.uid()::text = sender_uid
    and sender_uid <> recipient_uid
  );

drop policy if exists "notifications_update_recipient" on public.notifications;
create policy "notifications_update_recipient" on public.notifications
  for update using (
    auth.uid()::text = recipient_uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

drop policy if exists "notifications_delete_recipient" on public.notifications;
create policy "notifications_delete_recipient" on public.notifications
  for delete using (
    auth.uid()::text = recipient_uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

-- 5. Direct FJ messaging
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

create index if not exists idx_fj_messages_sender on public.fj_messages (sender_uid, created_at desc);
create index if not exists idx_fj_messages_recipient on public.fj_messages (recipient_uid, created_at desc);

alter table public.fj_messages enable row level security;

drop policy if exists "fj_messages_select_participant" on public.fj_messages;
create policy "fj_messages_select_participant" on public.fj_messages
  for select using (
    auth.uid()::text = sender_uid
    or auth.uid()::text = recipient_uid
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

drop policy if exists "fj_messages_insert_sender" on public.fj_messages;
create policy "fj_messages_insert_sender" on public.fj_messages
  for insert with check (
    auth.uid()::text = sender_uid
    and sender_uid <> recipient_uid
  );

-- 6. Follows, Favorites, and Reviews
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

alter table public.follows enable row level security;

drop policy if exists "follows_select_participant" on public.follows;
create policy "follows_select_participant" on public.follows
  for select using (
    auth.uid()::text = follower_uid
    or auth.uid()::text = target_tech_id
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
  );

drop policy if exists "follows_insert_own" on public.follows;
create policy "follows_insert_own" on public.follows
  for insert with check (
    auth.uid()::text = follower_uid
    and follower_uid <> target_tech_id
  );

drop policy if exists "follows_delete_own" on public.follows;
create policy "follows_delete_own" on public.follows
  for delete using (auth.uid()::text = follower_uid);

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

alter table public.favorites enable row level security;

drop policy if exists "favorites_select_own" on public.favorites;
create policy "favorites_select_own" on public.favorites
  for select using (auth.uid()::text = user_uid);

drop policy if exists "favorites_insert_own" on public.favorites;
create policy "favorites_insert_own" on public.favorites
  for insert with check (auth.uid()::text = user_uid);

drop policy if exists "favorites_delete_own" on public.favorites;
create policy "favorites_delete_own" on public.favorites
  for delete using (auth.uid()::text = user_uid);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  author_uid text not null,
  author_name text not null,
  technician_id text not null,
  rating integer not null check (rating >= 1 and rating <= 5),
  comment text not null,
  created_at timestamptz default now()
);

alter table public.reviews enable row level security;

drop policy if exists "reviews_select_all" on public.reviews;
create policy "reviews_select_all" on public.reviews
  for select using (true);

drop policy if exists "reviews_insert_own" on public.reviews;
create policy "reviews_insert_own" on public.reviews
  for insert with check (auth.uid()::text = author_uid);

-- 7. Shops, Boutique Products, and Orders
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

alter table public.shops enable row level security;

drop policy if exists "shops_select_all" on public.shops;
create policy "shops_select_all" on public.shops for select using (true);

drop policy if exists "shops_insert_own" on public.shops;
create policy "shops_insert_own" on public.shops for insert with check (auth.uid()::text = owner_uid);

drop policy if exists "shops_delete_own_or_admin" on public.shops;
create policy "shops_delete_own_or_admin" on public.shops for delete using (
  auth.uid()::text = owner_uid
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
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

alter table public.boutique_items enable row level security;

drop policy if exists "boutique_items_select_all" on public.boutique_items;
create policy "boutique_items_select_all" on public.boutique_items for select using (true);

drop policy if exists "boutique_items_insert_own" on public.boutique_items;
create policy "boutique_items_insert_own" on public.boutique_items for insert with check (auth.uid()::text = owner_uid);

drop policy if exists "boutique_items_delete_own_or_admin" on public.boutique_items;
create policy "boutique_items_delete_own_or_admin" on public.boutique_items for delete using (
  auth.uid()::text = owner_uid
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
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

alter table public.orders enable row level security;

drop policy if exists "orders_select_own_or_admin" on public.orders;
create policy "orders_select_own_or_admin" on public.orders for select using (
  auth.uid()::text = buyer_uid
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
);

drop policy if exists "orders_insert_own" on public.orders;
create policy "orders_insert_own" on public.orders for insert with check (auth.uid()::text = buyer_uid);

drop policy if exists "orders_update_own_or_admin" on public.orders;
create policy "orders_update_own_or_admin" on public.orders for update using (
  auth.uid()::text = buyer_uid
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
);

-- 8. Partner Companies and Quotes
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

alter table public.companies enable row level security;

drop policy if exists "companies_select_all" on public.companies;
create policy "companies_select_all" on public.companies for select using (true);

drop policy if exists "companies_insert_own" on public.companies;
create policy "companies_insert_own" on public.companies for insert with check (auth.uid()::text = owner_uid);

drop policy if exists "companies_delete_own_or_admin" on public.companies;
create policy "companies_delete_own_or_admin" on public.companies for delete using (
  auth.uid()::text = owner_uid
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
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

alter table public.quotes enable row level security;

drop policy if exists "quotes_select_own_or_admin" on public.quotes;
create policy "quotes_select_own_or_admin" on public.quotes for select using (
  auth.uid()::text = client_uid
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
);

drop policy if exists "quotes_insert_own" on public.quotes;
create policy "quotes_insert_own" on public.quotes for insert with check (auth.uid()::text = client_uid);

drop policy if exists "quotes_update_admin" on public.quotes;
create policy "quotes_update_admin" on public.quotes for update using (
  lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
);

-- 9. Post Likes and Comments
create table if not exists public.video_likes (
  id text primary key,
  video_id text not null,
  user_uid text not null,
  created_at timestamptz default now()
);

alter table public.video_likes enable row level security;

drop policy if exists "video_likes_select_all" on public.video_likes;
create policy "video_likes_select_all" on public.video_likes for select using (true);

drop policy if exists "video_likes_insert_own" on public.video_likes;
create policy "video_likes_insert_own" on public.video_likes for insert with check (auth.uid()::text = user_uid);

drop policy if exists "video_likes_delete_own" on public.video_likes;
create policy "video_likes_delete_own" on public.video_likes for delete using (auth.uid()::text = user_uid);

create table if not exists public.video_comments (
  id uuid primary key default gen_random_uuid(),
  video_id text not null,
  author_uid text not null,
  author_name text not null,
  author_avatar_url text default '',
  text text not null,
  created_at timestamptz default now()
);

alter table public.video_comments enable row level security;

drop policy if exists "video_comments_select_all" on public.video_comments;
create policy "video_comments_select_all" on public.video_comments for select using (true);

drop policy if exists "video_comments_insert_own" on public.video_comments;
create policy "video_comments_insert_own" on public.video_comments for insert with check (auth.uid()::text = author_uid);

drop policy if exists "video_comments_delete_own_or_admin" on public.video_comments;
create policy "video_comments_delete_own_or_admin" on public.video_comments for delete using (
  auth.uid()::text = author_uid
  or lower(coalesce(auth.jwt() ->> 'email', '')) = 'fotsojunior756@gmail.com'
);

-- 10. Web Push Subscriptions (background notifications on Vercel)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  updated_at timestamptz default now()
);

create index if not exists idx_push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (auth.uid()::text = user_id);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert with check (auth.uid()::text = user_id);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions
  for update using (auth.uid()::text = user_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete using (auth.uid()::text = user_id);

-- 11. Enable Realtime on interactive tables (ignore duplicates)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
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
