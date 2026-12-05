"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { formatRelative, formatViews } from "@/lib/format";
import type { VideoCard } from "@/types/db";

/**
 * 재생 모달과 "본 영상"·"NEW 기준 시각"을 앱 전체에서 하나로 관리한다.
 *
 * 카드는 /v/영상ID 로 가는 진짜 링크다(검색엔진이 영상 페이지를 찾을 수 있게).
 * 평소 클릭은 여기서 가로채 모달로 열고 주소만 /v/영상ID 로 바꾼다(history.pushState).
 * 그래서 주소를 복사하면 그 영상 페이지가 되고, 뒤로가기를 누르면 모달이 닫힌다.
 */

const LAST_VISIT_KEY = "peopengdan:lastVisit";
const WATCHED_KEY = "peopengdan:watched";
/** 무한정 쌓이지 않게 최근 N개만 남긴다. */
const WATCHED_LIMIT = 3000;

type PlayerContext = {
  open: (video: VideoCard) => void;
  watched: Set<string>;
  /** 이전 방문 시각. NEW 배지 기준. 저장소를 못 쓰면 null. */
  lastVisit: number | null;
};

const Ctx = createContext<PlayerContext | null>(null);

export function usePlayer(): PlayerContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("PlayerProvider 안에서만 쓸 수 있습니다.");
  return ctx;
}

function loadWatched(): Set<string> {
  try {
    const raw = window.localStorage.getItem(WATCHED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function saveWatched(ids: Set<string>) {
  try {
    window.localStorage.setItem(WATCHED_KEY, JSON.stringify(Array.from(ids).slice(-WATCHED_LIMIT)));
  } catch {
    // 저장 실패해도 이번 세션 동안은 표시가 유지된다.
  }
}

export const videoPath = (youtubeVideoId: string) => `/v/${youtubeVideoId}`;

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [playing, setPlaying] = useState<VideoCard | null>(null);
  const [watched, setWatched] = useState<Set<string>>(() => new Set());
  const [lastVisit, setLastVisit] = useState<number | null>(null);
  /** 모달을 열면서 주소를 바꿨는지. 바꿨다면 닫을 때 뒤로가기로 되돌린다. */
  const pushed = useRef(false);

  // 이전 방문 시각을 읽어 NEW 기준으로 삼고, 곧바로 이번 방문 시각으로 갱신한다.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LAST_VISIT_KEY);
      setLastVisit(stored ? Number(stored) : null);
      window.localStorage.setItem(LAST_VISIT_KEY, String(Date.now()));
    } catch {
      // 시크릿 모드 등에서는 NEW 배지만 생략된다.
    }
    setWatched(loadWatched());
  }, []);

  // 브라우저 뒤로가기 = 모달 닫기.
  useEffect(() => {
    function onPop() {
      pushed.current = false;
      setPlaying(null);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // 로그인 여부와 무관하게 이 기기에서 본 영상만 기억한다 (ADR-043).
  const open = useCallback((video: VideoCard) => {
    setPlaying(video);
    setWatched((prev) => {
      if (prev.has(video.id)) return prev;
      const next = new Set(prev);
      next.add(video.id);
      saveWatched(next);
      return next;
    });
    const path = videoPath(video.youtube_video_id);
    if (window.location.pathname !== path) {
      // Next.js 라우터가 pushState를 감싸 usePathname과 맞춰 준다(새로 불러오지는 않는다).
      // 모달 위에서 다른 영상을 열면 주소만 바꾸고 히스토리는 늘리지 않는다.
      if (pushed.current) window.history.replaceState(null, "", path);
      else window.history.pushState(null, "", path);
      pushed.current = true;
    }
  }, []);

  const close = useCallback(() => {
    if (pushed.current) {
      window.history.back(); // popstate가 모달을 닫는다.
    } else {
      setPlaying(null);
    }
  }, []);

  return (
    <Ctx.Provider value={{ open, watched, lastVisit }}>
      {children}
      {playing && <PlayerModal video={playing} onClose={close} />}
    </Ctx.Provider>
  );
}

function PlayerModal({ video, onClose }: { video: VideoCard; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    setCanShare(typeof navigator.share === "function");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  useEffect(() => setCopied(false), [video.id]);

  const watchUrl = `https://www.youtube.com/watch?v=${video.youtube_video_id}`;
  const pageUrl = () => window.location.origin + videoPath(video.youtube_video_id);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(pageUrl());
      setCopied(true);
    } catch {
      window.prompt("이 주소를 복사하세요", pageUrl());
    }
  }

  async function share() {
    try {
      await navigator.share({ title: video.title, url: pageUrl() });
    } catch {
      // 사용자가 공유 창을 닫은 경우. 아무것도 하지 않는다.
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={video.title} onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className={video.is_short ? "modal-player modal-player--short" : "modal-player"}>
          {/* 재생은 YouTube 임베드 플레이어로만. 조회수와 광고 수익은 원저작자에게 간다. */}
          <iframe
            key={video.id}
            src={`https://www.youtube-nocookie.com/embed/${video.youtube_video_id}?autoplay=1&rel=0`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>

        <div className="modal-body">
          <h2>{video.title}</h2>
          <p className="card-sub">
            {video.channel?.title ?? "알 수 없는 채널"} · {formatViews(video.view_count)} ·{" "}
            {formatRelative(video.published_at)}
          </p>
          <div className="modal-actions">
            <a className="link-out" href={watchUrl} target="_blank" rel="noopener noreferrer">
              유튜브에서 보기 ↗
            </a>
            <span className="modal-actions-right">
              <button className="btn btn--ghost" onClick={copyLink}>
                {copied ? "복사됨" : "링크 복사"}
              </button>
              {canShare && (
                <button className="btn btn--ghost" onClick={share}>
                  공유
                </button>
              )}
              <button className="btn" onClick={onClose}>
                닫기
              </button>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
