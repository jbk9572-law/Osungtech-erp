import { createClient } from "@/lib/supabase/server";
import { canViewPage } from "@/lib/department-page-access";
import { ViewTabs } from "@/components/erp/view-tabs";

// 거래처(출고처)·공급처·하청업체 화면 위 탭 줄 — [목록 | 잔액 현황]. 목록과 잔액 현황이 메뉴 두 개로 갈라져 헷갈린다는 지적으로 한 메뉴 안의 탭으로 묶었다(메뉴에는 목록만 보이고, 잔액 화면은 숨김 메뉴).
// 주소·권한·엑셀은 그대로라 잔액 화면은 자기 부서 권한(department-page-access)을 따로 확인한다 — 권한이 없는 쪽 탭은 아예 그리지 않는다.
export type PartyTabKind = "customer" | "supplier" | "subcontractor";

const TABS: Record<PartyTabKind, { list: { label: string; href: string }; balance: { label: string; href: string } }> = {
  customer: { list: { label: "출고처 목록", href: "/customers" }, balance: { label: "미수금현황", href: "/receivables" } },
  supplier: { list: { label: "공급처 목록", href: "/suppliers" }, balance: { label: "미지급금현황", href: "/payables" } },
  subcontractor: { list: { label: "하청업체 목록", href: "/subcontractors" }, balance: { label: "외주비정산", href: "/subcontractor-payables" } },
};

export async function PartyViewTabs({ kind, active }: { kind: PartyTabKind; active: "list" | "balance" }) {
  const cfg = TABS[kind];
  const supabase = await createClient();
  const [canList, canBalance] = await Promise.all([canViewPage(supabase, cfg.list.href), canViewPage(supabase, cfg.balance.href)]);
  if (!canList || !canBalance) return null;
  return (
    <ViewTabs
      ariaLabel="보기 전환"
      active={active}
      tabs={[
        { key: "list", label: cfg.list.label, href: cfg.list.href },
        { key: "balance", label: cfg.balance.label, href: cfg.balance.href },
      ]}
    />
  );
}
