-- Recipe box: one shared recipe box for the people on the member list.
-- Paste into Supabase: SQL Editor > New query > Run. Safe to run again.
-- Replace the two example emails at the bottom with the real ones.

create table if not exists public.members (
  email text primary key
);

create table if not exists public.recipes (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.members enable row level security;
alter table public.recipes enable row level security;

grant select on public.members to authenticated;
grant select, insert, update, delete on public.recipes to authenticated;

-- True when the signed-in person's email is on the member list.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members
    where lower(email) = lower(auth.jwt() ->> 'email')
  );
$$;

drop policy if exists "see own membership" on public.members;
create policy "see own membership" on public.members
  for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

drop policy if exists "members read" on public.recipes;
create policy "members read" on public.recipes
  for select to authenticated using (public.is_member());

drop policy if exists "members add" on public.recipes;
create policy "members add" on public.recipes
  for insert to authenticated with check (public.is_member());

drop policy if exists "members change" on public.recipes;
create policy "members change" on public.recipes
  for update to authenticated
  using (public.is_member()) with check (public.is_member());

drop policy if exists "members delete" on public.recipes;
create policy "members delete" on public.recipes
  for delete to authenticated using (public.is_member());

-- Keep track of when a recipe last changed and who changed it.
create or replace function public.recipes_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  new.updated_by = auth.uid();
  return new;
end $$;

drop trigger if exists recipes_touch on public.recipes;
create trigger recipes_touch before update on public.recipes
  for each row execute function public.recipes_touch();

-- Live updates: changes show up on the other person's phone right away.
do $$ begin
  alter publication supabase_realtime add table public.recipes;
exception when duplicate_object then null;
end $$;

-- The member list. Only these emails can open the recipe box.
insert into public.members (email) values
  ('first.person@example.com'),
  ('second.person@example.com')
on conflict do nothing;
