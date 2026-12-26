# Supabase setup

The app runs without Supabase. Without both environment variables it shows **Local demo** and uses a room-scoped `localStorage` cache plus `BroadcastChannel` for same-browser tabs. With Supabase configured, the top bar shows **Syncing**, **Realtime**, or **Offline** as the connection changes.

## 1. Create the room-state table

Run this in the Supabase SQL editor:

```sql
create table if not exists public.rooms (
  id text primary key,
  state_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.rooms enable row level security;

create policy "Room codes can read room state"
  on public.rooms for select to anon, authenticated using (true);
create policy "Room codes can create room state"
  on public.rooms for insert to anon, authenticated with check (true);
create policy "Room codes can update room state"
  on public.rooms for update to anon, authenticated using (true) with check (true);

create or replace function public.jsonb_deep_merge(target jsonb, patch jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  result jsonb := target;
  item_key text;
  item_value jsonb;
begin
  if jsonb_typeof(target) <> 'object' or jsonb_typeof(patch) <> 'object' then
    return patch;
  end if;

  for item_key, item_value in select key, value from jsonb_each(patch) loop
    if result ? item_key
       and jsonb_typeof(result -> item_key) = 'object'
       and jsonb_typeof(item_value) = 'object' then
      result := jsonb_set(result, array[item_key], public.jsonb_deep_merge(result -> item_key, item_value), true);
    else
      result := jsonb_set(result, array[item_key], item_value, true);
    end if;
  end loop;
  return result;
end;
$$;

create or replace function public.merge_room_state(p_room_id text, p_state jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.rooms as room (id, state_json, updated_at)
  values (p_room_id, p_state, now())
    on conflict (id) do update
    set state_json = public.jsonb_deep_merge(room.state_json, excluded.state_json),
      updated_at = now();
end;
$$;

grant execute on function public.merge_room_state(text, jsonb) to anon, authenticated;

alter publication supabase_realtime add table public.rooms;
```

If the table is already in the `supabase_realtime` publication, skip the final statement.

## 2. Create the media bucket and policies

Create a **public** Storage bucket named `scrapbook-media`, then run:

```sql
create policy "Room members can view scrapbook media"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'scrapbook-media');
create policy "Room members can upload scrapbook media"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'scrapbook-media');
create policy "Room members can update scrapbook media"
  on storage.objects for update to anon, authenticated
  using (bucket_id = 'scrapbook-media') with check (bucket_id = 'scrapbook-media');
```

The app optimizes images in the browser before upload. If Storage is unavailable, it keeps the optimized data URL in the room state instead.

The `merge_room_state` RPC performs an atomic recursive JSONB merge, so simultaneous edits to separate player score fields do not replace the entire room snapshot. The client has a read/merge/upsert fallback, but install this RPC for reliable concurrent editing.

## 3. Configure the app

Copy `.env.example` to `.env` and set the Supabase project URL and anon key. For desktop builds, set `VITE_PUBLIC_APP_URL` to the deployed web app origin for valid cross-device invites. Restart Vite after changing environment variables.

**Privacy note:** this app intentionally has no login. Anyone with a room code can read and edit that room, and the policies above allow anonymous operations. Treat room codes as shareable links, not as private credentials; do not put sensitive information or images in a room.