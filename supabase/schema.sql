create table if not exists public.conversations (
  owner_id uuid not null references auth.users (id) on delete cascade,
  id uuid not null,
  title text not null check (char_length(title) between 1 and 120),
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);

alter table public.conversations enable row level security;
drop policy if exists "Users manage their own conversations" on public.conversations;
create policy "Users manage their own conversations"
  on public.conversations for all to authenticated
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);
grant select, insert, update, delete on public.conversations to authenticated;
create index if not exists conversations_owner_updated_at_idx
  on public.conversations (owner_id, updated_at desc);

create table if not exists public.account_memory (
  user_id uuid primary key references auth.users (id) on delete cascade,
  content text not null default '' check (char_length(content) <= 3000),
  updated_at timestamptz not null default now()
);

alter table public.account_memory enable row level security;
drop policy if exists "Users manage their own memory" on public.account_memory;
create policy "Users manage their own memory"
  on public.account_memory for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
grant select, insert, update, delete on public.account_memory to authenticated;