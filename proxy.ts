import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** 팬 클립 켜기/끄기를 기억하는 쿠키. VideoFeedPage.tsx 의 CLIPS_COOKIE 와 같아야 한다. */
const CLIPS_COOKIE = "ppd_clips";

/**
 * 모든 요청 앞에서 도는 프록시(Next.js 16에서 middleware → proxy로 이름이 바뀌었다).
 *
 * 1) 팬 클립 토글: ?clips=1|0 이 붙어 오면 쿠키에 기억한다. 이후 링크엔 안 붙여도 유지된다.
 * 2) 로그인 세션 토큰 갱신: 서버 컴포넌트는 쿠키를 쓸 수 없어서, 만료 직전 토큰을 여기서
 *    미리 갈아끼운다. 로그인 쿠키가 아예 없는 방문자는 갱신할 게 없으니 건너뛴다.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (hasSession) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            for (const { name, value } of cookiesToSet) {
              request.cookies.set(name, value);
            }
            response = NextResponse.next({ request });
            for (const { name, value, options } of cookiesToSet) {
              response.cookies.set(name, value, options);
            }
          },
        },
      },
    );
    await supabase.auth.getUser();
  }

  const clips = request.nextUrl.searchParams.get("clips");
  if (clips === "1" || clips === "0") {
    response.cookies.set(CLIPS_COOKIE, clips, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|.*\.(?:svg|png|jpg|jpeg|gif|webp|woff2?)$).*)",
  ],
};
