-- ============================================================================
-- Schema SQL pentru sistemul de conturi Rentz Online (Supabase PostgreSQL)
-- ============================================================================

-- 1. Tabelul de profiluri
-- username = ID-ul contului folosit la autentificare (login)
-- display_name = numele afisat in joc, ales la prima autentificare (initial NULL)
-- display_name_changed_at = momentul ultimei schimbari ulterioare a nickname-ului (cooldown 5 zile)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (char_length(trim(username)) between 3 and 18),
  username_lower text generated always as (lower(trim(username))) stored unique,
  display_name text check (display_name is null or char_length(trim(display_name)) between 2 and 18),
  display_name_lower text generated always as (lower(trim(display_name))) stored unique,
  display_name_changed_at timestamptz,
  avatar_url text,
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint chk_profiles_avatar_url_safe check (
    avatar_url is null
    or (
      char_length(avatar_url) <= 500
      and avatar_url like 'https://%/storage/v1/object/public/avatars/' || id::text || '/%'
    )
  )
);

alter table public.profiles enable row level security;

-- Acordare acces pentru Data API (accesul la randuri ramane controlat strict de RLS; DELETE este interzis)
revoke delete on table public.profiles from public, anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on table public.profiles to anon, authenticated;
grant insert on table public.profiles to authenticated;
grant update (display_name, preferences, avatar_url) on table public.profiles to authenticated;

-- Politici de securitate (RLS)
drop policy if exists "Citire publica profiluri" on public.profiles;
create policy "Citire publica profiluri"
  on public.profiles for select
  to anon, authenticated
  using (true);

drop policy if exists "Utilizatorii isi pot crea propriul profil" on public.profiles;
create policy "Utilizatorii isi pot crea propriul profil"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Utilizatorii isi pot actualiza propriul profil" on public.profiles;
create policy "Utilizatorii isi pot actualiza propriul profil"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 2. Trigger pentru limitarea schimbarii nickname-ului la o data la 5 zile
create or replace function public.enforce_display_name_cooldown()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if old.display_name is not null and new.display_name is distinct from old.display_name then
    if old.display_name_changed_at is not null
       and now() < old.display_name_changed_at + interval '5 days' then
      raise exception 'NICKNAME_COOLDOWN_ACTIVE';
    end if;
    new.display_name_changed_at := now();
  else
    new.display_name_changed_at := old.display_name_changed_at;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_display_name_cooldown() from public, anon;
grant execute on function public.enforce_display_name_cooldown() to authenticated;

drop trigger if exists trg_enforce_display_name_cooldown on public.profiles;
create trigger trg_enforce_display_name_cooldown
  before update on public.profiles
  for each row execute procedure public.enforce_display_name_cooldown();

-- 3. Trigger automat la inregistrare: salveaza username-ul de login (display_name ramane NULL pana la primul login)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 4. Functie securizata pentru autentificarea dupa Username-ul contului
create or replace function public.get_email_for_login(p_username text)
returns text
language plpgsql
security definer set search_path = public, auth
as $$
declare
  v_email text;
begin
  select u.email into v_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.username_lower = lower(trim(p_username))
  limit 1;
  return v_email;
end;
$$;

revoke all on function public.get_email_for_login(text) from public, anon, authenticated;
grant execute on function public.get_email_for_login(text) to service_role;

notify pgrst, 'reload schema';


