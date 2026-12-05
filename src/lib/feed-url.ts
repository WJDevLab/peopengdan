import { DEFAULT_SORT, PEOPLE } from "./constants";
import type { VideoFilters } from "./queries";

/**
 * 현재 필터를 유지한 채 한 항목만 바꾼 링크 (ADR-013).
 *
 * 팬 클립 여부(clips)는 쿠키가 기억하므로 일반 링크에는 싣지 않는다.
 * 토글 버튼만 `clipsParam`으로 ?clips=1|0 을 명시해 쿠키를 바꾼다(proxy.ts).
 */
export function feedHref(
  basePath: string,
  filters: VideoFilters,
  patch: Partial<VideoFilters> = {},
  clipsParam?: "1" | "0",
): string {
  const m = { ...filters, ...patch };
  const p = new URLSearchParams();
  if (m.person && m.person !== "all") p.set("person", m.person);
  if (m.category && m.category !== "all") p.set("category", m.category);
  if (m.channel && m.channel !== "all") p.set("channel", m.channel);
  if (m.orientation && m.orientation !== "all") p.set("orientation", m.orientation);
  if (m.sort && m.sort !== DEFAULT_SORT) p.set("sort", m.sort);
  if (m.q) p.set("q", m.q);
  if (clipsParam) p.set("clips", clipsParam);
  const qs = p.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export const personPath = (slug: string) => `/people/${slug}`;

export const isPersonSlug = (v: string | undefined): v is (typeof PEOPLE)[number]["slug"] =>
  PEOPLE.some((p) => p.slug === v);
