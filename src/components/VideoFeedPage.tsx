import Link from "next/link";
import { cookies } from "next/headers";
import { FilterPanel } from "@/components/FilterPanel";
import { InfiniteFeed, type FeedMode } from "@/components/InfiniteVideoList";
import { ShortsRow, WideGrid } from "@/components/VideoGrid";
import { Icon } from "@/components/Icon";
import { FEED, PEOPLE, shortsRowLength } from "@/lib/constants";
import { feedHref, personPath } from "@/lib/feed-url";
import {
  countFeed,
  fetchFeed,
  fetchFilterChannels,
  fetchVideoStats,
  type VideoFilters,
} from "@/lib/queries";
import { getViewer } from "@/lib/supabase/server";
import type { VideoCard } from "@/types/db";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const num = (n: number) => n.toLocaleString("ko-KR");

/** 팬 클립 쿠키 이름. proxy.ts 가 ?clips= 를 보고 기록한다. */
export const CLIPS_COOKIE = "ppd_clips";

/** URL 쿼리 + 쿠키로 필터를 정한다. ?clips= 가 쿠키보다 우선이고, 둘 다 없으면 팬 클립은 숨긴다. */
export async function readFilters(sp: Awaited<SearchParams>, person?: string): Promise<VideoFilters> {
  const clipsParam = one(sp.clips);
  const jar = await cookies();
  const clips = clipsParam === "1" || clipsParam === "0" ? clipsParam === "1" : jar.get(CLIPS_COOKIE)?.value === "1";
  return {
    person: person ?? one(sp.person),
    category: one(sp.category),
    channel: one(sp.channel),
    orientation: one(sp.orientation),
    sort: one(sp.sort),
    q: one(sp.q),
    clips,
  };
}

/**
 * 영상 목록 화면. 홈(/)과 인물 페이지(/people/[slug])가 같이 쓴다.
 * 인물 페이지에서는 filters.person 이 고정되고 basePath 가 /people/[slug] 가 된다.
 */
export async function VideoFeedPage({
  filters,
  basePath,
  activePerson,
  head,
}: {
  filters: VideoFilters;
  basePath: string;
  /** 인물 탭에서 켜져 있는 인물. 홈이면 undefined. */
  activePerson?: string;
  head: React.ReactNode;
}) {
  const mode: FeedMode =
    filters.orientation === "wide" ? "wide" : filters.orientation === "vertical" ? "vertical" : "mixed";

  let data: Awaited<ReturnType<typeof load>>;
  try {
    data = await load(filters, mode);
  } catch (err) {
    console.error("Video page load failed", err instanceof Error ? err.message : "UnknownError");
    return <SetupNotice message="영상을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." />;
  }

  const { pinned, wide, shorts, wideTotal, shortsTotal, rowLength, stats, channels, isAdmin } = data;
  const resultCount = wideTotal + shortsTotal + pinned.length;
  const searching = Object.entries(filters).some(([k, v]) => v && v !== "all" && k !== "sort" && k !== "clips");
  // 링크에는 인물을 싣지 않는다. 인물은 경로(/people/slug)가 정한다.
  const linkFilters: VideoFilters = { ...filters, person: undefined };
  const pinnedWide = pinned.filter((v) => !v.is_short);
  const pinnedShorts = pinned.filter((v) => v.is_short);

  return (
    <main className="page">
      <div className="page-head">
        {head}
        {stats && (
          <details className="stats-pop">
            <summary>
              <Icon name="video" size={14} />
              현황
              <span className="caret" aria-hidden="true">
                ▾
              </span>
            </summary>
            <dl className="stats">
              <Stat label="모아둔 영상" value={num(stats.total)} />
              <Stat label="이용주" value={num(stats.yongju)} />
              <Stat label="이선민" value={num(stats.seonmin)} />
              <Stat label="유영우" value={num(stats.yeongwoo)} />
              <Stat label="가로 영상" value={num(stats.wide)} />
              <Stat label="세로 영상" value={num(stats.vertical)} />
            </dl>
          </details>
        )}
      </div>

      <PersonTabs filters={linkFilters} active={activePerson} />

      <FilterPanel
        filters={linkFilters}
        channels={channels}
        resultCount={resultCount}
        basePath={basePath}
        showPerson={false}
        showClips
      />

      {resultCount === 0 ? (
        <EmptyState searching={searching} />
      ) : (
        <>
          {pinned.length > 0 && (
            <section className="pinned-zone">
              <div className="pinned-zone-head">
                <Icon name="pin" size={16} />
                <h2>고정된 영상</h2>
                <span className="pinned-zone-count">{pinned.length}편</span>
              </div>
              <div className="feed">
                {pinnedWide.length > 0 && <WideGrid videos={pinnedWide} isAdmin={isAdmin} variant="pinned" />}
                {pinnedShorts.length > 0 && (
                  <ShortsRow videos={pinnedShorts} isAdmin={isAdmin} variant="pinned" label="고정된 숏츠" />
                )}
              </div>
            </section>
          )}
          {wideTotal + shortsTotal > 0 && (
            <InfiniteFeed
              key={JSON.stringify(filters)}
              mode={mode}
              filters={filters}
              isAdmin={isAdmin}
              initialWide={wide}
              initialShorts={shorts}
              wideTotal={wideTotal}
              shortsTotal={shortsTotal}
              rowLength={rowLength}
            />
          )}
        </>
      )}
    </main>
  );
}

