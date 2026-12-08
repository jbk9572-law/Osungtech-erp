"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeMenuHref, menuGroupTabs } from "@/lib/erp-menu";
import { startRouteProgress } from "@/lib/route-progress";

// 재고관리 안의 화면들을 사이드 메뉴에서 따로 찾아 들어가지 않고 같은 틀 안에서 탭으로 오가게 하는 줄(모던 새 틀 전용).
// 탭 목록은 트리 메뉴의 "재고관리" 묶음(erp-menu.ts)에서 그대로 뽑는다 — 이름·순서가 트리와 항상 같다(따로 적어 두면 어긋난다는 지적).
const TABS = menuGroupTabs("재고관리");

export function InventorySubTabs() {
  const pathname = usePathname();
  // 켜 둘 탭은 하나 — 트리 메뉴와 같은 규칙(activeMenuHref)으로 현재 화면을 정하고, 탭 중 주소가 가장 길게 맞는 것을 켠다.
  // 그래서 숨김 화면(창고 이동 상세 → 창고, 통합조회·QR 라벨 → 재고현황)에서도 탭이 하나 켜져 있다.
  const current = activeMenuHref(pathname) ?? pathname;
  const activeTab = TABS.filter((t) => current === t.href || current.startsWith(`${t.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <nav className="erp-subtabs" aria-label="재고관리 화면">
      {TABS.map((t) => {
        const active = activeTab?.href === t.href;
        return (
          <Link key={t.href} href={t.href} className={`erp-subtab${active ? " active" : ""}`} aria-current={active ? "page" : undefined} onClick={() => !active && startRouteProgress()}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
