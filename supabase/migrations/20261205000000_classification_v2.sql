-- 분류 규칙 v2 (2026-12-05)
--
-- 분류 규칙을 TypeScript(classify.ts)에서 SQL 함수 한 곳으로 옮긴다.
-- 수집기와 재채점이 같은 함수를 부르므로 규칙이 갈라지지 않고,
-- 서비스 롤 키 없이도 운영 DB에서 바로 재채점할 수 있다.
--
-- 바뀌는 것
--   1) video_people.source 에 hashtag·credit 추가.
--      예전에는 hashtag 태그가 체크 제약에 막혀 영상 하나의 태그가 통째로 저장되지 않았다.
--   2) channels.is_clip — 외부 채널 중 수집 영상의 80% 이상이 세로(숏츠)인 팬 클립 채널.
--      clip_override 가 있으면 자동 판정보다 우선한다(아는형님처럼 잘못 잡힌 채널 수동 해제용).
--   3) channels.boilerplate_people — 비외부 채널의 최근 60편 중 70% 이상에 이름이 있으면
--      설명란 고정 문구로 보고 출연 크레딧으로 인정하지 않는다.
--   4) person_names — 풀네임·이름·별칭. 이선민 별칭(이대길·황득근·따릉맨)은 풀네임처럼 취급한다.
--   5) 더면상은 채널 소유(owner_person)를 해제한다. 이선민·별칭이 표기된 영상만 노출된다.
--
-- 인물 출처 우선순위(인물당 하나)
--   channel > title > hashtag > credit > description
--   channel     본인 채널이거나 채널명에 풀네임
--   title       제목에 풀네임·별칭
--   hashtag     설명란 해시태그가 #풀네임·#별칭
--   credit      비외부 채널 설명란의 풀네임(고정 문구 아님)
--   description 비외부 채널 설명란의 고정 문구 — 태그만 달고 노출 근거로는 쓰지 않는다
--   외부 채널 설명란의 이름 언급은 태그도 달지 않는다.

-- ── 1) 태그 출처 ─────────────────────────────────────────────
alter table public.video_people drop constraint if exists video_people_source_check;
alter table public.video_people add constraint video_people_source_check
  check (source in ('channel', 'title', 'hashtag', 'credit', 'description', 'manual'));

-- ── 2·3) 채널 플래그 ────────────────────────────────────────
alter table public.channels
  add column if not exists is_clip boolean not null default false,
  add column if not exists clip_override boolean,
  add column if not exists boilerplate_people text[] not null default '{}';

comment on column public.channels.is_clip is
  '팬 클립(숏츠 재가공) 채널. refresh_channel_flags()가 채운다. 목록에서 토글로 숨긴다.';
comment on column public.channels.clip_override is
  'null이면 자동 판정. true/false면 is_clip을 이 값으로 고정한다.';
comment on column public.channels.boilerplate_people is
  '설명란 고정 문구에 이름이 들어 있는 인물. 이 인물의 설명란 언급은 크레딧으로 치지 않는다.';

-- ── 4) 인물 이름표 ──────────────────────────────────────────
create table if not exists public.person_names (
  person text not null check (person in ('yongju', 'seonmin', 'yeongwoo')),
  name   text not null check (name = lower(name) and length(name) >= 2),
  kind   text not null check (kind in ('full', 'given', 'alias')),
  primary key (person, name)
);

alter table public.person_names enable row level security;
drop policy if exists "public read person_names" on public.person_names;
create policy "public read person_names" on public.person_names for select using (true);
revoke insert, update, delete, truncate on public.person_names from anon, authenticated;

insert into public.person_names (person, name, kind) values
  ('yongju',   '이용주', 'full'),
  ('yongju',   '용주',   'given'),
  ('seonmin',  '이선민', 'full'),
  ('seonmin',  '선민',   'given'),
  ('seonmin',  '이대길', 'alias'),
  ('seonmin',  '황득근', 'alias'),
  ('seonmin',  '따릉맨', 'alias'),
  ('yeongwoo', '유영우', 'full'),
  ('yeongwoo', '영우',   'given')
on conflict (person, name) do nothing;

-- ── 5) 더면상 소유 해제 ─────────────────────────────────────
update public.channels set owner_person = null
where youtube_channel_id = 'UCL78V7SKGFWqIaNinBcn7-A';

