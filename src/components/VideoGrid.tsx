"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CATEGORIES, PEOPLE } from "@/lib/constants";
import { formatDuration, formatRelative, formatViews, isNewSince } from "@/lib/format";
import { deleteVideo, publishHiddenVideo, toggleVideoPin } from "@/lib/actions";
import { Icon } from "./Icon";
import { usePlayer, videoPath } from "./Player";
import type { VideoCard } from "@/types/db";

const personName = (slug: string) => PEOPLE.find((p) => p.slug === slug)?.name ?? slug;
const categoryLabel = (slug: string) => CATEGORIES.find((c) => c.slug === slug)?.label ?? slug;

type Variant = "main" | "pinned" | "hidden";
/** wide = 16:9 카드, tall = 9:16 숏츠 카드. */
type Shape = "wide" | "tall";

/**
 * 썸네일은 YouTube CDN을 그대로 참조한다(ADR-002).
 * 카드 크기에 맞춰 320·480px 짜리를 고르게 한다 — 예전에는 1280px(maxres)를 받아
 * 첫 화면 이미지만 수 MB였다. 숏츠는 480px(hqdefault)의 가운데를 세로로 잘라 쓴다.
 * 세로 전용 썸네일(oar2.jpg)은 장당 190KB 안팎이라 줄 하나에 수 MB가 돼서 쓰지 않는다.
 */
function thumbAttrs(video: VideoCard, shape: Shape) {
  const base = `https://i.ytimg.com/vi/${video.youtube_video_id}/`;
  if (shape === "tall") return { src: base + "hqdefault.jpg" };
  return {
    src: base + "mqdefault.jpg",
    srcSet: `${base}mqdefault.jpg 320w, ${base}hqdefault.jpg 480w`,
    sizes: "(max-width: 700px) 100vw, (max-width: 1400px) 34vw, 24vw",
  };
}

/** 가로 영상 그리드. 열 수를 1·2·3·4·6으로 고정해 12편이 항상 줄을 꽉 채운다. */
export function WideGrid({
  videos,
  isAdmin,
  variant = "main",
  eagerCount = 0,
}: {
  videos: VideoCard[];
  isAdmin: boolean;
  variant?: Variant;
  eagerCount?: number;
}) {
  return (
    <div className="grid grid--wide">
      {videos.map((video, i) => (
        <Card key={video.id} video={video} isAdmin={isAdmin} variant={variant} shape="wide" eager={i < eagerCount} />
      ))}
    </div>
  );
}

/** 숏츠를 유튜브처럼 옆으로 밀어 보는 한 줄. */
export function ShortsRow({
  videos,
  isAdmin,
  variant = "main",
  label = "숏츠",
}: {
  videos: VideoCard[];
  isAdmin: boolean;
  variant?: Variant;
  label?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const scroll = (dir: 1 | -1) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <section className="shorts-row" aria-label={label}>
      <div className="shorts-row-head">
        <span className="shorts-row-mark" aria-hidden="true" />
        <h2>{label}</h2>
        <span className="shorts-row-nav">
          <button type="button" className="shorts-row-btn" onClick={() => scroll(-1)} aria-label="숏츠 이전">
            ‹
          </button>
          <button type="button" className="shorts-row-btn" onClick={() => scroll(1)} aria-label="숏츠 다음">
            ›
          </button>
        </span>
      </div>
      <div className="shorts-track" ref={track}>
        {videos.map((video) => (
          <Card key={video.id} video={video} isAdmin={isAdmin} variant={variant} shape="tall" />
        ))}
      </div>
    </section>
  );
}

/** 숏츠만 볼 때, 또는 가로 영상을 다 본 뒤 남은 숏츠를 까는 균일한 세로 그리드. */
export function VerticalGrid({ videos, isAdmin }: { videos: VideoCard[]; isAdmin: boolean }) {
  return (
    <div className="grid grid--vertical">
      {videos.map((video, i) => (
        <Card key={video.id} video={video} isAdmin={isAdmin} variant="main" shape="tall" eager={i < 6} />
      ))}
    </div>
  );
}

/**
 * 가로·세로가 섞인 목록(어드민 숨김 영상 등). 숏츠도 16:9 칸에 넣어 줄 높이를 맞춘다.
 */
export function VideoGrid({ videos, isAdmin, variant = "main" }: { videos: VideoCard[]; isAdmin: boolean; variant?: Variant }) {
  return (
    <div className="grid grid--wide">
      {videos.map((video) => (
        <Card key={video.id} video={video} isAdmin={isAdmin} variant={variant} shape="wide" />
      ))}
    </div>
  );
}

