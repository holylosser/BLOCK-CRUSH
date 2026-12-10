-- ════════════════════════════════════════════════════════════════════
--  TESSERA — Supabase schema
--  Run this once in: Supabase Dashboard → SQL Editor → New query → Run
--  Safe to re-run (idempotent).
-- ════════════════════════════════════════════════════════════════════

-- ── 1. PROFILES ─────────────────────────────────────────────────────
-- One row per user. Linked 1:1 to Supabase's own auth.users table
-- (which stores the bcrypt-hashed password — we never touch it).
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text not null
              check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  created_at  timestamptz not null default now()
);
-- Case-insensitive uniqueness: "Ali" and "ali" can't both exist.
create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username));

-- ── 2. SCORES ───────────────────────────────────────────────────────
create table if not exists public.scores (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  score       int  not null check (score >= 0 and score <= 5000000),
  lines       int  not null default 0 check (lines >= 0),
  moves       int  not null default 0 check (moves >= 0),
  created_at  timestamptz not null default now()
);
create index if not exists scores_score_idx   on public.scores (score desc);
create index if not exists scores_user_idx    on public.scores (user_id, created_at desc);
create index if not exists scores_created_idx on public.scores (created_at desc);

-- ── 3. ROW LEVEL SECURITY ───────────────────────────────────────────
-- RLS = the database itself refuses anything not explicitly allowed,
-- even though the browser holds the public "anon" key.
alter table public.profiles enable row level security;
alter table public.scores   enable row level security;

drop policy if exists "profiles are public"  on public.profiles;
create policy "profiles are public" on public.profiles
  for select to anon, authenticated using (true);

drop policy if exists "read own scores" on public.scores;
create policy "read own scores" on public.scores
  for select to authenticated using (user_id = auth.uid());

-- NOTE: there is deliberately NO insert/update/delete policy on scores.
-- The only way to write a score is through submit_score() below,
-- which validates it server-side.
revoke insert, update, delete on public.scores   from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;

-- ── 4. AUTO-CREATE PROFILE ON SIGN-UP ───────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'username'), ''),
      'player_' || substr(replace(new.id::text, '-', ''), 1, 8)
    )
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── 5. RPC: is a username free? (used live on the sign-up form) ─────
create or replace function public.username_available(p_name text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_name ~ '^[A-Za-z0-9_]{3,16}$'
     and not exists (select 1 from profiles where lower(username) = lower(p_name));
$$;

-- ── 6. RPC: submit a score (the ONLY write path) ────────────────────
-- Anti-cheat sanity checks:
--   • must be logged in
--   • score must be plausible for the number of moves
--     (max per move: 9 tiles + 270 line bonus × 5 combo cap + 300 board-clear ≈ 1,660)
--   • at most one submission every 10 seconds per user
create or replace function public.submit_score(p_score int, p_lines int, p_moves int)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  uid     uuid := auth.uid();
  last_at timestamptz;
  v_best  int;
  v_rank  bigint;
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;
  if p_score < 0 or p_lines < 0 or p_moves < 1 or p_score > 5000000 then
    raise exception 'Invalid score';
  end if;
  if p_score > p_moves * 1700 or p_lines > p_moves * 6 then
    raise exception 'Score rejected';
  end if;

  select max(created_at) into last_at from scores where user_id = uid;
  if last_at is not null and last_at > now() - interval '10 seconds' then
    raise exception 'Too many submissions, wait a few seconds';
  end if;

  insert into scores (user_id, score, lines, moves)
  values (uid, p_score, p_lines, p_moves);

  select max(score) into v_best from scores where user_id = uid;

  select count(*) + 1 into v_rank
  from (select max(score) as m from scores group by user_id) t
  where t.m > v_best;

  return json_build_object('best', v_best, 'rank', v_rank);
end $$;

-- ── 7. RPC: leaderboard (best score per player) ─────────────────────
create or replace function public.get_leaderboard(p_period text default 'all', p_limit int default 50)
returns table (rank bigint, username text, score int, lines int, is_me boolean)
language sql stable security definer set search_path = public
as $$
  with filtered as (
    select s.*
    from scores s
    where case p_period
            when 'day'  then s.created_at > now() - interval '1 day'
            when 'week' then s.created_at > now() - interval '7 days'
            else true
          end
  ),
  best as (
    select distinct on (user_id) user_id, score, lines, created_at
    from filtered
    order by user_id, score desc, created_at asc
  )
  select rank() over (order by b.score desc, b.created_at asc),
         p.username, b.score, b.lines,
         (b.user_id = auth.uid())
  from best b
  join profiles p on p.id = b.user_id
  order by b.score desc, b.created_at asc
  limit least(greatest(p_limit, 1), 100);
$$;

-- ── 8. WHO MAY CALL WHAT ────────────────────────────────────────────
revoke all on function public.submit_score(int, int, int)      from public, anon;
grant execute on function public.submit_score(int, int, int)   to authenticated;
grant execute on function public.get_leaderboard(text, int)    to anon, authenticated;
grant execute on function public.username_available(text)      to anon, authenticated;
revoke all on function public.handle_new_user()                from public, anon, authenticated;
