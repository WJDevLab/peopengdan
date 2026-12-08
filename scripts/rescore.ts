/**
 * 이미 수집된 영상을 다시 분류한다. YouTube API를 한 번도 부르지 않는다.
 *
 * 분류 규칙은 DB 함수 한 곳에만 있다(supabase/migrations/20261205000000_classification_v2.sql).
 * 규칙·채널 등급·별칭(person_names)을 바꾼 뒤 이걸 돌리면 전체가 새 기준으로 맞춰진다.
 *   1) refresh_channel_flags() — 팬 클립 채널·설명란 고정 문구 판정
 *   2) classify_videos(ids)    — 점수·노출 상태·카테고리·인물 태그. 바뀐 행만 쓴다.
 *
 * manual_override 행은 노출 상태를 유지하고, manual 출처 태그는 건드리지 않는다.
 * 운영 DB에서는 SQL 한 줄(`select classify_videos();`)로도 같은 일을 할 수 있다.
 *
 *   npm run rescore
 */

import { config } from "dotenv";
import { createAdminClient } from "../src/lib/supabase/admin";

config({ path: ".env.local" });

/**
 * RPC는 문장당 8초 제한이 있어 나눠서 보낸다.
 * Supabase API는 한 번에 최대 1000줄만 돌려주므로 그보다 크게 잡으면 안 된다.
 * 다음 페이지 시작점도 요청한 크기가 아니라 실제로 받은 줄 수만큼 옮긴다.
 */
const CHUNK = 1000;

async function main() {
  const db = createAdminClient();

  const { data: flagged, error: flagError } = await db.rpc("refresh_channel_flags");
  if (flagError) throw new Error("채널 플래그 갱신 실패: " + flagError.message);
  console.log("채널 플래그 갱신 " + flagged + "곳");

  const totals = { scanned: 0, videos_changed: 0, tags_upserted: 0, tags_removed: 0 };

  for (let from = 0; ; ) {
    const { data: rows, error } = await db
      .from("videos")
      .select("id")
      .order("id")
      .range(from, from + CHUNK - 1);
    if (error) throw new Error("videos 조회 실패: " + error.message);
    if (!rows?.length) break;
    from += rows.length;

    const { data, error: rpcError } = await db.rpc("classify_videos", {
      p_ids: rows.map((r) => r.id as string),
    });
    if (rpcError) throw new Error("분류 실패: " + rpcError.message);

    const r = data as typeof totals;
    for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += r[k] ?? 0;
    console.log("  " + totals.scanned + "건 처리…");
  }

  console.log(
    "\n완료 — 검사 " + totals.scanned + "건 / 상태·점수 변경 " + totals.videos_changed +
      "건 / 태그 추가·수정 " + totals.tags_upserted + "건 / 태그 제거 " + totals.tags_removed + "건",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
