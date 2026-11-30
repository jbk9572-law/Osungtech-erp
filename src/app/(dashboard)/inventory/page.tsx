import { ListFilterBar } from "@/components/erp/list-filter-bar";
import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { withPageTiming } from "@/lib/page-timing";
import Link from "next/link";
import { GuardedLink } from "@/components/erp/guarded-link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { InventoryAdjustForm } from "@/components/inventory-adjust-form";
import { ProductGridTable, type ProductGridRow } from "@/components/product-grid-table";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { getThemeFeatures } from "@/lib/erp-theme-config";
import { getTenantTheme } from "@/lib/tenant-theme";
import { loadInventoryAdjustData } from "@/lib/inventory-adjust-data";
import { matchesSearch } from "@/lib/search-match";
import { sumInventoryQuantity } from "@/lib/inventory-quantity";
import { DueFutureOrders, type DueOrderView } from "@/components/erp/due-future-orders";
import { filterDueFutureOrders } from "@/lib/due-future-orders";
import { selectInChunks } from "@/lib/fetch-all-rows";
import { sumPendingByProduct, type PendingTx } from "@/lib/pending-stock";
import { todayKstStr } from "@/lib/kst-date";

async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; asof?: string }>;
}) {
  const { q, asof: asofRaw } = await searchParams;
  // 기준일(YYYY-MM-DD) — 형식이 틀리면 무시하고 오늘 기준으로 본다.
  const asof = asofRaw && /^\d{4}-\d{2}-\d{2}$/.test(asofRaw) ? asofRaw : undefined;
  const supabase = await createClient();
  // 재고 조정 폼(위쪽)에 필요한 건 전체 품목 목록 + 현재 재고 수량뿐이라,
  // 카테고리/공급처까지 조인하는 아래 그리드용 무거운 쿼리를 기다리지
  // 않고 먼저 렌더링할 수 있게 따로 가져온다. 그리드 자체는 그 무거운
  // 쿼리가 끝나는 대로 Suspense로 뒤이어 스트리밍된다.
  const listFrameV2 = getThemeFeatures(await getTenantTheme(supabase)).listFrameV2;
  // 새 틀(모던 2)에서는 입력칸을 목록 위에 두지 않고 [재고 조정] 버튼으로 모달을 연다 — 그때는 폼 데이터가 필요 없다.
  const { pickerProducts, stockLevels, warehouses } = listFrameV2
    ? { pickerProducts: [], stockLevels: [], warehouses: [] }
    : await loadInventoryAdjustData(supabase);

  return (
    <div>
      <ListPageHeader
        title="재고관리 > 재고현황"
        actions={
          <>
            {listFrameV2 && (
              <GuardedLink href="/inventory/adjust" className="erp-btn erp-btn-primary">
                재고 조정
              </GuardedLink>
            )}
            <Link href="/inventory/lot-lookup" className="erp-btn">
              품목·관리번호 통합조회
            </Link>
            <Link href="/inventory/reorder-suggestions" className="erp-btn">
              재고 부족 자동 발주 제안
            </Link>
            <Link href="/inventory/count" className="erp-btn erp-btn-primary">
              재고 실사
            </Link>
          </>
        }
      />
      <InventorySubTabs />
      <PageGuide>
        재고 수량은 매입(입고) · 매출(출고) · 재고 조정 내역의 합으로 자동 계산됩니다. 직접 수량을
        바꿀 수는 없고, 기초재고를 등록할 때는 아래 재고 조정을, 전체 품목을 한 번에 실사해 맞출
        때는 우측 상단 &quot;재고 실사&quot;를 사용하세요.
      </PageGuide>

      <form method="get" className="erp-search-row erp-u-mb-12">
        {q && <input type="hidden" name="q" value={q} />}
        <div className="erp-field">
          <label htmlFor="asof-date">기준일 재고 (그날까지의 입출고로 계산)</label>
          <input id="asof-date" type="date" name="asof" autoComplete="off" defaultValue={asof ?? ""} className="erp-input" />
        </div>
        <button type="submit" className="erp-btn erp-btn-primary">
          조회
        </button>
        {asof && (
          <Link href={q ? `/inventory?q=${encodeURIComponent(q)}` : "/inventory"} className="erp-btn">
            오늘 기준으로
          </Link>
        )}
      </form>

      {!listFrameV2 && (
        <div className="erp-u-mb-12">
          <InventoryAdjustForm products={pickerProducts} warehouseId={warehouses[0]?.id ?? ""} warehouses={warehouses} stockLevels={stockLevels} />
        </div>
      )}

      <ListFilterBar
        formId="inventory-search-form"
        basePath="/inventory"
        q={q}
        searchPlaceholder="상품명, SKU, 규격, 카테고리, 공급처 검색…"
        legacy={
      <form method="get" className="erp-search-row">
        <div className="erp-field">
          <label htmlFor="search-q">품목 / 규격 검색</label>
          <input
            id="search-q"
            type="text"
            name="q"
            autoComplete="off"
            defaultValue={q ?? ""}
            placeholder="상품명, SKU, 규격, 카테고리, 공급처"
            className="erp-input erp-u-w-full"
          />
        </div>
        <button type="submit" className="erp-btn erp-btn-primary">
          조회
        </button>
        {q && (
          <Link href="/inventory" className="erp-btn">
            초기화
          </Link>
        )}
      </form>
        }
      />

      <Suspense fallback={null}>
        <DueOrdersSection />
      </Suspense>

      <Suspense fallback={<div className="erp-loading-panel"><div className="erp-loading-gauge" aria-hidden />품목 불러오는 중...</div>}>
        <InventoryGrid q={q} asof={asof} />
      </Suspense>
    </div>
  );
}