async function load(filters: VideoFilters, mode: FeedMode) {
  const pinnedStream = mode === "wide" ? "wide" : mode === "vertical" ? "short" : "all";
  // 숏츠 줄 길이는 총량 비율로 정해지지만, 왕복을 한 번 줄이려고 최대치(48)를 같이 받아 둔 뒤 자른다.
  const [pinned, wideTotal, shortsTotal, wide, shortsRaw, stats, channels, viewer] = await Promise.all([
    fetchFeed(filters, { stream: pinnedStream, pinned: true }),
    mode === "vertical" ? Promise.resolve(0) : countFeed(filters, "wide"),
    mode === "wide" ? Promise.resolve(0) : countFeed(filters, "short"),
    mode === "vertical" ? Promise.resolve([] as VideoCard[]) : fetchFeed(filters, { stream: "wide", limit: FEED.wideBlock * 2 }),
    mode === "wide" ? Promise.resolve([] as VideoCard[]) : fetchFeed(filters, { stream: "short", limit: 48 }),
    fetchVideoStats().catch(() => null),
    fetchFilterChannels(),
    getViewer(),
  ]);

  const rowLength = shortsRowLength(wideTotal, shortsTotal);
  const shortsFirst =
    mode === "vertical" || wideTotal === 0
      ? FEED.verticalPage
      : Math.ceil(wide.length / FEED.wideBlock) * rowLength;
  const shorts = shortsRaw.slice(0, shortsFirst);

  return { pinned, wide, shorts, wideTotal, shortsTotal, rowLength, stats, channels, isAdmin: viewer.isAdmin };
}

/** 인물 탭. 펼쳐야 보이는 필터 패널 밖, 맨 위에 둔다. 각 인물은 자기 페이지로 간다. */
function PersonTabs({ filters, active }: { filters: VideoFilters; active?: string }) {
  return (
    <nav className="person-tabs" aria-label="인물">
      <Link className="person-tab" data-active={!active} href={feedHref("/", filters)}>
        전체
      </Link>
      {PEOPLE.map((p) => (
        <Link key={p.slug} className="person-tab" data-active={active === p.slug} href={feedHref(personPath(p.slug), filters)}>
          {p.name}
        </Link>
      ))}
    </nav>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>
        {value}
        <small>편</small>
      </dd>
    </div>
  );
}

function EmptyState({ searching }: { searching: boolean }) {
  return (
    <div className="empty">
      <span className="glyph" aria-hidden="true">
        🐧
      </span>
      <h2>{searching ? "물속에 아무것도 없네요" : "아직 수집된 영상이 없습니다"}</h2>
      <p>
        {searching ? (
          "조건을 바꿔서 다시 찾아보세요. '필터 초기화'를 누르면 전부 다시 보입니다."
        ) : (
          <>
            <code>npm run resolve:channels</code> 로 채널을 등록한 뒤{" "}
            <code>npm run collect</code> 를 실행하면 여기가 채워집니다.
          </>
        )}
      </p>
    </div>
  );
}

function SetupNotice({ message }: { message: string }) {
  return (
    <main className="page">
      <div className="empty">
        <span className="glyph" aria-hidden="true">
          🧊
        </span>
        <h2>잠시 쉬어 가고 있어요</h2>
        <p>{message}</p>
        <a className="btn" href="/">
          다시 불러오기
        </a>
      </div>
    </main>
  );
}
