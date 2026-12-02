-- ============================================================================
-- SyncDraft / CoDraft — Incremental Idempotent Supabase SQL Migrations
-- Run in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- ============================================================================
-- PHASE 1: User Profiles & Avatar Storage (F01, F05, F06)
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  bio text default '',
  avatar_url text default '',
  theme_preference text default 'light',
  updated_at timestamptz default now(),
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles
  for select
  to authenticated
  using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- Backfill existing auth users into public.profiles
insert into public.profiles (id, email, full_name, avatar_url)
select
  u.id,
  u.email,
  coalesce(u.raw_user_meta_data ->> 'full_name', split_part(coalesce(u.email, ''), '@', 1)),
  coalesce(u.raw_user_meta_data ->> 'avatar_url', '')
from auth.users u
on conflict (id) do nothing;

-- Storage bucket for user avatars (F06)
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'avatars');

drop policy if exists "avatars_authenticated_insert_own" on storage.objects;
create policy "avatars_authenticated_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_authenticated_update_own" on storage.objects;
create policy "avatars_authenticated_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_authenticated_delete_own" on storage.objects;
create policy "avatars_authenticated_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ============================================================================
-- PHASE 2: Templates Metadata, Recently Viewed, Favorites, Soft-Delete Trash
-- (F11, F15, F16, F17, F18)
-- ============================================================================

alter table public.documents
  add column if not exists deleted_at timestamptz default null,
  add column if not exists last_opened_at timestamptz default null,
  add column if not exists template_id text default 'blank';

create index if not exists idx_documents_deleted_at
  on public.documents (owner_id, deleted_at);

create table if not exists public.document_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (user_id, document_id)
);

alter table public.document_favorites enable row level security;

drop policy if exists "favorites_select_own" on public.document_favorites;
create policy "favorites_select_own"
  on public.document_favorites
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "favorites_insert_own" on public.document_favorites;
create policy "favorites_insert_own"
  on public.document_favorites
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "favorites_delete_own" on public.document_favorites;
create policy "favorites_delete_own"
  on public.document_favorites
  for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.document_views (
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  last_opened_at timestamptz default now(),
  primary key (user_id, document_id)
);

alter table public.document_views enable row level security;

drop policy if exists "views_select_own" on public.document_views;
create policy "views_select_own"
  on public.document_views
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "views_upsert_own" on public.document_views;
create policy "views_upsert_own"
  on public.document_views
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "views_update_own" on public.document_views;
create policy "views_update_own"
  on public.document_views
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- ============================================================================
-- PHASE 4: Revocable Role-Based Invitation Links (F28)
-- ============================================================================

create table if not exists public.document_invitations (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  token text not null unique,
  role text not null default 'viewer' check (role in ('editor', 'viewer')),
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz default (now() + interval '7 days'),
  revoked_at timestamptz default null,
  created_at timestamptz default now()
);

create index if not exists idx_document_invitations_token
  on public.document_invitations (token);

alter table public.document_invitations enable row level security;

drop policy if exists "invitations_owner_all" on public.document_invitations;
create policy "invitations_owner_all"
  on public.document_invitations
  for all
  to authenticated
  using (
    exists (
      select 1 from public.documents d
      where d.id = document_id and d.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.documents d
      where d.id = document_id and d.owner_id = auth.uid()
    )
  );

create or replace function public.accept_document_invitation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_inv record;
  v_owner uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  select * into v_inv
  from public.document_invitations
  where token = p_token
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invitation link not found.');
  end if;

  if v_inv.revoked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'This invitation link has been revoked.');
  end if;

  if v_inv.expires_at is not null and v_inv.expires_at < now() then
    return jsonb_build_object('ok', false, 'error', 'This invitation link has expired.');
  end if;

  select owner_id into v_owner from public.documents where id = v_inv.document_id;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'Document no longer exists.');
  end if;

  if v_owner <> v_uid then
    if exists (
      select 1 from public.collaborators
      where document_id = v_inv.document_id and user_id = v_uid
    ) then
      update public.collaborators
      set role = case when role = 'editor' or v_inv.role = 'editor' then 'editor' else 'viewer' end
      where document_id = v_inv.document_id and user_id = v_uid;
    else
      insert into public.collaborators (document_id, user_id, role)
      values (v_inv.document_id, v_uid, v_inv.role);
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'document_id', v_inv.document_id,
    'role', v_inv.role
  );
end;
$$;


-- ============================================================================
-- PHASE 5: Comments, Replies, @Mentions, Resolve, Notifications & Activity Feed
-- (F34, F35, F36, F37, F38, F39)
-- ============================================================================

alter table public.notifications
  add column if not exists event_type text default 'invite',
  add column if not exists message text default null;

