import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { resolveSort, type PersonSlug } from "@/lib/constants";
import type { CollectionRunRow, VideoCard } from "@/types/db";

/** 최근 수집 회차 기록. 어드민 전용(`/admin/collections`). RLS가 실제 접근을 막는다. */
export async function fetchCollectionRuns(limit = 30): Promise<CollectionRunRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("collection_runs")
    .select("id, started_at, finished_at, quota_used, videos_seen, videos_new, status, error_message")
    .order("started_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("수집 기록 조회 실패: " + error.message);
  return (data ?? []) as CollectionRunRow[];
}

export type VideoFilters = {
  person?: string;
  category?: string;
  /** 출처 채널 (youtube_channel_id). 내용 분류와 별개 축이다. */
  channel?: string;
  /** 형식. wide = 가로, vertical = 세로(숏츠). */
  orientation?: string;
  sort?: string;
  q?: string;
  /** 팬 클립(숏츠 재가공) 채널 포함 여부. 기본은 숨김(false). ?clips= 또는 쿠키로 정한다. */
  clips?: boolean;
};

/** 화면에 내보내는 두 단계. 2단 정렬은 없앴고 한 목록에서 같은 기준으로 정렬한다. */
const SHOWN = ["published", "maybe"] as const;

/** 쿠키 없이 공개 데이터만 읽는 클라이언트. 캐시·사이트맵처럼 사용자와 무관한 곳에 쓴다. */
export function createPublicClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** 필터 칩에 띄울 신뢰 채널 목록. 검색으로 걸린 잡다한 채널은 빼고 보여준다. */
export async function fetchFilterChannels() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("channels")
    .select("youtube_channel_id, title, trust_tier")
    .eq("is_active", true)
    .order("trust_tier")
    .order("title");
  return data ?? [];
}

