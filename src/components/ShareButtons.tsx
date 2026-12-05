"use client";

import { useEffect, useState } from "react";

/** 영상 페이지의 링크 복사·공유 버튼. 공유는 지원하는 기기(주로 휴대폰)에서만 보인다. */
export function ShareButtons({ title, path }: { title: string; path: string }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);

  const url = () => window.location.origin + path;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url());
      setCopied(true);
    } catch {
      window.prompt("이 주소를 복사하세요", url());
    }
  }

  async function share() {
    try {
      await navigator.share({ title, url: url() });
    } catch {
      // 공유 창을 닫은 경우
    }
  }

  return (
    <>
      <button className="btn btn--ghost" onClick={copy}>
        {copied ? "복사됨" : "링크 복사"}
      </button>
      {canShare && (
        <button className="btn btn--ghost" onClick={share}>
          공유
        </button>
      )}
    </>
  );
}
