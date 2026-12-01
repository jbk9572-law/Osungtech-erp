import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { ListFilterBar } from "@/components/erp/list-filter-bar";
import { GuardedLink } from "@/components/erp/guarded-link";
import { createClient } from "@/lib/supabase/server";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { ViewTabs } from "@/components/erp/view-tabs";
import { LoanListA, type LoanListRow } from "@/components/grid/loan-list-a";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { formatNumber } from "@/lib/format-number";
import { todayKstStr } from "@/lib/kst-date";
import { getQuickDatePresets, getYearMonthButtons, defaultListRange } from "@/lib/date-presets";

type LoanRow = {
  id: string;
  loan_date: string;
  due_date: string | null;
  status: "open" | "returned" | "cancelled";
  memo: string | null;
  created_by: string | null;
  customers: { name: string } | null;
  warehouses: { name: string } | null;
  stock_loan_items: { id: string; quantity: number; returned_quantity: number; products: { name: string; spec: string | null; unit: string } | null }[];
};

const STATUS_BADGE = {
  open: { tone: "info", label: "반출 중" },
  returned: { tone: "ok", label: "반납 완료" },
  cancelled: { tone: "muted", label: "취소" },
} as const;

// 일시반출 현황 — 빌려줬다가 돌려받는 거래의 장부. 기본은 "반출 중"(아직 안 돌아온 것, 기간 무관 — 오래된 건이 목록에서 사라지면 안 된다),
// "전체 이력"은 반출일 기준 조회기간으로 본다. 반납·취소는 이 화면에서 처리한다(등록은 매출 전표 등록 화면의 "일시반출" 탭).
export default async function StockLoansPage({ searchParams }: { searchParams: Promise<{ view?: string; from?: string; to?: string }> }) {
  const { view, from, to } = await searchParams;
  const history = view === "all";
  const { from: effectiveFrom, to: effectiveTo } = defaultListRange(from, to);
  const today = todayKstStr();
  const supabase = await createClient();

  const loans = await fetchAllRows<LoanRow>((f, t) => {
    let q = supabase
      .from("stock_loans")
      .select(
        "id, loan_date, due_date, status, memo, created_by, customers(name), warehouses(name), stock_loan_items(id, quantity, returned_quantity, products(name, spec, unit))",
      );
    q = history ? q.gte("loan_date", effectiveFrom).lte("loan_date", effectiveTo) : q.eq("status", "open");
    return q.order("loan_date", { ascending: false }).order("created_at", { ascending: false }).range(f, t);
  });

  const rows: LoanListRow[] = loans.map((loan) => ({
    id: loan.id,
    loanDate: loan.loan_date,
    dueDate: loan.due_date,
    status: loan.status,
    overdue: loan.status === "open" && !!loan.due_date && loan.due_date < today,
    customerName: loan.customers?.name ?? null,
    memo: loan.memo,
    outstanding: loan.stock_loan_items.reduce((s, i) => s + (Number(i.quantity) - Number(i.returned_quantity)), 0),
    itemsText: loan.stock_loan_items.map((i) => `${i.products?.name ?? "품목"}${i.products?.spec ? ` (${i.products.spec})` : ""} ${formatNumber(Number(i.quantity))}${i.products?.unit ?? ""}`).join(", "),
    items: loan.stock_loan_items.map((i) => ({ id: i.id, name: i.products?.name ?? "품목", unit: i.products?.unit ?? "", quantity: Number(i.quantity), returned: Number(i.returned_quantity) })),
  }));
  const tabs = (
    <ViewTabs
      ariaLabel="반출 보기"
      active={history ? "all" : "open"}
      tabs={[
        { key: "open", label: "반출 중", href: "/inventory/loans" },
        { key: "all", label: "전체 이력", href: "/inventory/loans?view=all" },
      ]}
    />
  );

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ F2: { href: "/sales/new" }, Escape: { href: "/inventory" } }} />
      <ListPageHeader title="재고관리 > 일시반출 현황" />
      <InventorySubTabs />
      <PageGuide>
        거래처에 물건을 잠시 빌려줬다가 돌려받는 거래입니다. 반출하면 재고가 바로 빠지고, 반납 처리하면 재고가 돌아옵니다. 매출·미수금·세금계산서에는 잡히지 않습니다.
        새 반출은 <GuardedLink href="/sales/new" className="underline">매출 전표 등록</GuardedLink>의 &quot;일시반출&quot; 탭에서 등록하세요.
      </PageGuide>

      {history ? (
        <ListFilterBar
          formId="loans-search-form"
          basePath="/inventory/loans"
          from={effectiveFrom}
          to={effectiveTo}
          presets={getQuickDatePresets()}
          monthButtons={getYearMonthButtons()}
          hidden={{ view: "all" }}
          legacy={null}
          after={tabs}
        />
      ) : (
        tabs
      )}
      <LoanListA rows={rows} history={history} />
    </div>
  );
}
