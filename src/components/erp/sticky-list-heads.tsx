"use client";

import { useEffect } from "react";
import { useThemeFeatures } from "@/lib/erp-theme-features";

// 모던 목록 표의 머리글 고정 — 스크롤은 페이지 하나뿐이고, 도구 줄(조회 박스) 바로 아래에 머리글이 떠서 따라온다. 화면마다 따로 연결하지 않고 표 박스에 data-sticky-list 만 붙인다.
//  · 표가 박스 안에 들어가면 CSS(th sticky)만으로 따라온다(erp-theme.css). 이 컴포넌트는 "붙어 있는 중"일 때 박스에 data-stuck 만 걸어 머리글 색·그림자를 바꾼다.
//  · 표가 박스보다 가로로 넓으면(옆 스크롤이 필요) 박스가 스크롤 칸이라 CSS 고정이 안 먹는다 — 이때는 머리글 복사본(.erp-float-head)을 도구 줄 아래에 띄우고 옆 스크롤과 맞춘다.
//    복사본의 클릭(정렬·전체 선택)은 원래 머리글의 같은 칸으로 넘긴다. 좁은 화면(모바일 카드 목록)에서는 동작하지 않는다.
export function StickyListHeads() {
  const { appChrome } = useThemeFeatures();
  useEffect(() => {
    if (!appChrome) return;
    const mq = window.matchMedia("(min-width: 769px)");
    const bound = new Map<HTMLElement, () => void>();

    const stickTopOf = (page: HTMLElement) => {
      const v = parseFloat(document.documentElement.style.getPropertyValue("--erp-detail-side-top"));
      return page.getBoundingClientRect().top + (Number.isFinite(v) ? Math.max(0, v - 12) : 0);
    };

    const bind = (wrap: HTMLElement) => {
      const page = wrap.closest<HTMLElement>(".erp-page");
      if (!page) return () => {};
      let float: HTMLDivElement | null = null;
      let floatKey = "";

      const ensureFloat = (table: HTMLTableElement, thead: HTMLTableSectionElement) => {
        const origCells = Array.from(thead.querySelectorAll("tr:not(.erp-grid-group-row) th"));
        const key = `${thead.innerHTML.length}|${origCells.map((c) => Math.round(c.getBoundingClientRect().width)).join(",")}`;
        if (float && key === floatKey) return float;
        float?.remove();
        float = document.createElement("div");
        float.className = "erp-float-head erp-grid-wrap";
        const t = document.createElement("table");
        t.className = table.className;
        t.style.width = `${table.offsetWidth}px`;
        t.style.tableLayout = "fixed";
        const clone = thead.cloneNode(true) as HTMLTableSectionElement;
        clone.querySelectorAll(".erp-grid-group-row").forEach((r) => r.remove()); // 묶음 줄은 따라오지 않는다
        const cloneCells = Array.from(clone.querySelectorAll("th"));
        cloneCells.forEach((c, i) => {
          const o = origCells[i];
          if (!o) return;
          c.style.boxSizing = "border-box";
          c.style.width = `${o.getBoundingClientRect().width}px`;
          c.style.minWidth = c.style.width;
        });
        t.appendChild(clone);
        float.appendChild(t);
        float.addEventListener("click", (e) => {
          const th = (e.target as HTMLElement).closest("th");
          if (!th) return;
          const i = cloneCells.indexOf(th);
          const o = origCells[i];
          if (!o) return;
          const inner = (e.target as HTMLElement).closest("button, input, a");
          const idx = inner ? Array.from(th.querySelectorAll(inner.tagName.toLowerCase())).indexOf(inner as Element) : -1;
          const origInner = idx >= 0 ? o.querySelectorAll(inner!.tagName.toLowerCase())[idx] : null;
          (origInner as HTMLElement | null)?.click();
        });
        document.body.appendChild(float);
        floatKey = key;
        return float;
      };

      const update = () => {
        const table = wrap.querySelector("table");
        const thead = table?.querySelector("thead");
        if (!table || !thead || !mq.matches) {
          delete wrap.dataset.hscroll;
          delete wrap.dataset.stuck;
          if (float) float.style.display = "none";
          return;
        }
        const wide = table.offsetWidth > wrap.clientWidth + 1;
        if (wide) wrap.dataset.hscroll = "true";
        else delete wrap.dataset.hscroll;
        const top = stickTopOf(page);
        const headTop = thead.getBoundingClientRect().top;
        const tableBottom = table.getBoundingClientRect().bottom;
        const stuck = wide ? headTop < top - 0.5 && tableBottom > top + thead.offsetHeight : headTop <= top + 0.5 && tableBottom > top + thead.offsetHeight;
        if (stuck) wrap.dataset.stuck = "true";
        else delete wrap.dataset.stuck;
        if (!(wide && stuck)) {
          if (float) float.style.display = "none";
          return;
        }
        const f = ensureFloat(table, thead);
        const r = wrap.getBoundingClientRect();
        f.style.display = "block";
        f.style.top = `${top}px`;
        f.style.left = `${r.left}px`;
        f.style.width = `${wrap.clientWidth}px`;
        const inner = f.firstElementChild as HTMLElement;
        inner.style.transform = `translateX(${-wrap.scrollLeft}px)`;
        // 왼쪽에 붙어 있던 칸(번호·SKU 등)은 옆으로 밀려도 제자리에 있게 되돌려 놓는다.
        const origCells = Array.from(thead.querySelectorAll<HTMLElement>("tr:not(.erp-grid-group-row) th"));
        Array.from(inner.querySelectorAll<HTMLElement>("th")).forEach((c, i) => {
          const o = origCells[i];
          c.style.transform = o && o.style.position === "sticky" ? `translateX(${wrap.scrollLeft}px)` : "";
        });
      };

      let raf = 0;
      const schedule = () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(update);
      };
      page.addEventListener("scroll", schedule, { passive: true });
      wrap.addEventListener("scroll", schedule, { passive: true });
      window.addEventListener("resize", schedule);
      const ro = new ResizeObserver(schedule);
      ro.observe(wrap);
      update();
      return () => {
        cancelAnimationFrame(raf);
        page.removeEventListener("scroll", schedule);
        wrap.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        ro.disconnect();
        float?.remove();
        delete wrap.dataset.hscroll;
        delete wrap.dataset.stuck;
      };
    };

    const scan = () => {
      document.querySelectorAll<HTMLElement>(".erp-page [data-sticky-list]").forEach((w) => {
        if (!bound.has(w)) bound.set(w, bind(w));
      });
      for (const [w, off] of bound) {
        if (!w.isConnected) {
          off();
          bound.delete(w);
        }
      }
    };
    let scanRaf = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(scanRaf);
      scanRaf = requestAnimationFrame(() => {
        scan();
        bound.forEach((_, w) => w.dispatchEvent(new Event("scroll")));
      });
    });
    scan();
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    const onMq = () => bound.forEach((_, w) => w.dispatchEvent(new Event("scroll")));
    mq.addEventListener("change", onMq);
    return () => {
      cancelAnimationFrame(scanRaf);
      mo.disconnect();
      mq.removeEventListener("change", onMq);
      for (const off of bound.values()) off();
      bound.clear();
    };
  }, [appChrome]);
  return null;
}
