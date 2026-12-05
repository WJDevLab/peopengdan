import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VideoFeedPage, one, readFilters, type SearchParams } from "@/components/VideoFeedPage";
import { feedHref, isPersonSlug, personPath } from "@/lib/feed-url";

export const dynamic = "force-dynamic";

/**
 * 필터·정렬이 붙은 주소는 전부 같은 목록의 변형이라 대표 주소(/)를 canonical로 둔다.
 * 검색 결과(?q=)는 색인하지 않는다.
 */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const sp = await searchParams;
  return {
    alternates: { canonical: "/" },
    ...(one(sp.q) ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function Home({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const filters = await readFilters(sp);

  // 예전 주소(/?person=seonmin)는 인물 페이지로 옮긴다.
  if (isPersonSlug(filters.person)) {
    redirect(feedHref(personPath(filters.person), { ...filters, person: undefined }));
  }

  return (
    <VideoFeedPage
      filters={{ ...filters, person: undefined }}
      basePath="/"
      head={
        <>
          <h1>영상</h1>
          <span className="sub">이용주 · 이선민 · 유영우 영상 아카이브</span>
        </>
      }
    />
  );
}
