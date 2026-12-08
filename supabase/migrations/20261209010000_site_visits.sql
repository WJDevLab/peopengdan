-- 방문자 수 집계 (2026-12-09)
--
-- 브라우저마다 무작위 방문자 ID(쿠키 ppd_vid)를 하나 주고, 그 ID가 온 날마다 한 줄을 남긴다.
-- IP·브라우저 정보·로그인 계정은 저장하지 않는다. 검색엔진 로봇은 서버(/api/visit)에서 거른다.
-- 어드민 화면(/admin/members)이 24시간·7일·30일·전체 고유 방문자 수를 보여준다.
--
-- 읽기·쓰기 모두 서버(service_role)만 한다. 공개 키로는 표도 함수도 건드릴 수 없다.

create table if not exists public.site_visits (
  visitor_id    uuid not null,
  -- 한국 날짜 기준 하루
  day           date not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  -- 그날 들어온 횟수(같은 브라우저는 30분에 한 번만 센다)
  hits          integer not null default 1,
  primary key (visitor_id, day)
);

create index if not exists site_visits_last_seen_idx on public.site_visits (last_seen_at);

alter table public.site_visits enable row level security;
-- 정책을 만들지 않는다 = anon·authenticated 는 읽기·쓰기 불가. 권한도 같이 거둔다.
revoke all on public.site_visits from anon, authenticated;

comment on table public.site_visits is
  '고유 방문자 집계. 방문자 ID(무작위 쿠키)별 하루 한 줄. 개인 식별 정보 없음. service_role 전용.';

-- 방문 한 번 기록. 같은 날 다시 오면 마지막 방문 시각과 횟수만 올린다.
create or replace function public.record_visit(p_visitor uuid)
returns void
language sql
set search_path = public
as $$
  insert into site_visits (visitor_id, day)
  values (p_visitor, (now() at time zone 'Asia/Seoul')::date)
  on conflict (visitor_id, day)
  do update set last_seen_at = now(), hits = site_visits.hits + 1;
$$;

-- 기간별 고유 방문자 수. 기간은 지금부터 거꾸로 센다(24시간·7일·30일), 전체는 처음부터.
-- since 는 집계를 시작한 날(첫 기록의 한국 날짜).
create or replace function public.visitor_counts()
returns table (last_24h bigint, last_7d bigint, last_30d bigint, all_time bigint, since date)
language sql
stable
set search_path = public
as $$
  select
    count(distinct visitor_id) filter (where last_seen_at >= now() - interval '24 hours'),
    count(distinct visitor_id) filter (where last_seen_at >= now() - interval '7 days'),
    count(distinct visitor_id) filter (where last_seen_at >= now() - interval '30 days'),
    count(distinct visitor_id),
    min(day)
  from site_visits;
$$;

revoke all on function public.record_visit(uuid) from public, anon, authenticated;
revoke all on function public.visitor_counts() from public, anon, authenticated;
grant execute on function public.record_visit(uuid) to service_role;
grant execute on function public.visitor_counts() to service_role;