const PAGE_SIZE = 48;
const searchTerm = (value: string) => value.trim().slice(0, 120).replace(/[%,()."\\]/g, "");

const SELECT_BASE =
  "id, youtube_video_id, title, published_at, duration_seconds, is_short, thumbnail_url," +
  " view_count, category, relevance_score, status, is_pinned," +
  " channel:channels ( title, youtube_channel_id, trust_tier, is_clip )";

type DB = Awaited<ReturnType<typeof createClient>>;
// 필터를 여러 쿼리에 똑같이 걸기 위한 느슨한 타입. 결과 행은 어차피 VideoCard로 캐스팅한다.
type VideoQuery = ReturnType<ReturnType<DB["from"]>["select"]>;

const byPerson = (f: VideoFilters) => Boolean(f.person && f.person !== "all");
const byChannel = (f: VideoFilters) => Boolean(f.channel && f.channel !== "all");
/** 채널 쪽으로 거르는 조건이 있으면 조인을 inner 로 바꿔야 부모 행까지 걸러진다. */
const needsChannelJoin = (f: VideoFilters) => byChannel(f) || !f.clips;

function selectFor(filters: VideoFilters): string {
  let select = needsChannelJoin(filters)
    ? SELECT_BASE.replace("channel:channels (", "channel:channels!inner (")
    : SELECT_BASE;
  if (byPerson(filters)) select += ", video_people!inner ( person )";
  return select;
}

function countSelectFor(filters: VideoFilters): string {
  let select = needsChannelJoin(filters) ? "id, channel:channels!inner ( id )" : "id";
  if (byPerson(filters)) select += ", video_people!inner ( person )";
  return select;
}

/** 인물·채널·팬 클립·분류·검색 조건. 형식(가로/세로)은 호출하는 쪽이 스트림으로 정한다. */
function applyFilters(query: VideoQuery, filters: VideoFilters): VideoQuery {
  let q = query;
  if (byPerson(filters)) q = q.eq("video_people.person", filters.person!);
  if (byChannel(filters)) q = q.eq("channels.youtube_channel_id", filters.channel!);
  if (!filters.clips) q = q.eq("channels.is_clip", false);
  if (filters.category && filters.category !== "all") q = q.eq("category", filters.category);
  if (filters.q?.trim()) {
    const term = searchTerm(filters.q);
    if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
  }
  return q;
}

/** wide = 가로 영상만, short = 숏츠만, all = 둘 다. */
export type FeedStream = "wide" | "short" | "all";

function applyStream(query: VideoQuery, stream: FeedStream): VideoQuery {
  if (stream === "wide") return query.eq("is_short", false);
  if (stream === "short") return query.eq("is_short", true);
  return query;
}

/** 인물 태그는 두 번째 쿼리로 따로 붙인다. 인물로 inner join 하면 필터한 인물만 남기 때문이다. */
async function attachPeople(supabase: DB, rows: VideoCard[]): Promise<VideoCard[]> {
  if (rows.length === 0) return [];
  const { data: tags } = await supabase
    .from("video_people")
    .select("video_id, person")
    .in(
      "video_id",
      rows.map((r) => r.id),
    );

  const byVideo = new Map<string, PersonSlug[]>();
  for (const t of tags ?? []) {
    const list = byVideo.get(t.video_id) ?? [];
    list.push(t.person as PersonSlug);
    byVideo.set(t.video_id, list);
  }
  return rows.map((r) => ({ ...r, people: byVideo.get(r.id) ?? [] }));
}

/**
 * 공개 영상 목록. 확실(published)·애매(maybe)를 한 번에 같은 정렬로 읽는다.
 * 예전에는 둘을 따로 읽어 이어 붙이느라 애매한 영상이 확실한 목록 한가운데 끼었다.
 */
export async function fetchFeed(
  filters: VideoFilters,
  opts: { stream: FeedStream; pinned?: boolean; offset?: number; limit?: number },
): Promise<VideoCard[]> {
  const supabase = await createClient();
  const sort = resolveSort(filters.sort);
  const offset = opts.offset ?? 0;
  const limit = Math.min(opts.limit ?? PAGE_SIZE, PAGE_SIZE);
  if (limit <= 0) return [];

  let query = supabase.from("videos").select(selectFor(filters)).in("status", [...SHOWN]) as VideoQuery;
  query = applyStream(applyFilters(query, filters), opts.stream);
  query = query.eq("is_pinned", opts.pinned ?? false);

  const { data, error } = await query
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) throw new Error("영상 조회 실패: " + error.message);
  return attachPeople(supabase, (data ?? []) as unknown as VideoCard[]);
}

/** 필터에 맞는 진짜 총 개수. 고정 영상은 빼고 센다. */
export async function countFeed(filters: VideoFilters, stream: FeedStream): Promise<number> {
  const supabase = await createClient();
  let query = supabase
    .from("videos")
    .select(countSelectFor(filters), { count: "exact", head: true })
    .in("status", [...SHOWN]) as VideoQuery;
  query = applyStream(applyFilters(query, filters), stream).eq("is_pinned", false);

  const { count, error } = await query;
  if (error) throw new Error("영상 집계 실패: " + error.message);
  return count ?? 0;
}

/** 영상 한 편. /v/[id] 화면용. 숨김 영상은 RLS가 막으므로 공개 영상만 나온다. */
export async function fetchVideoDetail(youtubeVideoId: string) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(youtubeVideoId)) return null;
  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("videos")
    .select(SELECT_BASE + ", description, like_count")
    .eq("youtube_video_id", youtubeVideoId)
    .in("status", [...SHOWN])
    .maybeSingle();
  if (error) throw new Error("영상 조회 실패: " + error.message);
  if (!data) return null;
  const [video] = await attachPeople(supabase as unknown as DB, [data as unknown as VideoCard]);
  const extra = data as unknown as { description: string | null; like_count: number | null };
  return { ...video, description: extra.description, like_count: extra.like_count };
}

/** 사이트맵용. 팬 클립을 뺀 공개 영상 전부(페이지로 나눠 읽는다). */
export async function fetchSitemapVideos(): Promise<{ youtube_video_id: string; published_at: string }[]> {
  const supabase = createPublicClient();
  const out: { youtube_video_id: string; published_at: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("videos")
      .select("youtube_video_id, published_at, channel:channels!inner ( id )")
      .in("status", [...SHOWN])
      .eq("channels.is_clip", false)
      .order("published_at", { ascending: false })
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error("사이트맵 영상 조회 실패: " + error.message);
    if (!data?.length) break;
    for (const r of data) out.push({ youtube_video_id: r.youtube_video_id, published_at: r.published_at });
    if (data.length < 1000) break;
  }
  return out;
}

/**
 * 숨김 영상 목록. 어드민 전용 관리 화면(`/admin/hidden`)에서만 쓴다.
 * `fetchVideos`는 타입으로 hidden 조회를 막아뒀으므로(VideoStatusFilter) 일부러
 * 별도 함수로 뒀다 — 실수로 공개 화면 경로에 숨김 영상이 새어나가지 않게 한다.
 */
