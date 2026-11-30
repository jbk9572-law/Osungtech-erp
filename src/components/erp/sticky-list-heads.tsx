"use client";

import { useEffect } from "react";
import { useThemeFeatures } from "@/lib/erp-theme-features";

// 모던 목록 표의 머리글 고정 — 스크롤은 페이지 하나뿐이다. 표 박스([data-sticky-list])를 스크롤 칸으로 만들지 않고(overflow: visible),
// 머리글(th sticky top:0)이 페이지(.erp-page) 스크롤을 따라 도구 줄 바로 아래에 떠서 따라온다(CSS는 erp-theme.css의 data-sticky-list).
// 단, 표가 박스보다 가로로 넓어 옆으로 스크롤해야 하는 경우에는 박스가 가로 스크롤 칸이어야 하므로(그러면 세로 고정이 안 먹는다) 그 박스에만 data-hscroll 을 걸어 기존처럼 둔다.
// 화면마다 따로 연결하지 않는다 — 표 박스에 data-sticky-list 만 붙이면 된다. 좁은 화면(모바일 카드 목록)에서는 동작하지 않는다.
export function StickyListHeads() {
  const { appChrome } = useThemeFeatures();
  useEffect(() => {
    if (!appChrome) return;
    const mq = window.matchMedia("(min-width: 769px)");
    const measure = () => {
      document.querySelectorAll<HTMLElement>(".erp-page [data-sticky-list]").forEach((wrap) => {
        const table = wrap.querySelector("table");
        const wide = !!table && mq.matches && table.offsetWidth > wrap.clientWidth + 1;
        if (wide) wrap.dataset.hscroll = "true";
        else delete wrap.dataset.hscroll;
      });
    };
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    measure();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [appChrome]);
  return null;
}
