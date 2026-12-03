-- ============================================================================
-- CoDraft — No-Login Cross-Device Cloud Persistence Migration
-- Run once in Supabase Dashboard -> SQL Editor
-- Enables anonymous/no-login read/write sync across devices while keeping
-- per-browser UUID dashboard isolation.
-- ============================================================================

-- 1. Ensure core tables exist
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  title text default 'Untitled Document',
  content text default '',
  owner_id uuid not null,
  is_public boolean default false,
  deleted_at timestamptz default null,
  last_opened_at timestamptz default null,
  template_id text default 'blank',
  workspace_id uuid default null,
  folder_id uuid default null,
  updated_at timestamptz default now(),
  created_at timestamptz default now()
);

create table if not exists public.collaborators (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  user_id uuid not null,
  email text default '',
  role text not null default 'viewer',
  created_at timestamptz default now(),
  unique (document_id, user_id)
);

alter table public.collaborators
  add column if not exists email text default '';

create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  doc_id uuid not null references public.documents(id) on delete cascade,
  snapshot text not null,
  is_auto_save boolean default false,
  version_name text default null,
  user_id uuid default null,
  author_email text default null,
  created_at timestamptz default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null,
  sender_id uuid default null,
  sender_email text default '',
  document_id uuid default null,
  document_title text default '',
  role text default 'collaborator',
  event_type text default 'invite',
  message text default null,
  link text default '',
  is_read boolean default false,
  created_at timestamptz default now()
);

-- 2. Drop any foreign-key constraints referencing auth.users so local browser UUIDs work
do $$
declare
  rec record;
begin
  for rec in
    select
      n.nspname as schema_name,
      c.relname as table_name,
      con.conname as constraint_name
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where con.contype = 'f'
      and con.confrelid = 'auth.users'::regclass
      and n.nspname = 'public'
  loop
    execute format(
      'alter table %I.%I drop constraint if exists %I',
      rec.schema_name,
      rec.table_name,
      rec.constraint_name
    );
  end loop;
end
$$;

-- 3. Drop restrictive auth policies and allow anon + authenticated access per table
do $$
declare
  tbl text;
  pol record;
  tables_list text[] := array[
    'profiles',
    'documents',
    'collaborators',
    'document_versions',
    'document_favorites',
    'document_views',
    'document_invitations',
    'document_comments',
    'document_activities',
    'notifications',
    'workspaces',
    'workspace_members',
    'folders'
  ];
begin
  foreach tbl in array tables_list loop
    if to_regclass(format('public.%I', tbl)) is not null then
      execute format('alter table public.%I enable row level security', tbl);
      for pol in
        select policyname
        from pg_policies
        where schemaname = 'public' and tablename = tbl
      loop
        execute format('drop policy if exists %I on public.%I', pol.policyname, tbl);
      end loop;
      execute format(
        'create policy %I on public.%I for all to anon, authenticated using (true) with check (true)',
        tbl || '_open_no_auth',
        tbl
      );
    end if;
  end loop;
end
$$;

-- 4. Allow anon + authenticated uploads in storage buckets (avatars, document-images)
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true), ('document-images', 'document-images', true)
on conflict (id) do update set public = true;

drop policy if exists "codraft_storage_open_select" on storage.objects;
create policy "codraft_storage_open_select"
  on storage.objects for select to anon, authenticated, public
  using (bucket_id in ('avatars', 'document-images'));

drop policy if exists "codraft_storage_open_insert" on storage.objects;
create policy "codraft_storage_open_insert"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id in ('avatars', 'document-images'));

drop policy if exists "codraft_storage_open_update" on storage.objects;
create policy "codraft_storage_open_update"
  on storage.objects for update to anon, authenticated
  using (bucket_id in ('avatars', 'document-images'));
