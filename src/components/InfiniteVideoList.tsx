"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { loadMoreFeed } from "@/lib/actions";
import { FEED } from "@/lib/constants";
import type { VideoFilters } from "@/lib/queries";
import type { VideoCard } from "@/types/db";
import { ShortsRow, VerticalGrid, WideGrid } from "./VideoGrid";

export type FeedMode = "mixed" | "wide" | "vertical";

/**
 * 영상 목록 + 무한 스크롤.
 *
 * 가로 영상과 숏츠는 서로 다른 스트림이다. 전체 보기(mixed)에서는
 *   [가로 12편 그리드] → [숏츠 한 줄] → [가로 12편] → [숏츠 한 줄] …
 * 순서로 그린다. 숏츠 줄 길이(rowLength)는 두 스트림의 총량 비율로 정해서
 * 둘이 비슷한 속도로 과거로 내려간다. 가로 영상이 바닥나면 남은 숏츠는 세로 그리드로 깐다.
 *
 * 두 스트림 다 같은 정렬 기준 한 가지로만 정렬된다(확실/애매 2단 정렬 폐지).
 *
 * IntersectionObserver 대신 scroll 이벤트로 감지한다(ADR-037). 로딩 중 판정은 ref로 둔다.
 */
export function InfiniteFeed({
  mode,
  filters,
  isAdmin,
  initialWide,
  initialShorts,
  wideTotal,
  shortsTotal,
  rowLength,
}: {
  mode: FeedMode;
  filters: VideoFilters;
  isAdmin: boolean;
  initialWide: VideoCard[];
  initialShorts: VideoCard[];
  wideTotal: number;
  shortsTotal: number;
  rowLength: number;
}) {
  const [wide, setWide] = useState(initialWide);
  const [shorts, setShorts] = useState(initialShorts);
  const [wideDone, setWideDone] = useState(mode === "vertical" || initialWide.length >= wideTotal);
  const [shortsDone, setShortsDone] = useState(mode === "wide" || initialShorts.length >= shortsTotal);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, startTransition] = useTransition();
  const loadingRef = useRef(false);
  // 스크롤 핸들러가 최신 값을 보도록 ref에도 둔다.
  const state = useRef({ wide, shorts, wideDone, shortsDone });
  state.current = { wide, shorts, wideDone, shortsDone };

  const done = wideDone && shortsDone;

  function loadMore() {
    const s = state.current;
    if (loadingRef.current || (s.wideDone && s.shortsDone)) return;
    loadingRef.current = true;
    setPending(true);
    setFailed(false);

    const wideLimit = s.wideDone ? 0 : FEED.wideBlock * 2;
    let shortsLimit = 0;
    if (!s.shortsDone) {
      if (mode === "vertical" || s.wideDone) {
        shortsLimit = FEED.verticalPage;
      } else {
        // 새로 생길 가로 블록 수만큼 숏츠 줄을 채울 만큼만 받는다.
        const blocksAfter = Math.ceil((s.wide.length + wideLimit) / FEED.wideBlock);
        shortsLimit = Math.min(48, Math.max(0, blocksAfter * rowLength - s.shorts.length));
      }
    }

    startTransition(async () => {
      try {
        const res = await loadMoreFeed(filters, {
          wideOffset: s.wide.length,
          wideLimit,
          shortsOffset: s.shorts.length,
          shortsLimit,
        });
        if (wideLimit > 0 && res.wide.length < wideLimit) setWideDone(true);
        if (shortsLimit > 0 && res.shorts.length < shortsLimit) setShortsDone(true);
        if (res.wide.length) setWide((prev) => appendUnique(prev, res.wide));
        if (res.shorts.length) setShorts((prev) => appendUnique(prev, res.shorts));
      } catch {
        setFailed(true);
      } finally {
        loadingRef.current = false;
        setPending(false);
      }
    });
  }

  useEffect(() => {
    function onScroll() {
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1200;
      if (nearBottom) loadMore();
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll(); // 첫 화면이 짧아 스크롤할 게 없는 경우도 채운다
    return () => window.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  // 불러온 직후에도 화면이 짧으면 한 번 더 채운다.
  useEffect(() => {
    if (pending || done || failed) return;
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1200) loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide.length, shorts.length, pending]);

  return (
    <div className="feed">
      {mode === "vertical" ? (
        <VerticalGrid videos={shorts} isAdmin={isAdmin} />
      ) : mode === "wide" || shortsTotal === 0 ? (
        <WideGrid videos={wide} isAdmin={isAdmin} eagerCount={4} />
      ) : (
        <MixedBlocks wide={wide} shorts={shorts} wideDone={wideDone} rowLength={rowLength} isAdmin={isAdmin} />
      )}

      {!done && (
        <div className="grid-sentinel">
          {failed && (
            <button className="btn" onClick={loadMore} disabled={pending}>
              불러오지 못했어요 · 다시 시도
            </button>
          )}
          <span className={pending ? "grid-loading" : "grid-loading grid-loading--idle"}>
            {pending ? "불러오는 중…" : ""}
          </span>
        </div>
      )}
    </div>
  );
}

function MixedBlocks({
  wide,
  shorts,
  wideDone,
  rowLength,
  isAdmin,
}: {
  wide: VideoCard[];
  shorts: VideoCard[];
  wideDone: boolean;
  rowLength: number;
  isAdmin: boolean;
}) {
  const blocks = Math.ceil(wide.length / FEED.wideBlock);
  const out: React.ReactNode[] = [];

  for (let i = 0; i < blocks; i++) {
    const block = wide.slice(i * FEED.wideBlock, (i + 1) * FEED.wideBlock);
    out.push(<WideGrid key={"w" + i} videos={block} isAdmin={isAdmin} eagerCount={i === 0 ? 4 : 0} />);
    const row = shorts.slice(i * rowLength, (i + 1) * rowLength);
    if (row.length) out.push(<ShortsRow key={"s" + i} videos={row} isAdmin={isAdmin} />);
  }

  // 가로 영상이 바닥나면 남은 숏츠는 세로 그리드로.
  if (wideDone) {
    const rest = shorts.slice(blocks * rowLength);
    if (rest.length) out.push(<VerticalGrid key="rest" videos={rest} isAdmin={isAdmin} />);
  }
  return <>{out}</>;
}

function appendUnique(prev: VideoCard[], next: VideoCard[]): VideoCard[] {
  const seen = new Set(prev.map((v) => v.id));
  return [...prev, ...next.filter((v) => !seen.has(v.id))];
}
