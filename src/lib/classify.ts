/**
 * 인물·점수·노출 판정은 2026-12-05부터 DB 함수가 맡는다.
 *   refresh_channel_flags() — 팬 클립 채널·설명란 고정 문구 판정
 *   classify_videos(ids)    — 점수·노출 상태·카테고리·인물 태그 갱신
 * 규칙 원문: supabase/migrations/20261205000000_classification_v2.sql
 *
 * 수집기와 재채점이 같은 함수를 부르므로 규칙이 두 군데로 갈라지지 않는다.
 * 여기에는 수집 시점에 필요한 형식 판정만 남긴다.
 */

import { SHORT_MAX_SECONDS } from "./constants";

/** CDN 프로브(probeIsShort)가 실패했을 때만 쓰는 길이 기반 대체 판정. */
export function isShort(durationSeconds: number | null | undefined): boolean {
  return (
    typeof durationSeconds === "number" &&
    durationSeconds > 0 &&
    durationSeconds <= SHORT_MAX_SECONDS
  );
}
