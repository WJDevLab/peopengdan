import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { VideoFeedPage, one, readFilters, type SearchParams } from "@/components/VideoFeedPage";
import { SITE_NAME, SITE_URL } from "@/lib/constants";
import { isPersonSlug, personPath } from "@/lib/feed-url";
import { channelUrl, PERSON_PROFILES } from "@/lib/people";

export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { slug } = await params;
  if (!isPersonSlug(slug)) return {};
  const p = PERSON_PROFILES[slug];
  const sp = await searchParams;
  const title = `${p.name} 영상 모아보기`;
  return {
    title,
    description: `${p.intro} 유튜브 곳곳에 흩어진 ${p.name} 출연 영상을 한 곳에 모았습니다.`,
    alternates: { canonical: personPath(slug) },
    openGraph: { title: `${title} | ${SITE_NAME}`, url: personPath(slug) },
    ...(one(sp.q) ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function PersonPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { slug } = await params;
  if (!isPersonSlug(slug)) notFound();
  const p = PERSON_PROFILES[slug];
  const filters = await readFilters(await searchParams, slug);
  const url = SITE_URL + personPath(slug);

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: `${p.name} 영상 모아보기`,
          url,
          isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
          about: {
            "@type": "Person",
            name: p.name,
            ...(p.aliases ? { alternateName: p.aliases } : {}),
            jobTitle: "코미디언",
            description: p.intro,
            sameAs: p.channels.filter((c) => c.note === "본인 채널").map((c) => channelUrl(c.channelId)),
          },
        }}
      />
      <VideoFeedPage
        filters={filters}
        basePath={personPath(slug)}
        activePerson={slug}
        head={
          <div className="person-head">
            <h1>{p.name}</h1>
            <p className="person-intro">
              {p.intro}
              {p.aliases && <> 캐릭터 이름 {p.aliases.join("·")}로 나오는 영상도 함께 모았습니다.</>}
            </p>
            <p className="person-channels">
              {p.channels.map((c) => (
                <a key={c.channelId} href={channelUrl(c.channelId)} target="_blank" rel="noopener noreferrer">
                  {c.title}
                  <small>{c.note}</small>
                </a>
              ))}
            </p>
          </div>
        }
      />
    </>
  );
}