// 미리 입력해 둔(입력한 날보다 전표 날짜가 뒤인) 전표가 날짜에 도달했는데 아직 확인하지 않은 것 — 최근 45일만 본다.
async function DueOrdersSection() {
  const supabase = await createClient();
  const today = todayKstStr();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 45 * 86400000).toISOString().slice(0, 10);
  const [sales, purchases] = await Promise.all([
    supabase
      .from("sales_orders")
      .select("id, order_date, created_at, doc_no, customers(name)")
      .gte("order_date", since)
      .lte("order_date", today)
      .order("order_date", { ascending: false })
      .limit(300),
    supabase
      .from("purchase_orders")
      .select("id, purchase_date, created_at, doc_no, suppliers(name)")
      .gte("purchase_date", since)
      .lte("purchase_date", today)
      .order("purchase_date", { ascending: false })
      .limit(300),
  ]);
  if (sales.error || purchases.error) return null; // 보조 안내라 실패해도 재고현황 본 화면은 그대로 보여 준다
  type Cand = DueOrderView & { createdAt: string };
  const cands: Cand[] = [
    ...(sales.data ?? []).map((o) => ({ kind: "sale" as const, id: o.id, orderDate: o.order_date, createdAt: o.created_at, partyName: o.customers?.name ?? "-", docNo: o.doc_no != null ? String(o.doc_no) : null })),
    ...(purchases.data ?? []).map((o) => ({ kind: "purchase" as const, id: o.id, orderDate: o.purchase_date, createdAt: o.created_at, partyName: o.suppliers?.name ?? "-", docNo: o.doc_no != null ? String(o.doc_no) : null })),
  ];
  const due = filterDueFutureOrders(cands, today);
  if (due.length === 0) return null;
  const { data: checked, error: checkError } = await selectInChunks<{ order_kind: string; order_id: string }, string>(due.map((d) => d.id), (chunk) =>
    supabase.from("future_order_checks").select("order_kind, order_id").in("order_id", chunk),
  );
  if (checkError) return null;
  const checkedKeys = new Set(checked.map((c) => `${c.order_kind}:${c.order_id}`));
  const items = due.filter((d) => !checkedKeys.has(`${d.kind}:${d.id}`)).map(({ createdAt: _c, ...rest }) => rest);
  return <DueFutureOrders items={items} />;
}

