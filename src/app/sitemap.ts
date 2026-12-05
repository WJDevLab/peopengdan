import type { MetadataRoute } from "next";
import { PEOPLE, SITE_URL } from "@/lib/constants";
import { createPublicClient, fetchSitemapVideos } from "@/lib/queries";

/** 한 시간마다 다시 만든다. 수집은 4시간 주기라 충분하다. */
export const revalidate = 3600;

/**
 * 홈 · 인물 3명 · 공개 영상(팬 클립 제외) · 게시글.
 * DB를 못 읽어도(빌드 중 네트워크 문제 등) 고정 주소만이라도 내보낸다.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const base: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified: now, changeFrequency: "hourly", priority: 1 },
    ...PEOPLE.map((p) => ({
      url: `${SITE_URL}/people/${p.slug}`,
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: 0.9,
    })),
    { url: `${SITE_URL}/board`, lastModified: now, changeFrequency: "daily", priority: 0.5 },
  ];

  const [videos, posts] = await Promise.all([
    fetchSitemapVideos().catch((err) => {
      console.error("sitemap videos failed", err instanceof Error ? err.message : err);
      return [];
    }),
    fetchPosts().catch(() => []),
  ]);

  return [
    ...base,
    ...videos.map((v) => ({
      url: `${SITE_URL}/v/${v.youtube_video_id}`,
      lastModified: new Date(v.published_at),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...posts.map((p) => ({
      url: `${SITE_URL}/board/${p.id}`,
      lastModified: new Date(p.updated_at),
      changeFrequency: "weekly" as const,
      priority: 0.3,
    })),
  ];
}

async function fetchPosts(): Promise<{ id: string; updated_at: string }[]> {
  const { data, error } = await createPublicClient()
    .from("posts")
    .select("id, updated_at")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw error;
  return data ?? [];
}
