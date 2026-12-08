import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 방문 기록. 화면의 VisitPing 이 30분에 한 번 보낸다.
 *
 * 브라우저마다 무작위 방문자 ID(ppd_vid 쿠키)를 하나 주고, DB에는 그 ID와 날짜만 남긴다.
 * IP·브라우저 정보는 저장하지 않는다. 검색엔진 로봇과 다른 사이트에서 보낸 요청은 세지 않는다.
 */

export const dynamic = "force-dynamic";

const COOKIE = "ppd_vid";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// 카카오톡 인앱 브라우저(KAKAOTALK)는 사람이므로 미리보기 수집기(kakaotalk-scrap)만 거른다.
const BOT =
  /bot|crawl|spider|slurp|yeti|daum|bingpreview|facebookexternalhit|kakaotalk-scrap|headless|lighthouse|python|curl|wget|httpclient|node-fetch|axios|go-http/i;

const noContent = () => new NextResponse(null, { status: 204 });

export async function POST(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  const site = req.headers.get("sec-fetch-site");
  if (!ua || BOT.test(ua) || (site && site !== "same-origin")) return noContent();

  const existing = req.cookies.get(COOKIE)?.value;
  const visitor = existing && UUID.test(existing) ? existing : crypto.randomUUID();

  try {
    const { error } = await createAdminClient().rpc("record_visit", { p_visitor: visitor });
    if (error) console.error("방문 기록 실패:", error.message);
  } catch (err) {
    console.error("방문 기록 실패:", err instanceof Error ? err.message : "UnknownError");
  }

  const res = noContent();
  if (visitor !== existing) {
    res.cookies.set(COOKIE, visitor, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 400,
    });
  }
  return res;
}