-- ── 채널 플래그 갱신 ────────────────────────────────────────
create or replace function public.refresh_channel_flags()
returns integer
language sql
set search_path = public
as $$
  with shorts as (
    select channel_id, count(*) as n, count(*) filter (where is_short) as s
    from videos
    group by channel_id
  ),
  recent as (
    select v.channel_id, lower(coalesce(v.description, '')) as d,
      row_number() over (partition by v.channel_id order by v.published_at desc) as rn
    from videos v
    join channels c on c.id = v.channel_id and c.trust_tier <> 'external'
  ),
  boiler as (
    select r.channel_id, pn.person
    from recent r
    cross join (select person, name from person_names where kind = 'full') pn
    where r.rn <= 60
    group by r.channel_id, pn.person
    having count(*) >= 10
       and count(*) filter (where strpos(r.d, pn.name) > 0) >= 0.7 * count(*)
  ),
  flags as (
    select c.id,
      coalesce(
        c.clip_override,
        c.trust_tier = 'external' and coalesce(s.n, 0) > 0 and s.s >= 0.8 * s.n
      ) as is_clip,
      coalesce(
        (select array_agg(b.person order by b.person) from boiler b where b.channel_id = c.id),
        '{}'
      ) as boilerplate_people
    from channels c
    left join shorts s on s.channel_id = c.id
  ),
  upd as (
    update channels c
    set is_clip = f.is_clip, boilerplate_people = f.boilerplate_people
    from flags f
    where f.id = c.id
      and (c.is_clip is distinct from f.is_clip
           or c.boilerplate_people is distinct from f.boilerplate_people)
    returning 1
  )
  select count(*)::int from upd;
$$;

-- ── 분류 계산(읽기 전용) ────────────────────────────────────
-- 점수표는 예전 classify.ts와 같다. 별칭은 풀네임처럼 센다.
--   등급 primary 60 / affiliate 35 / external 0, 본인 채널 +30,
--   제목·해시태그 인물 1명 +25 / 2명 이상 +35, 설명란 인물 +10, 시리즈 키워드 +15,
--   채널명 인물 +10, 풀네임 없이 이름만 -15, 외부 채널 블랙리스트 -40, 0~100으로 자름.
-- 노출: primary는 항상 published. 노출 근거(channel·title·hashtag·credit)가 없으면 hidden.
--       그 외 70점 이상 published, 25점 이상 maybe. manual_override 행은 status를 유지한다.
create or replace function public.video_classification(p_ids uuid[] default null)
returns table (
  video_id uuid,
  relevance_score integer,
  status text,
  category text,
  people text[],
  sources text[]
)
language sql
stable
set search_path = public
as $$
  with v as (
    select v.id, v.manual_override, v.status as cur_status,
      lower(v.title) as t,
      lower(coalesce(v.description, '')) as d,
      lower(c.title) as ct,
      c.trust_tier, c.owner_person, c.boilerplate_people
    from videos v
    join channels c on c.id = v.channel_id
    where p_ids is null or v.id = any(p_ids)
  ),
  vt as (
    select v.*,
      coalesce(array(select m[1] from regexp_matches(v.d, '#([^\s#]+)', 'g') as m), '{}') as tags
    from v
  ),
  hits as (
    select vt.id, p.person,
      case
        when vt.owner_person = p.person or strpos(vt.ct, p.full_name) > 0 then 'channel'
        when exists (select 1 from person_names n
                     where n.person = p.person and n.kind in ('full', 'alias')
                       and strpos(vt.t, n.name) > 0) then 'title'
        when exists (select 1 from person_names n
                     where n.person = p.person and n.kind in ('full', 'alias')
                       and n.name = any(vt.tags)) then 'hashtag'
        when vt.trust_tier <> 'external' and strpos(vt.d, p.full_name) > 0 then
          case when p.person = any(vt.boilerplate_people) then 'description' else 'credit' end
      end as source
    from vt
    cross join (select person, name as full_name from person_names where kind = 'full') p
  ),
  hit_agg as (
    select id,
      count(*) filter (where source in ('channel', 'title', 'hashtag', 'credit')) as qualifying,
      coalesce(array_agg(person order by person) filter (where source is not null), '{}') as people,
      coalesce(array_agg(source order by person) filter (where source is not null), '{}') as sources
    from hits
    group by id
  ),
  scored as (
    select vt.id, vt.manual_override, vt.cur_status, vt.trust_tier, vt.t, vt.d,
      greatest(0, least(100,
          case vt.trust_tier when 'primary' then 60 when 'affiliate' then 35 else 0 end
        + case when vt.owner_person is not null then 30 else 0 end
        + case (select count(distinct n.person) from person_names n
                where n.kind in ('full', 'alias')
                  and (strpos(vt.t, n.name) > 0 or n.name = any(vt.tags)))
            when 0 then 0 when 1 then 25 else 35 end
        + case when exists (select 1 from person_names n
                            where n.kind in ('full', 'alias') and strpos(vt.d, n.name) > 0)
            then 10 else 0 end
        + case when exists (select 1 from unnest(array['급습', '퍼스트펭귄', '퍼스트 펭귄', '용쥬르', '선민이네']) k
                            where strpos(vt.t || ' ' || vt.d, k) > 0)
            then 15 else 0 end
        + case when exists (select 1 from person_names n
                            where n.kind = 'full' and strpos(vt.ct, n.name) > 0)
            then 10 else 0 end
        + case when not exists (select 1 from person_names n
                                where n.kind in ('full', 'alias') and strpos(vt.t || ' ' || vt.d, n.name) > 0)
                and exists (select 1 from person_names n
                            where n.kind = 'given' and strpos(vt.t, n.name) > 0)
            then -15 else 0 end
        + case when vt.trust_tier = 'external'
                and exists (select 1 from unnest(array['수원fc', 'k리그', '프로축구', '축구선수', '아나운서',
                                                       '앵커', '국회의원', '변호사', '교수님']) k
                            where strpos(vt.t || ' ' || vt.d || ' ' || vt.ct, k) > 0)
            then -40 else 0 end
      )) as score
    from vt
  )
  select s.id,
    s.score,
    case
      when s.manual_override then s.cur_status
      when s.trust_tier = 'primary' then 'published'
      when coalesce(h.qualifying, 0) = 0 then 'hidden'
      when s.score >= 70 then 'published'
      when s.score >= 25 then 'maybe'
      else 'hidden'
    end,
    case
      when strpos(s.t || ' ' || s.d, '급습') > 0 then 'raid'
      when exists (select 1 from unnest(array['리믹스', '비트박스', '불후의 명곡', '알바몬', '커버', '노래']) k
                   where strpos(s.t || ' ' || s.d, k) > 0) then 'music'
      when exists (select 1 from unnest(array['브이로그', 'vlog', '일상']) k
                   where strpos(s.t || ' ' || s.d, k) > 0) then 'vlog'
      else 'etc'
    end,
    coalesce(h.people, '{}'),
    coalesce(h.sources, '{}')
  from scored s
  left join hit_agg h on h.id = s.id;
