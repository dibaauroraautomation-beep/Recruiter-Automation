create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  profile jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;

create policy "read own settings" on public.user_settings
  for select to authenticated using (auth.uid() = user_id);

create policy "insert own settings" on public.user_settings
  for insert to authenticated with check (auth.uid() = user_id);

create policy "update own settings" on public.user_settings
  for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
