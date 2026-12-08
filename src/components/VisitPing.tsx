"use client";

import { useEffect } from "react";

const KEY = "peopengdan:lastPing";
/** 같은 브라우저는 30분에 한 번만 알린다(새로고침·페이지 이동마다 세지 않게). */
const EVERY_MS = 30 * 60 * 1000;

/** 방문자 수 집계용 신호. 화면에는 아무것도 그리지 않는다. 받는 쪽은 /api/visit. */
export function VisitPing() {
  useEffect(() => {
    try {
      const last = Number(window.localStorage.getItem(KEY) ?? 0);
      if (Date.now() - last < EVERY_MS) return;
      window.localStorage.setItem(KEY, String(Date.now()));
    } catch {
      // 저장소를 못 쓰는 환경(시크릿 모드 등)에서는 페이지를 열 때마다 보낸다.
    }
    const sent = typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/visit");
    if (!sent) fetch("/api/visit", { method: "POST", keepalive: true }).catch(() => {});
  }, []);
  return null;
}
