"use client";

import { useEffect } from "react";
import { useThemeFeatures } from "@/lib/erp-theme-features";

// 모던 목록 표의 머리글 고정 — 스크롤은 페이지 하나뿐이고, 도구 줄(조회 박스) 바로 아래에 머리글이 떠서 따라온다. 화면마다 따로 연결하지 않고 표 박스에 data-sticky-list 만 붙인다.
//  · 표가 박스 안에 들어가면 CSS(th sticky)만으로 따라온다(erp-theme.css). 이 컴포넌트는 "붙어 있는 중"일 때 박스에 data-stuck 만 걸어 머리글 색·그림자를 바꾼다.
//  · 표가 박스보다 가로로 넓으면(옆 스크롤이 필요) 박스가 스크롤 칸이라 CSS 고정이 안 먹는다 — 이때는 머리글 복사본(.erp-float-head)을 도구 줄 아래에 띄우고 옆 스크롤과 맞춘다.
//    복사본의 클릭(정렬·전체 선택)은 원래 머리글의 같은 칸으로 넘긴다. 좁은 화면(모바일 카드 목록)에서는 동작하지 않는다.
// 목록 표가 아닌 곳(입력 폼·모달·상세 패널·접히는 구역·안내 막대 표) — 여기 안의 표는 머리글을 따로 고정하지 않는다.
// 목록은 "페이지 본문에 바로 놓인 표"만이다. 패널(aside)·이름 붙은 구역(section[aria-label] — 아래 상세 패널 등)·모달 안의 표는 자기 스크롤 칸이 따로 있어 여기서 고정하면 머릿글이 도구 줄 높이만큼 밀려 행 아래로 내려간다(상세 패널 품목 표에서 실제로 났다).
const NOT_LIST = 'form, .erp-detail, .erp-detail-side, .erp-detail-bottom, aside, section[aria-label], .erp-modal, [role="dialog"], .erp-attn, .erp-fold-section, .erp-grid-accordion-row, [data-no-sticky]';
// 표 박스가 최대 높이로 제한돼 안에서 스크롤하는 표(품목 표 등)도 목록이 아니다 — 머릿글은 그 박스 안에서 따로 고정된다.
const hasOwnScrollBox = (el: HTMLElement) => getComputedStyle(el).maxHeight !== "none";

export function StickyListHeads() {
  const { appChrome } = useThemeFeatures();
  useEffect(() => {
    if (!appChrome) return;
    const mq = window.matchMedia("(min-width: 769px)");
    const bound = new Map<HTMLElement, () => void>();

    // 이 페이지에서 위에 붙어 따라오는 도구 줄(조회 박스)의 높이 — 붙어 있지 않으면 0.
    const toolbarOf = (page: HTMLElement) => page.querySelector<HTMLElement>(".erp-listtoolbar");
    const stickOffsetOf = (page: HTMLElement) => {
      const tb = toolbarOf(page);
      return tb && getComputedStyle(tb).position === "sticky" ? Math.ceil(tb.getBoundingClientRect().height) : 0;
    };
    // 머릿글 복사본(position: fixed)이 뜰 화면 위치 — 도구 줄이 붙어 있으면 그 "실제 아랫줄"에 맞춘다.
    // 예전에는 페이지 윗선 + 도구 줄 높이로 계산해서, 페이지 안쪽 여백(--erp-page-pad 18px)만큼 도구 줄 뒤로 숨었다(도구 줄은 여백 아래에 붙는다).
    // 도구 줄이 없으면 페이지 윗선 + 안쪽 윗여백 — CSS(th sticky)가 붙는 자리와 같다.
    const stickTopOf = (page: HTMLElement) => {
      const tb = toolbarOf(page);
      if (tb && getComputedStyle(tb).position === "sticky") return Math.ceil(tb.getBoundingClientRect().bottom);
      return page.getBoundingClientRect().top + (parseFloat(getComputedStyle(page).paddingTop) || 0);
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
        page.style.setProperty("--erp-stick-top", `${stickOffsetOf(page)}px`);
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
      const tb = toolbarOf(page);
      if (tb) ro.observe(tb); // 도구 줄이 줄바꿈 등으로 높이가 바뀌면 머리글 위치도 다시 맞춘다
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
      document.querySelectorAll<HTMLElement>(".erp-page .erp-grid-wrap").forEach((w) => {
        if (bound.has(w)) return;
        if (w.closest(NOT_LIST) || hasOwnScrollBox(w) || !w.querySelector("table > thead th")) return;
        w.setAttribute("data-sticky-list", ""); // CSS 가 이 표시로 고정 규칙을 건다 — 화면이 직접 달 필요 없다
        bound.set(w, bind(w));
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
