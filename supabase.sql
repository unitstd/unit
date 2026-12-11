-- انسخ هذا كله والصقه في Supabase > SQL Editor ثم اضغط Run
create table if not exists public.clients (
  id text primary key,
  created_at timestamptz not null default now(),
  data jsonb not null
);
alter table public.clients enable row level security;
grant all on table public.clients to service_role;

insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', false)
on conflict (id) do nothing;