$$;

-- ── 분류 적용 ───────────────────────────────────────────────
-- 바뀐 행만 갱신한다. 태그는 집합으로 맞추되 manual 출처는 건드리지 않는다.
create or replace function public.classify_videos(p_ids uuid[] default null)
returns jsonb
language sql
set search_path = public
as $$
  with c as materialized (
    select * from video_classification(p_ids)
  ),
  upd as (
    update videos v
    set relevance_score = c.relevance_score, status = c.status, category = c.category, updated_at = now()
    from c
    where c.video_id = v.id
      and (v.relevance_score, v.status, v.category) is distinct from (c.relevance_score, c.status, c.category)
    returning v.id
  ),
  want as (
    select c.video_id, u.person, u.source
    from c
    cross join lateral unnest(c.people, c.sources) as u(person, source)
  ),
  del as (
    delete from video_people vp
    where vp.video_id in (select video_id from c)
      and vp.source <> 'manual'
      and not exists (select 1 from want w where w.video_id = vp.video_id and w.person = vp.person)
    returning 1
  ),
  ins as (
    insert into video_people (video_id, person, source)
    select video_id, person, source from want
    on conflict (video_id, person) do update set source = excluded.source
      where video_people.source <> 'manual' and video_people.source <> excluded.source
    returning 1
  )
  select jsonb_build_object(
    'scanned', (select count(*) from c),
    'videos_changed', (select count(*) from upd),
    'tags_upserted', (select count(*) from ins),
    'tags_removed', (select count(*) from del)
  );
$$;

-- 함수는 수집기(service_role)만 부른다 (ADR-016).
revoke all on function public.refresh_channel_flags() from public, anon, authenticated;
revoke all on function public.video_classification(uuid[]) from public, anon, authenticated;
revoke all on function public.classify_videos(uuid[]) from public, anon, authenticated;
grant execute on function public.refresh_channel_flags() to service_role;
grant execute on function public.video_classification(uuid[]) to service_role;
grant execute on function public.classify_videos(uuid[]) to service_role;

-- ── 목록 조회용 인덱스 ──────────────────────────────────────
-- 확실/애매를 한 번에 날짜순으로 읽고(2단 정렬 폐지), 가로/세로 스트림을 따로 읽는다.
create index if not exists videos_visible_feed_idx
  on public.videos (published_at desc, id) where status in ('published', 'maybe');
create index if not exists videos_visible_orient_idx
  on public.videos (is_short, published_at desc, id) where status in ('published', 'maybe');
