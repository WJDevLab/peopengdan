/**
 * 채널 구독자 수·존재 여부 갱신. 수집기(scripts/collect.ts)와 scripts/channel-stats.ts 가 쓴다.
 *
 * 구독자 수는 팬 채널 판정에 쓰인다(DB 함수 refresh_channel_flags: 외부 채널 중 구독자 1만 명 미만).
 * YouTube에서 사라진 채널은 is_gone 으로 표시하고, 그 채널 영상은 classify_videos 가 hidden 으로 돌린다.
 * 이 파일은 값만 채운다. 판정 규칙은 DB 함수 한 곳에만 있다.
 */
import type { createAdminClient } from "./supabase/admin";
import type { YouTubeClient } from "./youtube";

type DB = ReturnType<typeof createAdminClient>;

/** 이보다 오래 확인 안 한 채널만 다시 본다. 2,600곳 기준 회차당 몇 유닛이면 된다. */
export const CHANNEL_STATS_STALE_DAYS = 7;
/** classify_videos 한 번에 넘기는 영상 수(RPC 문장 시간 제한 8초 안). */
const CLASSIFY_CHUNK = 500;
/** 동시에 보내는 행 갱신 요청 수. */
const UPDATE_CONCURRENCY = 10;

type ChannelRef = { id: string; youtube_channel_id: string; is_gone: boolean };

/**
 * 확인할 때가 된 채널의 구독자 수·존재 여부를 갱신한다.
 * @returns 확인한 채널 수와, 이번에 사라짐/되살아남이 바뀐 채널 id(그 채널 영상은 다시 분류해야 한다)
 */
export async function refreshChannelStats(
  db: DB,
  yt: YouTubeClient,
  opts: { staleDays?: number } = {},
): Promise<{ checked: number; goneChanged: string[] }> {
  const staleDays = opts.staleDays ?? CHANNEL_STATS_STALE_DAYS;
  const cutoff = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000).toISOString();

  // 갱신하면서 페이지를 넘기면 조건이 바뀌어 건너뛰는 행이 생기므로 대상부터 다 모은다.
  const targets: ChannelRef[] = [];
  for (let from = 0; ; ) {
    const { data, error } = await db
      .from("channels")
      .select("id, youtube_channel_id, is_gone")
      .or(`stats_checked_at.is.null,stats_checked_at.lt."${cutoff}"`)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error("채널 목록 조회 실패: " + error.message);
    if (!data?.length) break;
    targets.push(...(data as ChannelRef[]));
    from += data.length;
  }
  if (targets.length === 0) return { checked: 0, goneChanged: [] };

  const stats = await yt.listChannelStats(targets.map((c) => c.youtube_channel_id));
  const now = new Date().toISOString();
  const goneChanged: string[] = [];

  const updates = targets.map((c) => {
    const s = stats.get(c.youtube_channel_id);
    const isGone = !s;
    if (isGone !== c.is_gone) goneChanged.push(c.id);
    // 사라진 채널은 마지막으로 알던 이름·구독자 수를 그대로 둔다.
    const patch = s
      ? { title: s.title || undefined, subscriber_count: s.subscriberCount, is_gone: false, stats_checked_at: now }
      : { is_gone: true, stats_checked_at: now };
    return { id: c.id, patch };
  });

  for (let i = 0; i < updates.length; i += UPDATE_CONCURRENCY) {
    const results = await Promise.all(
      updates.slice(i, i + UPDATE_CONCURRENCY).map((u) => db.from("channels").update(u.patch).eq("id", u.id)),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error("채널 갱신 실패: " + failed.error.message);
  }

  return { checked: targets.length, goneChanged };
}

/** 주어진 채널들의 영상을 전부 다시 분류한다(사라진 채널 영상 숨김 등). 분류한 영상 수를 돌려준다. */
export async function classifyChannelVideos(db: DB, channelIds: string[]): Promise<number> {
  let total = 0;
  for (let i = 0; i < channelIds.length; i += 100) {
    const chunk = channelIds.slice(i, i + 100);
    const ids: string[] = [];
    for (let from = 0; ; ) {
      const { data, error } = await db
        .from("videos")
        .select("id")
        .in("channel_id", chunk)
        .order("id")
        .range(from, from + 999);
      if (error) throw new Error("영상 조회 실패: " + error.message);
      if (!data?.length) break;
      ids.push(...data.map((r) => r.id as string));
      from += data.length;
    }
    for (let j = 0; j < ids.length; j += CLASSIFY_CHUNK) {
      const { error } = await db.rpc("classify_videos", { p_ids: ids.slice(j, j + CLASSIFY_CHUNK) });
      if (error) throw new Error("분류 실패: " + error.message);
    }
    total += ids.length;
  }
  return total;
}
