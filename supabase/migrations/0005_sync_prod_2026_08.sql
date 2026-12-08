-- 운영 DB에는 적용돼 있는데 저장소에 빠져 있던 변경을 모은 파일 (2026-12-08 동기화).
-- 운영 DB의 supabase_migrations.schema_migrations 에서 그대로 옮겼고, 몇 번 실행해도 결과가 같게 고쳤다.
-- 운영 DB에는 이미 들어가 있으니 다시 돌릴 필요 없다. 새로 세팅할 때만 0004 다음에 실행한다.
--
-- 운영 버전                       이름
--   20260828191617  peopengdan_sync_bootstrap_admins
--   20260828192627  peopengdan_penguin_nicknames
--   20260829065047  peopengdan_channel_owner_person
--   20260829172109  add_manual_override_to_videos
--   20260829193626  collection_runs_admin_select
--
-- 일부러 뺀 것
--   20260828184848  drop_bump_post_view      — 저장소의 0004는 애초에 bump_post_view 를 만들지 않는다.
--   20260918165732  multi_person_video_filter — multi_person_video_count/ids. 배포 코드가 쓰지 않는다.
-- 나머지(고정 영상·프로필 이메일 잠금·숨김 영상 읽기 분리)는 0004 와 20260912* 파일에 이미 있다.

-- ── 기존 가입자도 bootstrap_admins 에 있으면 어드민으로 맞춘다 ─────────────────
-- handle_new_user 트리거는 신규 가입 때만 돈다. 이메일을 등록하기 전에 가입한 사람을 위해.
update profiles p
set role = 'admin'
from bootstrap_admins b
where lower(p.email) = lower(b.email)
  and p.role is distinct from 'admin';

-- ── 펭귄 닉네임 ───────────────────────────────────────────────────────────────
-- 구글 이름·사진을 그대로 쓰면 본명과 얼굴이 게시판에 노출된다. 가입 때부터 가져오지 않는다.
-- 20260912143509_launch_access_controls 의 handle_new_user 가 이 함수를 쓴다.
create or replace function generate_penguin_nickname()
returns text
language sql
volatile
set search_path = public
as $fn$
  select (array[
    '용감한','씩씩한','튼튼한','재빠른','귀여운','든든한','다정한','신난',
    '부지런한','엉뚱한','늠름한','포근한','새침한','우직한','발랄한','느긋한',
    '뚱한','수줍은','호기심많은','배고픈'
  ])[floor(random() * 20) + 1]
  || '펭귄'
  || lpad(floor(random() * 10000)::text, 4, '0');
$fn$;

revoke all on function public.generate_penguin_nickname() from public;
revoke all on function public.generate_penguin_nickname() from anon;
revoke all on function public.generate_penguin_nickname() from authenticated;

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  assigned_role text := 'member';
begin
  if exists (
    select 1 from bootstrap_admins where lower(email) = lower(new.email)
  ) then
    assigned_role := 'admin';
  end if;

  -- display_name 은 구글 이름이 아니라 생성한 펭귄 닉네임이다.
  -- avatar_url 은 아예 채우지 않는다 (구글 프로필 사진 노출 방지).
  insert into profiles (id, email, display_name, avatar_url, role)
  values (new.id, new.email, generate_penguin_nickname(), null, assigned_role)
  on conflict (id) do nothing;
  return new;
end;
$fn$;

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon;
revoke all on function public.handle_new_user() from authenticated;

-- 이미 가입한 사람의 구글 프로필 사진은 지운다. 닉네임은 본인이 바꿀 수 있게 남겨둔다.
update profiles set avatar_url = null where avatar_url is not null;

-- 닉네임 규칙: 2~16자, 공백만으로 된 값 금지
alter table profiles drop constraint if exists profiles_display_name_len;
alter table profiles add constraint profiles_display_name_len
  check (display_name is null or length(btrim(display_name)) between 2 and 16);

-- ── 채널 주인 (ADR-026) ──────────────────────────────────────────────────────
-- 본인 채널 영상은 제목에 이름이 없어도 전부 그 사람 콘텐츠다.
alter table channels add column if not exists owner_person text
  check (owner_person is null or owner_person in ('yongju', 'seonmin', 'yeongwoo'));

update channels set owner_person = 'yongju',   trust_tier = 'primary', is_active = true
  where youtube_channel_id = 'UCEdixbN7er9w3--3v3ResOQ';  -- 용쥬르이용주
update channels set owner_person = 'yeongwoo', trust_tier = 'primary', is_active = true
  where youtube_channel_id = 'UCQmGQPqJyCE722ML7GoOL8Q';  -- 유스데스크 YOO'S DESK.
update channels set owner_person = 'seonmin',  trust_tier = 'primary', is_active = true
  where youtube_channel_id = 'UCDItsw2i7cSkRkU59afcLuA';  -- 퍼스트펭귄 이선민

-- ── 어드민 수동 공개 ─────────────────────────────────────────────────────────
alter table videos add column if not exists manual_override boolean not null default false;
comment on column videos.manual_override is
  '어드민이 숨김 영상을 수동으로 공개 전환했으면 true. 재채점(classify_videos)이 이 행의 status를 바꾸지 않는다.';

-- ── 수집 기록은 어드민만 조회 (/admin/collections) ───────────────────────────
drop policy if exists "어드민만 수집 기록 조회" on collection_runs;
create policy "어드민만 수집 기록 조회" on collection_runs for select using (is_admin());
