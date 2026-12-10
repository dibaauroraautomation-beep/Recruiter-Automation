create table if not exists public.evaluations (
  candidate_key text primary key,
  candidate_name text,
  job_title text,
  interview_score numeric,
  status text,
  feedback text,
  mail_sent boolean default false,
  breakdown jsonb,
  updated_at timestamptz not null default now()
);

alter table public.evaluations enable row level security;

create policy "evaluations select" on public.evaluations
  for select to authenticated using (true);
create policy "evaluations insert" on public.evaluations
  for insert to authenticated with check (true);
create policy "evaluations update" on public.evaluations
  for update to authenticated using (true) with check (true);

grant usage on schema public to authenticated;
grant select, insert, update on public.evaluations to authenticated;

notify pgrst, 'reload schema';
