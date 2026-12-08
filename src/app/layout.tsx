import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Jua } from "next/font/google";
import { Suspense } from "react";
import { JsonLd } from "@/components/JsonLd";
import { NavProgress } from "@/components/NavProgress";
import { PlayerProvider } from "@/components/Player";
import { Sidebar } from "@/components/Sidebar";
import { VisitPing } from "@/components/VisitPing";
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import "./globals.css";

// 로고·빈 화면용 Jua, 숫자·라벨용 IBM Plex Mono. 빌드 때 받아 우리 도메인에서 내보내므로
// 외부 CSS 때문에 첫 화면이 막히지 않는다. 한글 글자 조각은 쓰일 때만 내려받는다.
const jua = Jua({ weight: "400", subsets: ["latin"], display: "swap", variable: "--font-jua" });
const plexMono = IBM_Plex_Mono({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-plex-mono",
});

const DEFAULT_TITLE = "퍼스트펭귄단 — 이용주·이선민·유영우 영상 모아보기";
const DESCRIPTION =
  "이용주 · 이선민 · 유영우가 나오는 유튜브 영상을 채널 가리지 않고 한 곳에 모아 보는 팬 아카이브. 퍼펭단.";

const googleVerification = process.env.GOOGLE_SITE_VERIFICATION;
const naverVerification = process.env.NAVER_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // 각 페이지는 자기 제목만 정하고, 뒤에 " | 퍼스트펭귄단"은 여기서 붙인다.
  title: { default: DEFAULT_TITLE, template: `%s | ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["퍼스트펭귄단", "퍼펭단", "이용주", "이선민", "유영우", "용쥬르", "피식대학", "메타코미디"],
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "default" },
  // 카카오톡 등 메신저 링크 미리보기용. 이미지는 opengraph-image.tsx가 만든다.
  openGraph: {
    type: "website",
    locale: "ko_KR",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: DEFAULT_TITLE,
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DESCRIPTION,
  },
  // 구글 서치콘솔·네이버 서치어드바이저 소유 확인. 값은 Vercel 환경변수에 넣는다.
  verification: {
    ...(googleVerification ? { google: googleVerification } : {}),
    ...(naverVerification ? { other: { "naver-site-verification": naverVerification } } : {}),
  },
};

export const viewport: Viewport = {
  // 노치·홈 인디케이터 영역까지 그리고, 상단 바·하단 탭바가 safe-area 여백으로 피한다.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#E6F1F7" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1E2A" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${jua.variable} ${plexMono.variable}`}>
      <head>
        {/* 읽는 글 전부. 자체 호스팅(동적 서브셋)이라 외부 요청이 없다. */}
        <link rel="stylesheet" href="/fonts/pretendard/pretendard.css" />
      </head>
      <body>
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: SITE_NAME,
            alternateName: ["퍼펭단", "First Penguin Archive"],
            url: SITE_URL,
            description: DESCRIPTION,
            inLanguage: "ko-KR",
            potentialAction: {
              "@type": "SearchAction",
              target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/?q={search_term_string}` },
              "query-input": "required name=search_term_string",
            },
          }}
        />
        {/* useSearchParams 를 쓰므로 Suspense 로 감싼다. */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <VisitPing />
        <PlayerProvider>
          <div className="app">
            <Sidebar />
            <div className="main">{children}</div>
          </div>
        </PlayerProvider>
      </body>
    </html>
  );
}
