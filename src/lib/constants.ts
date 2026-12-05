/**
 * 퍼스트펭귄단 — 분류 및 점수 산정 기준값.
 * Notion 기획 문서 7번 섹션 "콘텐츠 수집 기준"과 동기화되어 있음.
 */

export const SITE_URL = "https://peopengdan.vercel.app";
export const SITE_NAME = "퍼스트펭귄단";

export const PEOPLE = [
  { slug: "yongju", name: "이용주", given: "용주" },
  { slug: "seonmin", name: "이선민", given: "선민" },
  { slug: "yeongwoo", name: "유영우", given: "영우" },
] as const;

export type PersonSlug = (typeof PEOPLE)[number]["slug"];

/**
 * 내용 분류. 판정 키워드는 DB 함수 video_classification()에 있다
 * (supabase/migrations/20261205000000_classification_v2.sql). 여기는 화면 라벨만.
 */
export const CATEGORIES = [
  { slug: "raid", label: "급습 시리즈" },
  { slug: "music", label: "음악·밈" },
  { slug: "vlog", label: "브이로그" },
  { slug: "etc", label: "기타" },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]["slug"];

export type TrustTier = "primary" | "affiliate" | "external";
export type VideoStatus = "published" | "maybe" | "hidden";

/*
 * 점수표·임계값·시리즈 키워드·블랙리스트는 2026-12-05부터 DB 함수 한 곳에만 있다.
 * 수집기와 재채점이 같은 규칙을 쓰도록 TypeScript 사본은 지웠다.
 * → supabase/migrations/20261205000000_classification_v2.sql 의 video_classification()
 */

/** 숏츠 판정 기준(초). 형식 플래그이며 category와 독립적이다. */
export const SHORT_MAX_SECONDS = 60;

/**
 * 영상 유형. 내용(category)과 완전히 별개인 형식 축이다 (ADR-024).
 * 숏츠를 분류 칩에서 빼고 여기로 옮겼다 — 숏츠로 올라온 급습편이 존재하므로
 * 둘을 한 줄에 섞으면 "급습이면서 숏츠"인 영상을 가리킬 방법이 없어진다.
 */
export const ORIENTATIONS = [
  { slug: "wide", label: "가로 영상" },
  { slug: "vertical", label: "세로 영상" },
] as const;

export type OrientationSlug = (typeof ORIENTATIONS)[number]["slug"];

/** 정렬 옵션. URL 쿼리(?sort=)에 그대로 실린다 (ADR-013). */
export const SORTS = [
  { slug: "latest", label: "최신순", column: "published_at", ascending: false },
  { slug: "views", label: "조회수순", column: "view_count", ascending: false },
  { slug: "oldest", label: "과거순", column: "published_at", ascending: true },
] as const;

export type SortSlug = (typeof SORTS)[number]["slug"];
export const DEFAULT_SORT: SortSlug = "latest";

export function resolveSort(input: string | undefined) {
  return SORTS.find((s) => s.slug === input) ?? SORTS[0];
}

/** 일정 탭 공개 여부. false 면 누구에게나 '준비 중' 화면만 보인다. 달력 코드는 그대로 둔다. */
export const SCHEDULE_READY = false;

/** 좌측 사이드바 메뉴 (ADR-017). 준비 중인 일정 탭은 열릴 때까지 메뉴에서 뺀다. */
export const NAV = [
  { href: "/", label: "영상", icon: "video" },
  { href: "/board", label: "게시판", icon: "board" },
  ...(SCHEDULE_READY ? [{ href: "/schedule", label: "일정", icon: "calendar" } as const] : []),
  { href: "/report", label: "제보하기", icon: "report" },
] as const;

/** 게시판 말머리. */
export const BOARD_CATEGORIES = [
  { slug: "chat", label: "잡담" },
  { slug: "recommend", label: "영상추천" },
  { slug: "question", label: "질문" },
  { slug: "review", label: "후기" },
  { slug: "goods", label: "굿즈" },
] as const;

export type BoardCategory = (typeof BOARD_CATEGORIES)[number]["slug"];

export const boardCategoryLabel = (slug: string) =>
  BOARD_CATEGORIES.find((c) => c.slug === slug)?.label ?? slug;

/**
 * 일정 종류. 달력에서 색으로 구분한다.
 * 물 위에서도 물속에서도 읽히도록 채도를 낮추지 않았다.
 */
export const EVENT_KINDS = [
  { slug: "broadcast", label: "방송", color: "#2F80D8" },
  { slug: "show", label: "공연", color: "#D64B12" },
  { slug: "upload", label: "업로드", color: "#129E6A" },
  { slug: "etc", label: "기타", color: "#8558D6" },
] as const;

export type EventKind = (typeof EVENT_KINDS)[number]["slug"];

export const eventKind = (slug: string) =>
  EVENT_KINDS.find((k) => k.slug === slug) ?? EVENT_KINDS[3];

/** 제보 처리 상태. */
export const REPORT_STATUS = [
  { slug: "received", label: "접수됨" },
  { slug: "reviewing", label: "확인 중" },
  { slug: "done", label: "처리 완료" },
] as const;

export type ReportStatus = (typeof REPORT_STATUS)[number]["slug"];

export const reportStatusLabel = (slug: string) =>
  REPORT_STATUS.find((s) => s.slug === slug)?.label ?? slug;

export const REPORT_KINDS = [
  { slug: "video", label: "영상 문제" },
  { slug: "post", label: "게시글 문제" },
  { slug: "etc", label: "기타 문의" },
] as const;

/**
 * 영상 목록 배치. 가로 영상 12편 그리드 + 숏츠 가로 줄 하나가 한 블록이다.
 * 12는 1·2·3·4·6열 어디서든 빈칸 없이 꽉 찬다.
 */
export const FEED = {
  wideBlock: 12,
  shortsRowMin: 6,
  shortsRowMax: 24,
  /** 세로만 보기에서 한 번에 불러오는 수. */
  verticalPage: 36,
} as const;

/** 숏츠 줄 길이. 두 스트림이 비슷한 속도로 과거로 내려가도록 비율에 맞춘다. */
export function shortsRowLength(wideTotal: number, shortsTotal: number): number {
  if (wideTotal <= 0) return FEED.shortsRowMax;
  const ideal = Math.round((FEED.wideBlock * shortsTotal) / wideTotal);
  return Math.min(FEED.shortsRowMax, Math.max(FEED.shortsRowMin, ideal));
}
