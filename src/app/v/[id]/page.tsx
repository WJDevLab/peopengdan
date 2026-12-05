import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { JsonLd } from "@/components/JsonLd";
import { ShareButtons } from "@/components/ShareButtons";
import { ShortsRow, WideGrid } from "@/components/VideoGrid";
import { CATEGORIES, PEOPLE, SITE_NAME, SITE_URL } from "@/lib/constants";
import { personPath } from "@/lib/feed-url";
import { formatDuration, formatViews } from "@/lib/format";
import { channelUrl } from "@/lib/people";
import { fetchFeed, fetchVideoDetail } from "@/lib/queries";
import { getViewer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

// generateMetadata 와 본문이 같은 요청에서 한 번만 조회하도록.
const getVideo = cache(fetchVideoDetail);

const thumb = (id: string, size: "hqdefault" | "mqdefault" | "maxresdefault") =>
  `https://i.ytimg.com/vi/${id}/${size}.jpg`;

const personName = (slug: string) => PEOPLE.find((p) => p.slug === slug)?.name ?? slug;
const categoryLabel = (slug: string) => CATEGORIES.find((c) => c.slug === slug)?.label ?? slug;

/** 설명란 앞부분. 링크·해시태그만 늘어선 줄은 뺀다. */
function excerpt(description: string | null, max = 600): string {
  if (!description) return "";
  const lines = description
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(https?:\/\/\S+|(#\S+\s*)+)$/.test(l));
  const text = lines.join("\n");
  return text.length > max ? text.slice(0, max).trimEnd() + "…" : text;
}

function isoDuration(seconds: number | null): string | undefined {
  if (!seconds || seconds <= 0) return undefined;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `PT${h ? h + "H" : ""}${m ? m + "M" : ""}${s}S`;
}

const dateKo = (iso: string) =>
  new Date(iso).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Seoul" });

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  const video = await getVideo(id).catch(() => null);
  if (!video) return { title: "영상을 찾을 수 없습니다", robots: { index: false } };

  const people = video.people.map(personName).join(" · ");
  const summary = excerpt(video.description, 120).replace(/\s+/g, " ");
  const description = [video.channel?.title, people, dateKo(video.published_at), summary].filter(Boolean).join(" · ");
  const path = `/v/${video.youtube_video_id}`;

  return {
    title: video.title,
    description,
    alternates: { canonical: path },
    // 팬 클립(숏츠 재가공) 채널 영상은 열어볼 수는 있지만 검색에는 내보내지 않는다.
    ...(video.channel?.is_clip ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      type: "video.other",
      url: path,
      title: video.title,
      description,
      images: [{ url: thumb(video.youtube_video_id, "hqdefault"), width: 480, height: 360 }],
    },
    twitter: { card: "summary_large_image", title: video.title, description },
  };
}

export default async function VideoPage({ params }: { params: Params }) {
  const { id } = await params;
  const video = await getVideo(id);
  if (!video) notFound();

  const path = `/v/${video.youtube_video_id}`;
  const watchUrl = `https://www.youtube.com/watch?v=${video.youtube_video_id}`;
  const text = excerpt(video.description);
  const duration = formatDuration(video.duration_seconds);

  // 같은 인물(없으면 같은 채널)의 최근 영상. 같은 형식(가로/숏츠)으로 보여준다.
  const relatedFilters = video.people[0]
    ? { person: video.people[0], clips: false }
    : { channel: video.channel?.youtube_channel_id, clips: Boolean(video.channel?.is_clip) };
  const [relatedRaw, viewer] = await Promise.all([
    fetchFeed(relatedFilters, { stream: video.is_short ? "short" : "wide", limit: 13 }).catch(() => []),
    getViewer(),
  ]);
  const related = relatedRaw.filter((v) => v.id !== video.id).slice(0, video.is_short ? 12 : 8);

  return (
    <main className="page video-page">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "VideoObject",
          name: video.title,
          description: text || video.title,
          thumbnailUrl: [thumb(video.youtube_video_id, "hqdefault"), thumb(video.youtube_video_id, "mqdefault")],
          uploadDate: video.published_at,
          ...(isoDuration(video.duration_seconds) ? { duration: isoDuration(video.duration_seconds) } : {}),
          embedUrl: `https://www.youtube.com/embed/${video.youtube_video_id}`,
          url: SITE_URL + path,
          ...(video.view_count != null
            ? {
                interactionStatistic: {
                  "@type": "InteractionCounter",
                  interactionType: { "@type": "WatchAction" },
                  userInteractionCount: video.view_count,
                },
              }
            : {}),
          ...(video.channel
            ? { author: { "@type": "Organization", name: video.channel.title, url: channelUrl(video.channel.youtube_channel_id) } }
            : {}),
          isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
        }}
      />

      <div className="video-wrap">
        <div className={video.is_short ? "video-player video-player--short" : "video-player"}>
          {/* 재생은 YouTube 임베드 플레이어로만 (ADR-002). */}
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${video.youtube_video_id}?rel=0`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>

        <div className="video-info">
          <h1 className="video-title">{video.title}</h1>
          <p className="card-sub">
            {video.channel ? (
              <a href={channelUrl(video.channel.youtube_channel_id)} target="_blank" rel="noopener noreferrer">
                {video.channel.title}
              </a>
            ) : (
              "알 수 없는 채널"
            )}{" "}
            · {formatViews(video.view_count)} · <time dateTime={video.published_at}>{dateKo(video.published_at)}</time>
            {duration && <> · {duration}</>}
          </p>

          <div className="tags">
            {video.people.map((p) => (
              <Link key={p} className="tag tag--link" href={personPath(p)}>
                {personName(p)}
              </Link>
            ))}
            <span className="tag tag--cat">{categoryLabel(video.category)}</span>
            {video.is_short && <span className="tag">숏츠</span>}
          </div>

          <div className="modal-actions">
            <a className="link-out" href={watchUrl} target="_blank" rel="noopener noreferrer">
              유튜브에서 보기 ↗
            </a>
            <span className="modal-actions-right">
              <ShareButtons title={video.title} path={path} />
            </span>
          </div>

          {text && <p className="video-desc">{text}</p>}
        </div>
      </div>

      {related.length > 0 && (
        <section className="related">
          <h2 className="related-head">
            {video.people[0] ? (
              <>
                <Link href={personPath(video.people[0])}>{personName(video.people[0])}</Link>의 다른 영상
              </>
            ) : (
              "이 채널의 다른 영상"
            )}
          </h2>
          <div className="feed">
            {video.is_short ? (
              <ShortsRow videos={related} isAdmin={viewer.isAdmin} label="다른 숏츠" />
            ) : (
              <WideGrid videos={related} isAdmin={viewer.isAdmin} />
            )}
          </div>
        </section>
      )}
    </main>
  );
}