function Card({
  video,
  isAdmin,
  variant,
  shape,
  eager = false,
}: {
  video: VideoCard;
  isAdmin: boolean;
  variant: Variant;
  shape: Shape;
  eager?: boolean;
}) {
  const { open, watched: watchedSet, lastVisit } = usePlayer();
  const [pending, startTransition] = useTransition();
  const [published, setPublished] = useState(false);
  const router = useRouter();
  const duration = formatDuration(video.duration_seconds);
  const watched = watchedSet.has(video.id);
  const isNew = variant === "main" && isNewSince(video.published_at, lastVisit);

  function remove() {
    const ok = window.confirm(
      `"${video.title}"\n\n이 영상을 삭제합니다. 차단 목록에 등록되어 다음 수집 때 다시 올라오지 않습니다. 되돌릴 수 없습니다.`,
    );
    if (!ok) return;

    startTransition(async () => {
      const res = await deleteVideo(video.id);
      if (!res.ok) alert("삭제하지 못했습니다: " + res.error);
      else router.refresh();
    });
  }

  function togglePin() {
    startTransition(async () => {
      const res = await toggleVideoPin(video.id, !video.is_pinned);
      if (!res.ok) alert("고정을 바꾸지 못했습니다: " + res.error);
      else router.refresh();
    });
  }

  function publish() {
    startTransition(async () => {
      const res = await publishHiddenVideo(video.id);
      if (!res.ok) alert("공개 전환하지 못했습니다: " + res.error);
      else setPublished(true);
    });
  }

  // 새 탭 열기(⌘/Ctrl·가운데 클릭)는 그대로 /v/영상ID 페이지로 보낸다.
  function onClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    open(video);
  }

  const thumb = thumbAttrs(video, shape);

  return (
    <article className={shape === "tall" ? "card card--short" : "card"}>
      {isAdmin && (
        <div className="card-admin">
          {variant === "hidden" ? (
            <button
              className="btn-icon"
              data-on={published}
              onClick={publish}
              disabled={pending || published}
              aria-label="공개로 전환"
              title={published ? "공개됨" : "공개로 전환"}
            >
              <Icon name={published ? "video" : "eye-off"} size={15} />
            </button>
          ) : (
            <button
              className="btn-icon"
              data-on={video.is_pinned}
              onClick={togglePin}
              disabled={pending}
              aria-label={video.is_pinned ? "고정 해제" : "맨 위에 고정"}
              title={video.is_pinned ? "고정 해제" : "맨 위에 고정"}
            >
              <Icon name="pin" size={15} />
            </button>
          )}
          <button
            className="btn-icon btn-icon--danger"
            onClick={remove}
            disabled={pending}
            aria-label={`${video.title} 삭제`}
            title="삭제"
          >
            <Icon name="trash" size={15} />
          </button>
        </div>
      )}

      <a className="card-open" href={videoPath(video.youtube_video_id)} onClick={onClick} data-player="">
        <div className={watched ? "thumb thumb--watched" : "thumb"}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            {...thumb}
            alt=""
            loading={eager ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : undefined}
            decoding="async"
          />
          {watched && (
            <span className="badge-watched" title="본 영상">
              ✓ 봄
            </span>
          )}
          {variant === "hidden" ? (
            published ? (
              <span className="badge-new badge-new--pin">공개됨</span>
            ) : (
              <span className="badge-new badge-new--score">{video.relevance_score}점</span>
            )
          ) : (
            <>
              {video.is_pinned && <span className="badge-new badge-new--pin">고정</span>}
              {!video.is_pinned && isNew && <span className="badge-new">NEW</span>}
            </>
          )}
          {duration && <span className="badge-dur">{duration}</span>}
        </div>

        <div className="card-body">
          <h3 className="card-title">{video.title}</h3>
          <p className="card-sub">
            {shape === "wide" && <>{video.channel?.title ?? "알 수 없는 채널"} · </>}
            {formatViews(video.view_count)} · {formatRelative(video.published_at)}
          </p>
          {shape === "wide" && (
            <div className="tags">
              {video.people.map((p) => (
                <span key={p} className="tag">
                  {personName(p)}
                </span>
              ))}
              <span className="tag tag--cat">{categoryLabel(video.category)}</span>
            </div>
          )}
        </div>
      </a>
    </article>
  );
}
