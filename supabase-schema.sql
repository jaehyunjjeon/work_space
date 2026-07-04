create table if not exists public.records (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  main_category text not null default '',
  project text not null default '',
  workstream text not null default '',
  record_type text not null default '메모',
  content text not null default '',
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_configs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  config jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.records enable row level security;
alter table public.app_configs enable row level security;

drop policy if exists "Users can read their records" on public.records;
drop policy if exists "Users can insert their records" on public.records;
drop policy if exists "Users can update their records" on public.records;
drop policy if exists "Users can delete their records" on public.records;

create policy "Users can read their records"
on public.records for select
using (auth.uid() = user_id);

create policy "Users can insert their records"
on public.records for insert
with check (auth.uid() = user_id);

create policy "Users can update their records"
on public.records for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "Users can delete their records"
on public.records for delete
using (auth.uid() = user_id);

drop policy if exists "Users can read their config" on public.app_configs;
drop policy if exists "Users can insert their config" on public.app_configs;
drop policy if exists "Users can update their config" on public.app_configs;

create policy "Users can read their config"
on public.app_configs for select
using (auth.uid() = user_id);

create policy "Users can insert their config"
on public.app_configs for insert
with check (auth.uid() = user_id);

create policy "Users can update their config"
on public.app_configs for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