-- 5. Istoric Meciuri & Statistici Jucatori
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  room_code text not null,
  num_players smallint not null check (num_players between 3 and 6),
  total_rounds smallint not null,
  winner_user_id uuid references public.profiles(id) on delete set null,
  winner_name text not null,
  won_by_zero boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.match_players (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  display_name text not null,
  place smallint not null check (place between 1 and 6),
  final_score integer not null,
  is_winner boolean not null default false,
  is_zero_winner boolean not null default false,
  was_bot boolean not null default false,
  blind_rounds_chosen smallint not null default 0,
  blind_eligible_rounds smallint,
  blind_net_points integer not null default 0,
  king_of_hearts_taken smallint not null default 0,
  ten_of_clubs_taken smallint not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_matches_created_at on public.matches (created_at desc);
create index if not exists idx_matches_winner_user_id on public.matches (winner_user_id);
create index if not exists idx_match_players_match_id on public.match_players (match_id);
create index if not exists idx_match_players_user_created on public.match_players (user_id, created_at desc);

alter table public.matches enable row level security;
alter table public.match_players enable row level security;

revoke all on table public.matches from public, anon, authenticated;
revoke all on table public.match_players from public, anon, authenticated;
grant select on table public.matches to authenticated;
grant select on table public.match_players to authenticated;
grant all on table public.matches to service_role;
grant all on table public.match_players to service_role;

drop policy if exists "Utilizatorii autentificati pot citi meciurile" on public.matches;
create policy "Utilizatorii autentificati pot citi meciurile"
  on public.matches for select to authenticated
  using ((select auth.uid()) is not null);

drop policy if exists "Participantii pot inregistra meciuri" on public.matches;
create policy "Participantii pot inregistra meciuri"
  on public.matches for insert to service_role
  with check (true);

drop policy if exists "Utilizatorii autentificati pot citi participantii" on public.match_players;
create policy "Utilizatorii autentificati pot citi participantii"
  on public.match_players for select to authenticated
  using ((select auth.uid()) is not null);

drop policy if exists "Participantii pot inregistra rezultatele meciului" on public.match_players;
create policy "Participantii pot inregistra rezultatele meciului"
  on public.match_players for insert to service_role
  with check (true);

create or replace function public.record_completed_match(
  p_room_code text,
  p_num_players smallint,
  p_total_rounds smallint,
  p_winner_user_id uuid,
  p_winner_name text,
  p_won_by_zero boolean,
  p_players jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match_id uuid;
  v_item jsonb;
begin
  if jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) < 3 or jsonb_array_length(p_players) > 6 then
    raise exception 'INVALID_MATCH_PLAYERS';
  end if;

  insert into public.matches (
    room_code, num_players, total_rounds, winner_user_id, winner_name, won_by_zero
  )
  values (
    left(coalesce(p_room_code, ''), 12),
    p_num_players,
    p_total_rounds,
    p_winner_user_id,
    left(coalesce(p_winner_name, 'Jucător'), 32),
    coalesce(p_won_by_zero, false)
  )
  returning id into v_match_id;

  for v_item in select * from jsonb_array_elements(p_players)
  loop
    insert into public.match_players (
      match_id, user_id, display_name, place, final_score,
      is_winner, is_zero_winner, was_bot,
      blind_rounds_chosen, blind_eligible_rounds, blind_net_points, king_of_hearts_taken, ten_of_clubs_taken
    )
    values (
      v_match_id,
      nullif(v_item->>'user_id', '')::uuid,
      left(coalesce(v_item->>'display_name', 'Jucător'), 32),
      (v_item->>'place')::smallint,
      (v_item->>'final_score')::integer,
      coalesce((v_item->>'is_winner')::boolean, false),
      coalesce((v_item->>'is_zero_winner')::boolean, false),
      coalesce((v_item->>'was_bot')::boolean, false),
      coalesce((v_item->>'blind_rounds_chosen')::smallint, 0),
      case
        when v_item ? 'blind_eligible_rounds' and nullif(v_item->>'blind_eligible_rounds', '') is not null
          then greatest(0, (v_item->>'blind_eligible_rounds')::integer)::smallint
        else null
      end,
      coalesce((v_item->>'blind_net_points')::integer, 0),
      coalesce((v_item->>'king_of_hearts_taken')::smallint, 0),
      coalesce((v_item->>'ten_of_clubs_taken')::smallint, 0)
    );
  end loop;

  return v_match_id;
end;
$$;

revoke all on function public.record_completed_match(text, smallint, smallint, uuid, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.record_completed_match(text, smallint, smallint, uuid, text, boolean, jsonb) to service_role;


-- 6. Storage Bucket pentru Avatare de Profil (512 KB max, imagini publice, scriere strict pe folderul propriu user_id)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  524288,
  array['image/webp', 'image/jpeg', 'image/png', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Citire publica avatare" on storage.objects;
create policy "Citire publica avatare"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists "Incarcare avatar propriu" on storage.objects;
create policy "Incarcare avatar propriu"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Actualizare avatar propriu" on storage.objects;
create policy "Actualizare avatar propriu"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Stergere avatar propriu" on storage.objects;
create policy "Stergere avatar propriu"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );


-- 7. Sistem de Prieteni (Cereri de prietenie & Lista de Prieteni)
create table if not exists public.friendships (
  id bigint generated always as identity primary key,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  pair_low uuid generated always as (least(requester_id, addressee_id)) stored,
  pair_high uuid generated always as (greatest(requester_id, addressee_id)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_no_self_friendship check (requester_id <> addressee_id),
  constraint uq_friendship_pair unique (pair_low, pair_high)
);

create index if not exists idx_friendships_requester on public.friendships (requester_id, status);
create index if not exists idx_friendships_addressee on public.friendships (addressee_id, status);

alter table public.friendships enable row level security;

revoke all on table public.friendships from public, anon;
grant select, insert, update, delete on table public.friendships to authenticated;
grant all on table public.friendships to service_role;

drop policy if exists "Citire relatii proprii" on public.friendships;
create policy "Citire relatii proprii"
  on public.friendships for select
  to authenticated
  using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);

drop policy if exists "Trimitere cerere prietenie" on public.friendships;
create policy "Trimitere cerere prietenie"
  on public.friendships for insert
  to authenticated
  with check ((select auth.uid()) = requester_id and status = 'pending');

drop policy if exists "Acceptare cerere prietenie" on public.friendships;
create policy "Acceptare cerere prietenie"
  on public.friendships for update
  to authenticated
  using ((select auth.uid()) = addressee_id and status = 'pending')
  with check ((select auth.uid()) = addressee_id and status = 'accepted');

drop policy if exists "Stergere prietenie sau cerere" on public.friendships;
create policy "Stergere prietenie sau cerere"
  on public.friendships for delete
  to authenticated
  using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);

notify pgrst, 'reload schema';


-- 8. Prezenta Zilnica & Statistici Panou Administrator
alter table public.profiles
  add column if not exists last_seen_at timestamptz;

create index if not exists idx_profiles_last_seen_at
  on public.profiles (last_seen_at desc nulls last);

create index if not exists idx_profiles_created_at
  on public.profiles (created_at desc);

create table if not exists public.user_daily_activity (
  activity_date date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  visits_count integer not null default 1,
  primary key (activity_date, user_id)
);

create index if not exists idx_user_daily_activity_user_date
  on public.user_daily_activity (user_id, activity_date desc);

alter table public.user_daily_activity enable row level security;

revoke all on table public.user_daily_activity from public, anon, authenticated;
grant all on table public.user_daily_activity to service_role;

drop policy if exists "Acces exclusiv server pe activitatea zilnica" on public.user_daily_activity;
create policy "Acces exclusiv server pe activitatea zilnica"
  on public.user_daily_activity
  for all
  to service_role
  using (true)
  with check (true);

create or replace function public.record_user_presence(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date;
begin
  if p_user_id is null then
    return;
  end if;

  v_today := (now() at time zone 'Europe/Bucharest')::date;

  update public.profiles
  set last_seen_at = now()
  where id = p_user_id
    and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');

  insert into public.user_daily_activity (activity_date, user_id, first_seen_at, last_seen_at, visits_count)
  values (v_today, p_user_id, now(), now(), 1)
  on conflict (activity_date, user_id) do update
  set last_seen_at = now(),
      visits_count = case
        when public.user_daily_activity.last_seen_at < now() - interval '15 minutes'
          then public.user_daily_activity.visits_count + 1
        else public.user_daily_activity.visits_count
      end
  where public.user_daily_activity.last_seen_at < now() - interval '5 minutes';
end;
$$;

revoke all on function public.record_user_presence(uuid) from public, anon, authenticated;
grant execute on function public.record_user_presence(uuid) to service_role;

notify pgrst, 'reload schema';
