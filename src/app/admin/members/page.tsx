import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { fetchMembers, fetchVisitorCounts, type MemberRow } from "@/lib/admin-members";
import { getViewer } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "회원 · 방문자", robots: { index: false } };
export const dynamic = "force-dynamic";

const PROVIDER_LABEL: Record<string, string> = { google: "구글", email: "이메일" };

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  });
}

function fmtDateTime(iso: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const n = (v: number) => v.toLocaleString("ko-KR");

export default async function MembersPage() {
  const { isAdmin } = await getViewer();
  if (!isAdmin) redirect("/");

  const [visitors, members] = await Promise.all([fetchVisitorCounts(), fetchMembers()]);

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const newThisWeek = members.filter((m) => new Date(m.createdAt).getTime() >= weekAgo).length;
  const admins = members.filter((m) => m.role === "admin").length;

  return (
    <main className="page">
      <div className="page-head">
        <h1>회원 · 방문자</h1>
        <span className="sub">가입한 계정과 기간별 방문자 수입니다</span>
      </div>

      <div className="section-divider">
        <h2>방문자</h2>
        <span>
          {visitors?.since ? `${visitors.since.replaceAll("-", ".")}부터 집계` : "같은 브라우저는 한 명으로 셉니다"}
        </span>
      </div>
      <dl className="stats">
        <VisitorStat label="최근 24시간" value={visitors?.last24h} />
        <VisitorStat label="최근 일주일" value={visitors?.last7d} />
        <VisitorStat label="최근 한 달" value={visitors?.last30d} />
        <VisitorStat label="전체" value={visitors?.allTime} />
      </dl>
      <p className="filter-result" style={{ textAlign: "left", padding: ".5rem clamp(1rem, 3vw, 1.8rem) 0" }}>
        {visitors
          ? "같은 브라우저는 기간 안에 몇 번을 와도 한 명입니다. 검색엔진 로봇은 세지 않습니다."
          : "방문자 집계 표가 아직 없습니다. Supabase에서 방문자 SQL을 실행하면 그때부터 셉니다."}
      </p>

      <div className="section-divider">
        <h2>회원</h2>
        <span>최근 가입 순</span>
      </div>
      <dl className="stats">
        <div className="stat">
          <dt>전체 회원</dt>
          <dd>
            {n(members.length)}
            <small>명</small>
          </dd>
        </div>
        <div className="stat">
          <dt>최근 일주일 가입</dt>
          <dd>
            {n(newThisWeek)}
            <small>명</small>
          </dd>
        </div>
        <div className="stat">
          <dt>관리자</dt>
          <dd>
            {n(admins)}
            <small>명</small>
          </dd>
        </div>
      </dl>

      {members.length === 0 ? (
        <div className="empty">
          <span className="glyph" aria-hidden="true">
            🐧
          </span>
          <h2>아직 가입한 사람이 없습니다</h2>
        </div>
      ) : (
        <div className="list-wrap">
          <div className="list-scroll">
            <table className="list">
              <thead>
                <tr>
                  <th scope="col">닉네임</th>
                  <th scope="col">가입 방법</th>
                  <th scope="col">이메일</th>
                  <th scope="col">가입일</th>
                  <th scope="col">마지막 로그인</th>
                  <th scope="col">글 · 댓글 · 제보</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <MemberLine key={m.id} m={m} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </main>
  );
}

function VisitorStat({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>
        {value === undefined ? "-" : n(value)}
        <small>명</small>
      </dd>
    </div>
  );
}

function MemberLine({ m }: { m: MemberRow }) {
  const provider = m.provider
    .split(", ")
    .map((p) => PROVIDER_LABEL[p] ?? p)
    .join(" · ");
  return (
    <tr data-notice={m.role === "admin"}>
      <td className="cell-title">
        <span style={{ fontWeight: 600 }}>{m.displayName ?? "(닉네임 없음)"}</span>
        {m.role === "admin" && (
          <span className="badge badge--admin" style={{ marginLeft: ".4rem" }}>
            관리자
          </span>
        )}
      </td>
      <td className="meta">{provider}</td>
      <td className="meta">{m.email ?? "-"}</td>
      <td className="meta">{fmtDate(m.createdAt)}</td>
      <td className="meta">{fmtDateTime(m.lastSignInAt)}</td>
      <td className="meta">
        {n(m.posts)} · {n(m.comments)} · {n(m.reports)}
      </td>
    </tr>
  );
}
