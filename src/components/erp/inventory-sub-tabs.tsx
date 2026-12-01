"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useThemeFeatures } from "@/lib/erp-theme-features";
import { activeMenuHref } from "@/lib/erp-menu";
import { startRouteProgress } from "@/lib/route-progress";

// 재고관리 안의 화면들(현황·일시반출·실사·창고)을 사이드 메뉴에서 따로 찾아 들어가지 않고
// 같은 틀 안에서 탭으로 오가게 하는 줄(모던 새 틀 전용). 주소는 그대로라 기존 링크·권한·즐겨찾기가 유지된다.
const TABS = [
  { label: "재고현황", href: "/inventory" },
  { label: "일시반출", href: "/inventory/loans" },
  { label: "재고 실사", href: "/inventory/count" },
  { label: "데이터 점검", href: "/inventory/data-check" },
  { label: "창고", href: "/inventory/warehouses" },
] as const;

export function InventorySubTabs() {
  const { listFrameV2 } = useThemeFeatures();
  const pathname = usePathname();
  if (!listFrameV2) return null;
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