export async function fetchHiddenVideos(filters: VideoFilters, offset = 0): Promise<VideoCard[]> {
  const supabase = await createClient();
  const sort = resolveSort(filters.sort);

  const byPerson = filters.person && filters.person !== "all";
  const byChannel = filters.channel && filters.channel !== "all";

  let select = byChannel
    ? SELECT_BASE.replace("channel:channels (", "channel:channels!inner (")
    : SELECT_BASE;
  if (byPerson) select += ", video_people!inner ( person )";

  let query = supabase.from("videos").select(select).eq("status", "hidden");

  if (byPerson) query = query.eq("video_people.person", filters.person!);
  if (byChannel) query = query.eq("channels.youtube_channel_id", filters.channel!);
  if (filters.category && filters.category !== "all") query = query.eq("category", filters.category);
  if (filters.orientation === "vertical") query = query.eq("is_short", true);
  else if (filters.orientation === "wide") query = query.eq("is_short", false);
  if (filters.q?.trim()) {
    const term = searchTerm(filters.q);
    if (term) query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
  }

  const { data, error } = await query
    .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
    .order("id", { ascending: true })
    .range(offset, offset + PAGE_SIZE - 1);
  if (error) throw new Error("숨김 영상 조회 실패: " + error.message);

  const rows = (data ?? []) as unknown as VideoCard[];
  if (rows.length === 0) return [];

  const { data: tags } = await supabase
    .from("video_people")
    .select("video_id, person")
    .in(
      "video_id",
      rows.map((r) => r.id),
    );

  const byVideo = new Map<string, PersonSlug[]>();
  for (const t of tags ?? []) {
    const list = byVideo.get(t.video_id) ?? [];
    list.push(t.person as PersonSlug);
    byVideo.set(t.video_id, list);
  }
  return rows.map((r) => ({ ...r, people: byVideo.get(r.id) ?? [] }));
}

export async function countHiddenVideos(filters: VideoFilters): Promise<number> {
  const supabase = await createClient();

  const byPerson = filters.person && filters.person !== "all";
  const byChannel = filters.channel && filters.channel !== "all";

  let select = byChannel ? "id, channel:channels!inner ( id )" : "id";
  if (byPerson) select += ", video_people!inner ( person )";

  let query = supabase
    .from("videos")
    .select(select, { count: "exact", head: true })
    .eq("status", "hidden");

  if (byPerson) query = query.eq("video_people.person", filters.person!);
  if (byChannel) query = query.eq("channels.youtube_channel_id", filters.channel!);
  if (filters.category && filters.category !== "all") query = query.eq("category", filters.category);
  if (filters.orientation === "vertical") query = query.eq("is_short", true);
  else if (filters.orientation === "wide") query = query.eq("is_short", false);
  if (filters.q?.trim()) {
    const term = searchTerm(filters.q);
    if (term) query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
  }

  const { count, error } = await query;
  if (error) throw new Error("숨김 영상 집계 실패: " + error.message);
  return count ?? 0;
}

/**
 * 현황판·사이드바 숫자. 기본 화면(팬 클립 숨김)과 같은 기준으로 센다.
 *
 * 인물별 집계는 반드시 노출 상태로 한정한다. video_people 만 세면
 * 화면에 안 보이는 hidden 영상까지 들어가서 앞뒤 안 맞는 숫자가 나온다.
 */
export const fetchVideoStats = unstable_cache(async function fetchVideoStats() {
  // 공개 집계만 공유한다. 쿠키가 붙은 클라이언트나 로그인 정보는 절대 캐시하지 않는다.
  const supabase = createPublicClient();

  const visible = () =>
    supabase
      .from("videos")
      .select("id, channel:channels!inner ( id )", { count: "exact", head: true })
      .in("status", [...SHOWN])
      .eq("channels.is_clip", false);

  const byPersonCount = (person: string) =>
    supabase
      .from("video_people")
      .select("video_id, videos!inner ( status, channels!inner ( id ) )", { count: "exact", head: true })
      .eq("person", person)
      .in("videos.status", [...SHOWN])
      .eq("videos.channels.is_clip", false);

  const [total, yongju, seonmin, yeongwoo, wide, vertical] = await Promise.all([
    visible(),
    byPersonCount("yongju"),
    byPersonCount("seonmin"),
    byPersonCount("yeongwoo"),
    visible().eq("is_short", false),
    visible().eq("is_short", true),
  ]);

  return {
    total: total.count ?? 0,
    yongju: yongju.count ?? 0,
    seonmin: seonmin.count ?? 0,
    yeongwoo: yeongwoo.count ?? 0,
    wide: wide.count ?? 0,
    vertical: vertical.count ?? 0,
  };
}, ["public-video-stats-v2"], { revalidate: 300 });

/** DB가 아직 비어 있는지. 첫 실행 안내 화면을 띄울지 판단하는 데 쓴다. */
export async function isDatabaseEmpty(): Promise<boolean> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("videos")
    .select("id", { count: "exact", head: true });
  if (error) return false;
  return (count ?? 0) === 0;
}
