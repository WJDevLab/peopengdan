-- 팬 채널 판정에 구독자 수 추가 (2026-12-09)
--
-- 지금까지 팬 클립 판정은 "외부 채널 + 수집 영상 80% 이상이 숏츠" 하나였다.
-- 그래서 팬이 가로 영상(공연 직캠·녹화·브이로그)을 올리는 작은 채널은 걸러지지 않았다.
-- 수집기가 YouTube API로 채널 구독자 수를 받아 두고(일주일에 한 번 갱신), 판정에 쓴다.
--
-- 바뀌는 것
--   1) channels 에 subscriber_count(구독자 수, 비공개면 null), stats_checked_at, is_gone 추가.
--   2) is_clip(팬 채널) = clip_override 가 없으면, 외부 채널 중
--        · 구독자 1만 명 미만, 또는
--        · 수집 영상 80% 이상이 숏츠(기존 기준), 또는
--        · 유튜브에서 삭제·정지된 채널
--   3) 삭제·정지된 채널(is_gone)의 영상은 재생이 안 되므로 노출 상태를 hidden 으로.
--      (manual_override 행은 그대로)
--
-- 구독자 수가 아직 없는(null) 채널은 기존 기준으로만 판정한다. 그래서 이 파일만 먼저
-- 적용해도 화면은 바뀌지 않고, 구독자 수를 채운 뒤(npm run channel-stats)부터 반영된다.
-- 함수는 create or replace 라서 기존 실행 권한(service_role 만)이 그대로 유지된다.

alter table public.channels
  add column if not exists subscriber_count bigint,
  add column if not exists stats_checked_at timestamptz,
  add column if not exists is_gone boolean not null default false;

comment on column public.channels.subscriber_count is
  'YouTube 구독자 수. 비공개거나 아직 확인 전이면 null. 수집기가 일주일마다 갱신한다.';
comment on column public.channels.stats_checked_at is
  '구독자 수·존재 여부를 마지막으로 확인한 시각.';
comment on column public.channels.is_gone is
  'YouTube 에서 채널이 삭제·정지돼 조회되지 않음. 이 채널 영상은 hidden 으로 분류한다.';
comment on column public.channels.is_clip is
  '팬 채널(구독자 1만 미만 외부 채널·숏츠 재가공 채널·삭제된 채널). refresh_channel_flags()가 채운다. 목록에서 토글로 숨긴다.';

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
        c.trust_tier = 'external' and (
          c.is_gone
          or coalesce(c.subscriber_count < 10000, false)
          or (coalesce(s.n, 0) > 0 and s.s >= 0.8 * s.n)
        )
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
-- 20261205000000_classification_v2.sql 과 같고, 삭제·정지된 채널 영상을 hidden 으로 하는 줄만 더했다.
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
      c.trust_tier, c.owner_person, c.boilerplate_people, c.is_gone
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
    select vt.id, vt.manual_override, vt.cur_status, vt.trust_tier, vt.t, vt.d, vt.is_gone,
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
      when s.is_gone then 'hidden'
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
