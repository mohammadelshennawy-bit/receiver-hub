-- مركز الريسيفر: المخطط الأساسي. القراءة العامة للأجهزة والتحديثات، والنسخ الاحتياطية لصاحبها فقط.
create table public.devices (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  manufacturer text not null,
  model text not null,
  chipsets text[] not null default '{}',
  flash_mb smallint[] not null default '{}' check (flash_mb <@ array[4, 8, 16]::smallint[]),
  hardware_ids text[] not null default '{}',
  software_families text[] not null default '{}',
  server text,
  remote text,
  channel_extensions text[] not null default '{}',
  adapter_status text not null check (adapter_status in ('full', 'experimental', 'needs-template')),
  profile jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.updates (
  id text primary key,
  title text not null,
  brand text, model text, chipset text, version text, previous_version text,
  kind text not null check (kind in ('channels', 'tv', 'firmware', 'flash-dump', 'unknown')),
  status text not null check (status in ('verified', 'review', 'flash-warning')),
  confidence real not null check (confidence between 0 and 1),
  detected_at timestamptz not null,
  published_at timestamptz,
  url text not null check (url ~ '^https?://'),
  source_id text not null,
  source_name text not null,
  size bigint,
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  notes text,
  classified_by text not null default 'rules' check (classified_by in ('rules', 'gemini', 'manual'))
);
create index updates_detected_idx on public.updates (detected_at desc);
create index updates_chipset_idx on public.updates (chipset, detected_at desc);
create index updates_brand_idx on public.updates (brand, detected_at desc);

create table public.scan_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null,
  ok boolean not null,
  added integer not null,
  duration_ms integer not null,
  sources jsonb not null
);
create index scan_runs_ran_idx on public.scan_runs (ran_at desc);

create table public.user_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  -- حد 8MB لكل نسخة حفاظًا على سعة الطبقة المجانية
  payload jsonb not null check (octet_length(payload::text) <= 8 * 1024 * 1024),
  created_at timestamptz not null default now()
);
create index user_backups_user_idx on public.user_backups (user_id, created_at desc);

alter table public.devices enable row level security;
alter table public.updates enable row level security;
alter table public.scan_runs enable row level security;
alter table public.user_backups enable row level security;

-- لا سياسات كتابة على الجداول العامة: لا يكتب فيها إلا سكربت الفحص بالمفتاح السري (service role).
create policy "devices are public" on public.devices for select to anon, authenticated using (true);
create policy "updates are public" on public.updates for select to anon, authenticated using (true);
create policy "scan runs are public" on public.scan_runs for select to anon, authenticated using (true);

create policy "read own backups" on public.user_backups for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own backups" on public.user_backups for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "delete own backups" on public.user_backups for delete to authenticated using ((select auth.uid()) = user_id);

grant select on public.devices, public.updates, public.scan_runs to anon, authenticated;
grant select, insert, delete on public.user_backups to authenticated;
grant all on public.devices, public.updates, public.scan_runs, public.user_backups to service_role;

-- الاحتفاظ بآخر 20 نسخة لكل مستخدم
create function public.trim_user_backups() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.user_backups b where b.user_id = new.user_id and b.id in (
    select id from public.user_backups where user_id = new.user_id order by created_at desc, id offset 20
  );
  return null;
end $$;
revoke execute on function public.trim_user_backups() from public, anon, authenticated;
create trigger trim_user_backups after insert on public.user_backups for each row execute function public.trim_user_backups();
