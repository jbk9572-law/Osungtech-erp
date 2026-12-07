import { withPageTiming } from "@/lib/page-timing";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { NewSaleTypeSwitcher } from "@/components/new-sale-type-switcher";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { HideWhenVoucher } from "@/components/erp/voucher-chrome";
import { ListPageHeader } from "@/components/erp/page-header";
import { applyDuePriceSchedules } from "@/lib/price-schedule";
import { todayKstStr } from "@/lib/kst-date";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { loadFutureStock } from "@/lib/stock-timeline-data";
import { inventoryQuantityByWarehouse, resolveEffectiveInventory, sumInventoryQuantity } from "@/lib/inventory-quantity";
import { getGridColumnWidths } from "@/lib/grid-column-widths-actions";
import type { LocationOption } from "@/lib/location-stock-sync";
import { isPaperCalcEnabled } from "@/modules/paper-calc/public";
import { PageGuide } from "@/components/erp/page-guide";
import { logSlowSupabaseCall } from "@/lib/log-slow-supabase-call";
import { loadItemKinds } from "@/lib/item-kinds";

async function NewSalePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; warning?: string }>;
}) {
  const { saved, warning } = await searchParams;
  const supabase = await createClient();

  // 오늘 이미 도래한 단가 예약(거래처별)을 먼저 반영해서, 이 화면의 단가
  // 자동입력이 예약된 인상/인하가 있으면 그걸 바로 반영하게 한다.
  await logSlowSupabaseCall("sales/new.applyDuePriceSchedules", () => applyDuePriceSchedules(supabase));

  const [customers, products, warehouses, prices, { data: history }, locationStockRows, gridColWidths, paperCalcEnabled] = await Promise.all([
    logSlowSupabaseCall("sales/new.customers", () =>
      fetchAllRows<{ id: string; name: string; notes: string | null }>((from, to) =>
        supabase.from("customers").select("id, name, notes").order("name").range(from, to),
      ),
    ),
    logSlowSupabaseCall("sales/new.products", () =>
      fetchAllRows<{
        id: string;
        sku: string;
        name: string;
        spec: string | null;
        unit: string;
        price: number;
        base_package_qty: number | null;
        package_type: string | null;
        parent_product_id: string | null;
        inventory: { quantity: number; warehouse_id: string }[];
      }>((from, to) =>
        supabase
          .from("products")
          .select("id, sku, name, spec, unit, price, base_package_qty, package_type, parent_product_id, inventory(quantity, warehouse_id)")
          .order("name")
          .range(from, to),
      ),
    ),
    logSlowSupabaseCall("sales/new.warehouses", () =>
      fetchAllRows<{ id: string; name: string }>((from, to) =>
        supabase.from("warehouses").select("id, name").order("created_at", { ascending: true }).range(from, to),
      ),
    ),
    logSlowSupabaseCall("sales/new.prices", () =>
      fetchAllRows<{ customer_id: string; product_id: string; unit_price: number; notes: string | null }>(
        (from, to) =>
          supabase.from("customer_product_prices").select("customer_id, product_id, unit_price, notes").range(from, to).order("id", { ascending: true }),
      ),
    ),
    logSlowSupabaseCall("sales/new.history", () =>
      supabase
        .from("sales_order_items")
        .select(
          "product_id, unit_price, lot_number, sales_orders!inner(customer_id, order_date)",
        )
        .order("created_at", { ascending: false })
        .limit(1000),
    ),
    // 품목별 보관 위치 목록 — 2곳 이상인 품목만 저장 시 확인 모달에 쓰인다
    // (new-sale-form.tsx). 창고가 지금은 항상 1곳뿐이라 따로 필터링하지
    // 않는다.
    logSlowSupabaseCall("sales/new.locationStockRows", () =>
      fetchAllRows<{
        product_id: string;
        location_id: string;
        quantity: number;
        locations: { code: string; tier: number; position: number } | null;
      }>((from, to) =>
        supabase.from("inventory_locations").select("product_id, location_id, quantity, locations(code, tier, position)").range(from, to).order("id", { ascending: true }),
      ),
    ),
    logSlowSupabaseCall("sales/new.gridColWidths", () => getGridColumnWidths("erp-item-grid-columns")),
    logSlowSupabaseCall("sales/new.paperCalcEnabled", () => isPaperCalcEnabled(supabase)),
  ]);

  const productLocations: Record<string, LocationOption[]> = {};
  for (const row of locationStockRows) {
    if (!row.locations) continue;
    const list = productLocations[row.product_id] ?? [];
    list.push({
      locationId: row.location_id,
      code: row.locations.code,
      tier: row.locations.tier,
      position: row.locations.position,
      quantity: row.quantity,
    });
    productLocations[row.product_id] = list;
  }

  const priceHistory = (history ?? [])
    .filter((row): row is typeof row & { product_id: string } => row.product_id !== null)
    .map((row) => ({
      customerId: row.sales_orders.customer_id,
      productId: row.product_id,
      unitPrice: Number(row.unit_price),
      orderDate: row.sales_orders.order_date,
      lotNumber: row.lot_number,
    }));

  const itemKinds = await loadItemKinds(supabase);
  const effectiveInventory = resolveEffectiveInventory(products ?? []);
  const { futureStock, todayKst } = await loadFutureStock(supabase);

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/sales" } }} />
      <HideWhenVoucher><ListPageHeader title="새 판매 거래 등록" /></HideWhenVoucher>
      {saved && (
        <PageGuide tone="success">
          방금 등록한 거래가 저장되었습니다.{" "}
          <Link href={`/sales/${saved}`} className="underline">
            방금 건 보기
          </Link>{" "}
          — 이어서 다음 건을 등록하세요.
        </PageGuide>
      )}
      {saved && warning && (
        <PageGuide tone="warning">
          ⚠ 방금 거래는 정상 등록됐지만: {warning}
        </PageGuide>
      )}
      <NewSaleTypeSwitcher
        // "저장 후 계속 등록"은 모달 안에서 같은 경로로(쿼리만 바뀌어)
        // 소프트 이동하므로, key를 saved 값에 묶어 저장할 때마다 폼을
        // 강제로 새로 마운트한다 — 안 그러면 방금 입력했던 품목 줄이
        // 그대로 남아있는다(예전 전체 페이지 이동 방식은 항상 새
        // 컴포넌트였어서 자동으로 비워졌다).
        key={saved ?? "new"}
        customers={customers ?? []}
        products={(products ?? []).map((p) => ({
          ...p,
          stock: sumInventoryQuantity(effectiveInventory.get(p.id)),
        }))}
        stockByWarehouse={Object.fromEntries(
          (products ?? []).map((p) => [p.id, inventoryQuantityByWarehouse(effectiveInventory.get(p.id))]),
        )}
        futureStock={futureStock}
        todayKst={todayKst}
        warehouseId={warehouses[0]?.id ?? ""}
        warehouses={warehouses}
        prices={prices ?? []}
        history={priceHistory}
        productLocations={productLocations}
        itemKinds={itemKinds}
        today={todayKstStr()}
        initialColWidths={gridColWidths}
        paperCalcEnabled={paperCalcEnabled}
      />
    </div>
  );
}

export default withPageTiming("sales/new", NewSalePage);