create table if not exists public.document_comments (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  parent_id uuid references public.document_comments(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  author_email text not null,
  quote text default '',
  body text not null,
  mentions jsonb default '[]'::jsonb,
  resolved_at timestamptz default null,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now()
);

create index if not exists idx_document_comments_doc
  on public.document_comments (document_id, created_at);

alter table public.document_comments enable row level security;

drop policy if exists "comments_select_accessible" on public.document_comments;
create policy "comments_select_accessible"
  on public.document_comments
  for select
  to authenticated
  using (
    exists (
      select 1 from public.documents d
      where d.id = document_id
        and (d.owner_id = auth.uid() or coalesce(d.is_public, false) = true)
    )
    or exists (
      select 1 from public.collaborators c
      where c.document_id = document_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "comments_insert_editor_or_owner" on public.document_comments;
create policy "comments_insert_editor_or_owner"
  on public.document_comments
  for insert
  to authenticated
  with check (
    auth.uid() = author_id
    and (
      exists (
        select 1 from public.documents d
        where d.id = document_id and d.owner_id = auth.uid()
      )
      or exists (
        select 1 from public.collaborators c
        where c.document_id = document_id and c.user_id = auth.uid() and c.role = 'editor'
      )
    )
  );

drop policy if exists "comments_update_editor_or_owner" on public.document_comments;
create policy "comments_update_editor_or_owner"
  on public.document_comments
  for update
  to authenticated
  using (
    exists (
      select 1 from public.documents d
      where d.id = document_id and d.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.collaborators c
      where c.document_id = document_id and c.user_id = auth.uid() and c.role = 'editor'
    )
  );

drop policy if exists "comments_delete_author_or_owner" on public.document_comments;
create policy "comments_delete_author_or_owner"
  on public.document_comments
  for delete
  to authenticated
  using (
    auth.uid() = author_id
    or exists (
      select 1 from public.documents d
      where d.id = document_id and d.owner_id = auth.uid()
    )
  );

create table if not exists public.document_activities (
  id uuid primary key default gen_random_uuid(),
  document_id uuid references public.documents(id) on delete cascade,
  workspace_id uuid default null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  action_type text not null,
  summary text not null,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create index if not exists idx_document_activities_doc
  on public.document_activities (document_id, created_at desc);

alter table public.document_activities enable row level security;

drop policy if exists "activities_select_accessible" on public.document_activities;
create policy "activities_select_accessible"
  on public.document_activities
  for select
  to authenticated
  using (
    document_id is null
    or exists (
      select 1 from public.documents d
      where d.id = document_id and d.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.collaborators c
      where c.document_id = document_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "activities_insert_authenticated" on public.document_activities;
create policy "activities_insert_authenticated"
  on public.document_activities
  for insert
  to authenticated
  with check (auth.uid() = actor_id);


-- ============================================================================
-- PHASE 6: Document Images Storage Bucket (F45)
-- ============================================================================

insert into storage.buckets (id, name, public)
values ('document-images', 'document-images', true)
on conflict (id) do update set public = true;

drop policy if exists "doc_images_public_read" on storage.objects;
create policy "doc_images_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'document-images');

drop policy if exists "doc_images_authenticated_insert" on storage.objects;
create policy "doc_images_authenticated_insert"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'document-images');


-- ============================================================================
-- PHASE 7: Version History Author & Snapshot Metadata (F47, F48, F50)
-- ============================================================================

alter table public.document_versions
  add column if not exists author_email text default null;


-- ============================================================================
-- PHASE 8: Workspaces, Workspace Members, Folders & Nested Folders (F51–F55)
-- ============================================================================

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text default '',
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz default now()
);

create table if not exists public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_email text default '',
  role text not null default 'member' check (role in ('owner', 'admin', 'member', 'viewer')),
  created_at timestamptz default now(),
  unique (workspace_id, user_id)
);

create or replace function public.is_workspace_owner(p_ws_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.workspaces
    where id = p_ws_id and owner_id = auth.uid()
  );
$$;

create or replace function public.is_workspace_member(p_ws_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = p_ws_id and user_id = auth.uid()
  );
$$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;

drop policy if exists "workspaces_select_member_or_owner" on public.workspaces;
create policy "workspaces_select_member_or_owner"
  on public.workspaces
  for select
  to authenticated
  using (owner_id = auth.uid() or public.is_workspace_member(id));

drop policy if exists "workspaces_insert_owner" on public.workspaces;
create policy "workspaces_insert_owner"
  on public.workspaces
  for insert
  to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "workspaces_update_owner" on public.workspaces;
create policy "workspaces_update_owner"
  on public.workspaces
  for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "workspaces_delete_owner" on public.workspaces;
create policy "workspaces_delete_owner"
  on public.workspaces
  for delete
  to authenticated
  using (owner_id = auth.uid());

drop policy if exists "workspace_members_select" on public.workspace_members;
create policy "workspace_members_select"
  on public.workspace_members
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_workspace_owner(workspace_id) or public.is_workspace_member(workspace_id));

drop policy if exists "workspace_members_insert_owner" on public.workspace_members;
create policy "workspace_members_insert_owner"
  on public.workspace_members
  for insert
  to authenticated
  with check (public.is_workspace_owner(workspace_id));

drop policy if exists "workspace_members_update_owner" on public.workspace_members;
create policy "workspace_members_update_owner"
  on public.workspace_members
  for update
  to authenticated
  using (public.is_workspace_owner(workspace_id));

drop policy if exists "workspace_members_delete_owner_or_self" on public.workspace_members;
create policy "workspace_members_delete_owner_or_self"
  on public.workspace_members
  for delete
  to authenticated
  using (user_id = auth.uid() or public.is_workspace_owner(workspace_id));

create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  parent_folder_id uuid references public.folders(id) on delete cascade,
  name text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now()
);

alter table public.folders enable row level security;

drop policy if exists "folders_select_ws" on public.folders;
create policy "folders_select_ws"
  on public.folders
  for select
  to authenticated
  using (public.is_workspace_owner(workspace_id) or public.is_workspace_member(workspace_id));

drop policy if exists "folders_modify_ws" on public.folders;
create policy "folders_modify_ws"
  on public.folders
  for all
  to authenticated
  using (public.is_workspace_owner(workspace_id) or public.is_workspace_member(workspace_id))
  with check (public.is_workspace_owner(workspace_id) or public.is_workspace_member(workspace_id));

alter table public.documents
  add column if not exists workspace_id uuid references public.workspaces(id) on delete set null,
  add column if not exists folder_id uuid references public.folders(id) on delete set null;

create index if not exists idx_documents_workspace_folder
  on public.documents (workspace_id, folder_id);
