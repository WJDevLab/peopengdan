import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 어드민 화면(/admin/members) 전용 조회. service_role 로 RLS 를 건너뛰므로
 * 반드시 어드민 확인(getViewer().isAdmin)을 통과한 뒤에만 부른다.
 */

type DB = ReturnType<typeof createAdminClient>;

export type MemberRow = {
  id: string;
  displayName: string | null;
  role: "member" | "admin";
  email: string | null;
  /** google · email 등. 여러 개면 쉼표로 잇는다. */
  provider: string;
  createdAt: string;
  lastSignInAt: string | null;
  posts: number;
  comments: number;
  reports: number;
};

export type VisitorCounts = {
  last24h: number;
  last7d: number;
  last30d: number;
  allTime: number;
  /** 집계를 시작한 날(YYYY-MM-DD). 아직 기록이 없으면 null. */
  since: string | null;
};

const PAGE = 1000;

/** 가입한 계정 전부. 최근 가입 순. */
export async function fetchMembers(): Promise<MemberRow[]> {
  const db = createAdminClient();

  const users: User[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw new Error(`회원 목록을 읽지 못했습니다: ${error.message}`);
    users.push(...data.users);
    if (data.users.length < PAGE) break;
  }

  const [profiles, posts, comments, reports] = await Promise.all([
    selectAll<{ id: string; display_name: string | null; role: "member" | "admin" }>(
      db,
      "profiles",
      "id, display_name, role",
    ),
    selectAll<{ author_id: string }>(db, "posts", "author_id"),
    selectAll<{ author_id: string }>(db, "comments", "author_id"),
    selectAll<{ reporter_id: string }>(db, "reports", "reporter_id"),
  ]);

  const profileById = new Map(profiles.map((p) => [p.id, p]));
  const postCount = tally(posts.map((r) => r.author_id));
  const commentCount = tally(comments.map((r) => r.author_id));
  const reportCount = tally(reports.map((r) => r.reporter_id));

  return users
    .map((u) => {
      const profile = profileById.get(u.id);
      const providers = (u.app_metadata?.providers as string[] | undefined) ?? [
        (u.app_metadata?.provider as string | undefined) ?? "email",
      ];
      return {
        id: u.id,
        displayName: profile?.display_name ?? null,
        role: profile?.role ?? "member",
        email: u.email ?? null,
        provider: providers.join(", "),
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at ?? null,
        posts: postCount.get(u.id) ?? 0,
        comments: commentCount.get(u.id) ?? 0,
        reports: reportCount.get(u.id) ?? 0,
      } satisfies MemberRow;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** 기간별 고유 방문자 수. 집계 표가 아직 없으면(SQL 실행 전) null. */
export async function fetchVisitorCounts(): Promise<VisitorCounts | null> {
  const { data, error } = await createAdminClient().rpc("visitor_counts").single<{
    last_24h: number;
    last_7d: number;
    last_30d: number;
    all_time: number;
    since: string | null;
  }>();
  if (error || !data) return null;
  return {
    last24h: Number(data.last_24h),
    last7d: Number(data.last_7d),
    last30d: Number(data.last_30d),
    allTime: Number(data.all_time),
    since: data.since,
  };
}

/** PostgREST 는 한 번에 1000줄까지만 준다. 받은 줄 수만큼 넘기며 끝까지 읽는다. */
async function selectAll<T>(db: DB, table: string, columns: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; ) {
    const { data, error } = await db
      .from(table)
      .select(columns)
      // 순서를 고정해야 페이지 사이에 줄이 겹치거나 빠지지 않는다.
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`${table} 을(를) 읽지 못했습니다: ${error.message}`);
    if (!data?.length) break;
    out.push(...(data as T[]));
    from += data.length;
    if (data.length < PAGE) break;
  }
  return out;
}

function tally(ids: string[]) {
  const m = new Map<string, number>();
  for (const id of ids) if (id) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}
