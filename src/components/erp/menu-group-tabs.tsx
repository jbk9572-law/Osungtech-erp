"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ViewTabs } from "@/components/erp/view-tabs";
import { menuTabsFor } from "@/lib/erp-menu";
import { startRouteProgress } from "@/lib/route-progress";

// 탭 줄을 가진 메뉴 묶음(erp-menu.ts 의 tabbed: true — 지금은 재고관리)의 화면 위 탭. 대시보드 공용 틀이 한 번만 그리므로 화면마다 넣지 않는다 —
// 그래서 어느 화면으로 이동해도 탭이 사라지지 않고, 트리 메뉴와 이름·순서가 항상 같다(둘 다 메뉴 정의 한 곳에서 나온다).
// 첫째 줄: 묶음의 보이는 항목 전부. 둘째 줄: 같은 묶음 화면이 있는 항목(재고 실사 · 재고 정리)에서만.
export function MenuGroupTabs() {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const tabs = menuTabsFor(pathname);
  const shown = !!tabs;
  // 좁은 화면에서는 탭 줄이 옆으로 밀리는 한 줄이라, 켜진 탭이 가장자리에 잘려 보이지 않게 화면 가운데로 가져온다(가로로만 — 페이지는 움직이지 않는다).
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>(".erp-subtab.active")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [pathname, shown]);
  if (!tabs) return null;
  return (
    <>
      <nav ref={navRef} className="erp-subtabs erp-subtabs-scroll" aria-label="화면 묶음">
        {tabs.top.map((t) => (
          <Link key={t.href} href={t.href} className={`erp-subtab${t.active ? " active" : ""}`} aria-current={t.active ? "page" : undefined} onClick={() => !t.active && startRouteProgress()}>
            {t.label}
          </Link>
        ))}
      </nav>
      {tabs.sub && <ViewTabs className="erp-subtabs-sub erp-subtabs-scroll" ariaLabel="세부 화면" active={tabs.sub.find((t) => t.active)?.href ?? ""} tabs={tabs.sub.map((t) => ({ key: t.href, label: t.label, href: t.href }))} />}
    </>
  );
}
