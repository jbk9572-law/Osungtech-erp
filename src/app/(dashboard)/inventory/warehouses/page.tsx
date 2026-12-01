import { NewButton, ToolbarKey } from "@/components/erp/list-toolbar";
import { ListFilterBar } from "@/components/erp/list-filter-bar";
import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { GuardedLink } from "@/components/erp/guarded-link";
import { createClient } from "@/lib/supabase/server";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { ViewTabs } from "@/components/erp/view-tabs";
import { WarehouseListA, type WarehouseListRow } from "@/components/grid/warehouse-list-a";
import { TransferListA, type TransferListRow } from "@/components/grid/transfer-list-a";
import { deleteWarehouse } from "@/app/(dashboard)/inventory/warehouses/actions";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { getQuickDatePresets, getYearMonthButtons, defaultListRange } from "@/lib/date-presets";
import { buildBackHref } from "@/lib/list-return";
import { recentTransfersByWarehouse, summarizeWarehouseStock, type StockRow } from "@/lib/warehouse-overview";

type TransferQueryRow = {
  id: string;
  transfer_date: string;
  memo: string | null;
  from_warehouse_id: string;
  to_warehouse_id: string;
  from_warehouse: { name: string } | null;
  to_warehouse: { name: string } | null;
  profiles: { full_name: string | null } | null;
  stock_transfer_items: { quantity: number; products: { sku: string; name: string } | null }[];
};

const TRANSFER_SELECT =
  "id, transfer_date, memo, from_warehouse_id, to_warehouse_id, from_warehouse:warehouses!from_warehouse_id(name), to_warehouse:warehouses!to_warehouse_id(name), profiles!created_by(full_name), stock_transfer_items(quantity, products(sku, name))";

// 창고 — 한 화면에 [창고 목록 | 창고 이동 이력] 탭(A형 업무 목록 두 가지). 예전에 합쳐 달라고 한 요청은 한 화면·한 주소로 지키고,
// 한 번에 목록은 하나만 보여 오른쪽 상세 패널을 쓸 수 있게 한다(시안 2번, 사용자 확정).
export default async function WarehousesPage({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string; to?: string }> }) {
  const { tab, from, to } = await searchParams;
  const showTransfers = tab === "transfers";
  const { from: effectiveFrom, to: effectiveTo } = defaultListRange(from, to);
  const supabase = await createClient();

  const listHref = "/inventory/warehouses";
  const transfersHref = `/inventory/warehouses?tab=transfers&from=${effectiveFrom}&to=${effectiveTo}`;
  // 창고 이동 상세를 눌렀다가 닫으면 지금 이 조회기간 그대로 돌아와야 한다.
  const selfBack = buildBackHref(transfersHref);

  const [warehouses, stockRows, transfers] = await Promise.all([
    fetchAllRows<{ id: string; name: string; location: string | null; created_at: string }>((f, t) =>
      supabase.from("warehouses").select("id, name, location, created_at").order("created_at").order("id").range(f, t),
    ),
    showTransfers
      ? Promise.resolve<StockRow[]>([])
      : fetchAllRows<StockRow>((f, t) => supabase.from("inventory").select("product_id, warehouse_id, quantity").order("id").range(f, t)),
    // 이력 탭: 선택한 기간 / 목록 탭: 창고 패널의 "최근 이동"용으로 기간 없이 최근 100건
    fetchAllRows<TransferQueryRow>((f, t) => {
      let q = supabase.from("stock_transfers").select(TRANSFER_SELECT);
      if (showTransfers) q = q.gte("transfer_date", effectiveFrom).lte("transfer_date", effectiveTo);
      return q.order("transfer_date", { ascending: false }).order("id").range(f, showTransfers ? t : Math.min(t, 99));
    }),
  ]);

  const newTransferButton = (
    // check-new-button:ignore 보조 등록 버튼(새 창고가 기본)
    <GuardedLink href="/inventory/transfers/new" className="erp-btn">
      창고 이동 등록<ToolbarKey>F2</ToolbarKey>
    </GuardedLink>
  );
  const tabs = (
    <ViewTabs
      ariaLabel="창고 화면"
      active={showTransfers ? "transfers" : "list"}
      tabs={[
        { key: "list", label: "창고 목록", href: listHref, count: warehouses.length },
        { key: "transfers", label: "창고 이동 이력", href: transfersHref, ...(showTransfers ? { count: transfers.length } : {}) },
      ]}
    />
  );

  let body;
  if (showTransfers) {
    const rows: TransferListRow[] = transfers.map((t) => {
      const items = t.stock_transfer_items ?? [];
      return {
        id: t.id,
        date: t.transfer_date,
        fromName: t.from_warehouse?.name ?? "-",
        toName: t.to_warehouse?.name ?? "-",
        itemCount: items.length,
        qty: items.reduce((s, i) => s + Number(i.quantity), 0),
        who: t.profiles?.full_name ?? null,
        memo: t.memo,
        items: items.slice(0, 5).map((i) => ({ sku: i.products?.sku ?? "-", name: i.products?.name ?? "(삭제된 품목)", qty: Number(i.quantity) })),
      };
    });
    body = (
      <>
        <ListFilterBar
          formId="transfer-search-form"
          basePath="/inventory/warehouses"
          from={effectiveFrom}
          to={effectiveTo}
          presets={getQuickDatePresets()}
          monthButtons={getYearMonthButtons()}
          hidden={{ tab: "transfers" }}
          actions={
            <>
              <NewButton href="/inventory/transfers/new">창고 이동 등록</NewButton>
            </>
          }
          legacy={null}
          after={tabs}
        />
        <TransferListA rows={rows} backHref={selfBack} />
      </>
    );
  } else {
    const { byWarehouse, distinctItems, totalQty } = summarizeWarehouseStock(stockRows);
    const recent = recentTransfersByWarehouse(
      transfers.map((t) => ({
        id: t.id,
        date: t.transfer_date,
        fromId: t.from_warehouse_id,
        toId: t.to_warehouse_id,
        fromName: t.from_warehouse?.name ?? "-",
        toName: t.to_warehouse?.name ?? "-",
        qty: (t.stock_transfer_items ?? []).reduce((s, i) => s + Number(i.quantity), 0),
      })),
    );
    const rows: WarehouseListRow[] = warehouses.map((w) => ({
      id: w.id,
      name: w.name,
      location: w.location,
      items: byWarehouse.get(w.id)?.items ?? 0,
      qty: byWarehouse.get(w.id)?.qty ?? 0,
      recent: (recent.get(w.id) ?? []).map((t) => ({ id: t.id, date: t.date, fromName: t.fromName, toName: t.toName, qty: t.qty })),
    }));
    body = (
      <>
        {tabs}
        <WarehouseListA rows={rows} distinctItems={distinctItems} totalQty={totalQty} deleteAction={deleteWarehouse} />
      </>
    );
  }

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ F2: { href: "/inventory/transfers/new" }, Escape: { href: "/inventory" } }} />
      <ListPageHeader
        title="재고관리 > 창고"
        actionsInFilterBar={showTransfers}
        actions={
          showTransfers ? undefined : (
            <>
              <NewButton href="/inventory/warehouses/new">새 창고</NewButton>
              {newTransferButton}
            </>
          )
        }
      />
      <InventorySubTabs />
      <PageGuide>창고를 2개 이상 등록해야 창고 간 이동을 등록할 수 있습니다. 창고를 지우면 그 창고를 쓰는 재고/전표가 남아있는 한 삭제가 거부됩니다.</PageGuide>
      {body}
    </div>
  );
}
