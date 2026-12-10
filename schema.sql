begin;
create table if not exists public.sky_scores (
  player uuid primary key references auth.users(id) on delete cascade,
  name text not null check (name ~ '^[A-Za-z0-9_]{3,16}$'),
  score integer not null check(score > 0),
  achieved timestamptz not null default now()
);
alter table public.sky_scores enable row level security;
revoke all on public.sky_scores from public, anon, authenticated;
grant select, insert, update on public.sky_scores to service_role;

create or replace function public.sky_record(p_player uuid,p_name text,p_score integer)
returns void language sql security invoker set search_path = '' as $$
  insert into public.sky_scores as current_best (player,name,score)
    values(p_player,p_name,p_score)
    on conflict (player) do update
    set score = excluded.score, name = excluded.name, achieved = now()
    where excluded.score > current_best.score;
$$;
revoke all on function public.sky_record(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.sky_record(uuid,text,integer) to service_role;
commit;
