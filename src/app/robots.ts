import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/constants";

/** 로그인·관리·작성 화면은 검색에 내보내지 않는다. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/login", "/me", "/board/write", "/schedule/edit", "/auth", "/report"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