// 카테고리/공급처 조인 + 재고 배열까지 붙는, 이 화면에서 제일 무거운
// 쿼리는 이 컴포넌트 안에 가둬서 위쪽(재고 조정 폼)이 이걸 기다리지
// 않고 먼저 뜨게 한다.
async function InventoryGrid({ q, asof }: { q?: string; asof?: string }) {
  const supabase = await createClient();
  // 매입/매출/조정이 한 번도 없어 inventory 행이 아예 없는 상품도 수량 0으로
  // 표시하기 위해 products를 기준으로 재고를 왼쪽 조인한다.
  const products = await fetchAllRows<{
    id: string;
    sku: string;
    name: string;
    spec: string | null;
    unit: string;
    reorder_point: number | null;
    base_package_qty: number | null;
    package_type: string | null;
    cost: number;
    price: number;
    categories: { name: string } | null;
    suppliers: { name: string } | null;
    inventory: { quantity: number; warehouse_id: string }[];
  }>((from, to) =>
    supabase
      .from("products")
      .select(
        "id, sku, name, spec, unit, reorder_point, base_package_qty, package_type, cost, price, categories(name), suppliers(name), inventory(quantity, warehouse_id)"
      )
      .order("name")
      .range(from, to),
  );

  // 전표 날짜가 오늘(KST) 뒤인 입출고 기록(미래 날짜 전표) — "예정 입고/출고"로 따로 보여 준다. 기록이 없으면 빈 목록이다.
  // 기준일을 골랐으면 그날까지의 입출고 합으로 수량을 대신하고(읽기 전용 조회), 예정 입출고 표시는 숨긴다.
  let asofByProduct: Map<string, number> | null = null;
  if (asof) {
    const { data: asofRows, error: asofError } = await supabase.rpc("get_stock_as_of", { p_date: asof });
    if (asofError) throw new Error(`기준일 재고를 불러오지 못했습니다: ${asofError.message}`);
    asofByProduct = new Map((asofRows ?? []).map((r: { product_id: string; quantity: number }) => [r.product_id, Number(r.quantity)]));
  }
  const { data: pendingTx, error: pendingError } = await supabase
    .from("inventory_transactions")
    .select("product_id, type, quantity")
    .gt("transaction_date", todayKstStr())
    .limit(5000);
  if (pendingError) throw new Error(`예정 재고를 불러오지 못했습니다: ${pendingError.message}`);
  const pendingByProduct = sumPendingByProduct((pendingTx ?? []) as PendingTx[]);

  const allStockRows: ProductGridRow[] = products.map((p) => ({
    id: p.id,
    sku: p.sku,
    name: p.name,
    spec: p.spec,
    unit: p.unit,
    basePackageQty: p.base_package_qty,
    packageType: p.package_type,
    categoryName: p.categories?.name ?? null,
    supplierName: p.suppliers?.name ?? null,
    cost: p.cost,
    price: p.price,
    reorderPoint: p.reorder_point,
    // 창고가 여러 개면 [0]은 조회 순서에 따라 임의의 창고 하나만 골라와
    // 화면마다 다른 값이 보일 수 있었다 — 전체(모든 창고 합계)로 보여준다.
    quantity: asofByProduct ? (asofByProduct.get(p.id) ?? 0) : sumInventoryQuantity(p.inventory),
    pending: asofByProduct ? undefined : pendingByProduct.get(p.id),
  }));

  const keyword = q?.trim().toLowerCase();
  const stockRows = keyword
    ? allStockRows.filter((row) =>
        matchesSearch(keyword, row.name, row.sku, row.spec, row.categoryName, row.supplierName),
      )
    : allStockRows;

  return (
    <>
      {asof && <PageGuide tone="warning">{asof} 기준 재고입니다(그날까지의 입출고 합, 조회용). 지금 재고는 [오늘 기준으로]를 누르세요.</PageGuide>}
      <ProductGridTable rows={stockRows} mode="inventory" keyword={keyword} />
    </>
  );
}

export default withPageTiming("inventory", InventoryPage);
