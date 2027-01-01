create table if not exists public.kinopoisk_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_request_at timestamptz not null default '-infinity'
);

alter table public.kinopoisk_rate_limits enable row level security;

create or replace function public.consume_kinopoisk_rate_limit(
  p_user_id uuid,
  p_interval_ms integer default 2000
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  insert into public.kinopoisk_rate_limits as limits (user_id, last_request_at)
  values (p_user_id, clock_timestamp())
  on conflict (user_id) do update
    set last_request_at = excluded.last_request_at
    where limits.last_request_at <= excluded.last_request_at
      - (greatest(p_interval_ms, 0) * interval '1 millisecond');

  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke all on function public.consume_kinopoisk_rate_limit(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_kinopoisk_rate_limit(uuid, integer) to service_role;
