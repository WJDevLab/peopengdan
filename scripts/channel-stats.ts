/**
 * 채널 구독자 수·존재 여부를 한꺼번에 갱신하고 팬 채널 판정을 다시 한다.
 * 수집기도 회차마다 오래된(7일) 채널만 조금씩 갱신하므로, 평소엔 돌릴 필요가 없다.
 * 처음 채울 때나 기준을 바꾼 직후에 쓴다. 채널 50곳당 1유닛(전체 약 50유닛).
 *
 *   npm run channel-stats            # 7일 넘게 확인 안 한 채널만
 *   npm run channel-stats -- --all   # 전부
 */

import { config } from "dotenv";
import { classifyChannelVideos, refreshChannelStats } from "../src/lib/channel-stats";
import { createAdminClient } from "../src/lib/supabase/admin";
import { QuotaTracker, YouTubeClient } from "../src/lib/youtube";

config({ path: ".env.local" });

async function main() {
  const all = process.argv.includes("--all");
  const db = createAdminClient();
  const yt = new YouTubeClient(process.env.YOUTUBE_API_KEY ?? "", new QuotaTracker(500));

  const { checked, goneChanged } = await refreshChannelStats(db, yt, all ? { staleDays: 0 } : {});
  console.log("채널 확인 " + checked + "곳 / 사라짐·되살아남 바뀜 " + goneChanged.length + "곳 / 할당량 " + yt.quota.used + "유닛");

  const { data: flagged, error } = await db.rpc("refresh_channel_flags");
  if (error) throw new Error("채널 플래그 갱신 실패: " + error.message);
  console.log("팬 채널 판정 바뀜 " + flagged + "곳");

  if (goneChanged.length) {
    const n = await classifyChannelVideos(db, goneChanged);
    console.log("사라진 채널 영상 다시 분류 " + n + "편");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
