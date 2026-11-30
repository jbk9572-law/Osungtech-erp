"use client";

import { useEffect } from "react";
import { useThemeFeatures } from "@/lib/erp-theme-features";

// 모던 목록 표의 머리글 고정 — 표 박스([data-sticky-list])의 높이를 "화면에 남은 높이"로 제한해서 표가 박스 안에서 스크롤되게 한다.
// 그러면 머리글(th sticky top:0)이 도구 줄 바로 아래에 붙어 따라온다(예전엔 박스가 세로로 스크롤되지 않아 페이지를 내리면 머리글이 같이 올라갔다).
// 표 안을 스크롤하면 요약 줄(합계·수량 합계·행 색, [data-list-summary])은 접고 맨 위로 올리면 다시 보인다(CSS는 erp-theme.css의 data-list-compact).
// 화면마다 따로 연결하지 않는다 — 표 박스에 data-sticky-list 만 붙이면 된다. 좁은 화면(모바일 카드 목록)에서는 동작하지 않는다.
const COMPACT_ON_AT = 8; // 표를 이만큼(px) 스크롤하면 요약 줄을 접는다. 접은 뒤에는 맨 위(0)로 돌아와야 다시 보인다(깜빡임 방지).

export function StickyListHeads() {
  const { appChrome } = useThemeFeatures();
  useEffect(() => {
    if (!appChrome) return;
    const mq = window.matchMedia("(min-width: 769px)");
    const bound = new Map<HTMLElement, () => void>();

    const bind = (wrap: HTMLElement) => {
      const page = wrap.closest<HTMLElement>(".erp-page");
      if (!page) return;
      const fit = () => {
        if (!mq.matches) {
          wrap.style.maxHeight = "";
          return;
        }
        const offset = wrap.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
        const padBottom = parseFloat(getComputedStyle(page).paddingBottom) || 0;
        wrap.style.maxHeight = `${Math.max(240, Math.floor(page.clientHeight - offset - padBottom))}px`;
      };
      const onScroll = () => {
        const on = page.dataset.listCompact === "true";
        const next = mq.matches && (on ? wrap.scrollTop > 0 : wrap.scrollTop > COMPACT_ON_AT);
        if (next === on) return;
        if (next) page.dataset.listCompact = "true";
        else delete page.dataset.listCompact;
        requestAnimationFrame(fit); // 요약 줄이 접히면 표 박스 위치가 올라가므로 높이를 다시 맞춘다
      };
      const ro = new ResizeObserver(fit);
      ro.observe(page);
      wrap.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", fit);
      fit();
      bound.set(wrap, () => {
        ro.disconnect();
        wrap.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", fit);
        wrap.style.maxHeight = "";
        delete page.dataset.listCompact;
      });
    };

    const scan = () => {
      document.querySelectorAll<HTMLElement>(".erp-page [data-sticky-list]").forEach((w) => {
        if (!bound.has(w)) bind(w);
      });
      for (const [w, off] of bound) {
        if (!w.isConnected) {
          off();
          bound.delete(w);
        }
      }
    };
    scan();
    const mo = new MutationObserver(() => scan());
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      for (const off of bound.values()) off();
      bound.clear();
    };
  }, [appChrome]);
  return null;
}
