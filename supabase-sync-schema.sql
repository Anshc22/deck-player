-- Deck Multi-Device Cloud Sync Schema (Supabase Free Tier)
-- Run this once in your Supabase Dashboard -> SQL Editor.
-- Every payload stored in `ciphertext` is compressed and encrypted client-side
-- with AES-256-GCM using your sync passphrase before leaving Deck.

create table if not exists public.deck_sync_meta (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kdf_salt text not null,
  kdf_params jsonb not null default '{"n":16384,"r":8,"p":1}'::jsonb,
  enc_check text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.deck_sync_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket text not null,
  revision bigint not null default 1,
  content_hash text not null,
  ciphertext text not null,
  byte_size integer not null default 0,
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, bucket)
);

create index if not exists deck_sync_items_user_updated_idx
  on public.deck_sync_items (user_id, updated_at desc);

alter table public.deck_sync_meta enable row level security;
alter table public.deck_sync_items enable row level security;

drop policy if exists "deck_sync_meta_owner" on public.deck_sync_meta;
create policy "deck_sync_meta_owner"
  on public.deck_sync_meta
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "deck_sync_items_owner" on public.deck_sync_items;
create policy "deck_sync_items_owner"
  on public.deck_sync_items
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
