import { ListPageHeader } from "@/components/erp/page-header";
import { attachFormulaRows } from "@/lib/item-formulas";
import { loadInputFormulas } from "@/lib/input-formulas-server";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { NewSaleForm } from "@/components/new-sale-form";
import { PaperCalcNavLink } from "@/modules/paper-calc/ui";
import { updateSale } from "@/app/(dashboard)/sales/actions";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { getCurrentActor } from "@/lib/current-actor";
import { canManage } from "@/lib/can-manage";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { loadFutureStock } from "@/lib/stock-timeline-data";
import { inventoryQuantityByWarehouse, resolveEffectiveInventory, sumInventoryQuantity } from "@/lib/inventory-quantity";
import { getGridColumnWidths } from "@/lib/grid-column-widths-actions";
import type { LocationOption } from "@/lib/location-stock-sync";
import { loadItemKinds } from "@/lib/item-kinds";

export default async function EditSalePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ back?: string }>;
}) {
  const { id } = await params;
  const { back } = await searchParams;
  // 목록에서 검색/필터를 걸어둔 채로 상세 → 수정으로 들어왔으면, 저장 후
  // 상세가 아니라 그 검색 조건 그대로의 목록으로 돌아가게 한다(updateSale이
  // 이 값을 읽어 redirect 대상을 정한다). ESC/닫기는 기존처럼 상세로 간다.
  const supabase = await createClient();

  const [
    { data: order },
    { data: items },
    customers,
    products,
    warehouses,
    prices,
    { data: history },
    actor,
    locationStockRows,
    gridColWidths,
  ] = await Promise.all([
    supabase.from("sales_orders").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("sales_order_items")
      // 컬럼을 이름으로 적지 않고 "*"로 읽는다 — 새 코드가 DB 변경(source_purchase_item_id 추가)보다 먼저 배포되는 짧은 사이에도
      // 존재하지 않는 컬럼 때문에 조회가 통째로 실패해 품목이 비어 보이는 일이 없게(있으면 값이 오고 없으면 undefined).
      .select("*")
      .eq("sales_order_id", id)
      .order("line_no", { ascending: true })
      .order("created_at"),
    fetchAllRows<{ id: string; name: string; notes: string | null }>((from, to) =>
      supabase.from("customers").select("id, name, notes").order("name").range(from, to),
    ),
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
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from("warehouses").select("id, name").order("created_at", { ascending: true }).range(from, to),
    ),
    fetchAllRows<{ customer_id: string; product_id: string; unit_price: number; notes: string | null }>(
      (from, to) =>
        supabase.from("customer_product_prices").select("customer_id, product_id, unit_price, notes").range(from, to).order("id", { ascending: true }),
    ),
    supabase
      .from("sales_order_items")
      .select(
        "product_id, unit_price, lot_number, sales_orders!inner(customer_id, order_date)",
      )
      .order("created_at", { ascending: false })
      .limit(1000),
    getCurrentActor(supabase),
    fetchAllRows<{
      product_id: string;
      location_id: string;
      quantity: number;
      locations: { code: string; tier: number; position: number } | null;
    }>((from, to) =>
      supabase.from("inventory_locations").select("product_id, location_id, quantity, locations(code, tier, position)").range(from, to).order("id", { ascending: true }),
    ),
    getGridColumnWidths("erp-item-grid-columns"),
  ]);

  if (!order) {
    notFound();
  }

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

  if (!canManage(order.created_by, actor.userId, actor.isAdmin)) {
    return (
      <div>
        <KeyboardShortcuts shortcuts={{ Escape: { href: `/sales/${id}` } }} />
        <ListPageHeader title="매출 거래 수정" />
        <p className="erp-grid-empty erp-u-mt-24">
          본인이 등록한 거래만 수정할 수 있습니다.
        </p>
      </div>
    );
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
  // 입력 때 쓴 계산식(품목 칸의 fx) — 줄 값이 식의 결과와 맞는 것만 붙는다(lib/item-formulas.ts).
  const formulas = attachFormulaRows(
    (items ?? []).map((item) => ({
      productId: item.product_id,
      customName: item.custom_name,
      quantity: item.quantity,
      price: Number(item.unit_price),
    })),
    await loadInputFormulas(supabase, "sales_order", order.id),
  );

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: `/sales/${id}` } }} />
      <ListPageHeader
        title="매출 거래 수정"
        actions={
          <PaperCalcNavLink href={`/paper-calc?salesOrderId=${id}`} className="erp-btn">
            모조지 계산
          </PaperCalcNavLink>
        }
      />
      <NewSaleForm
        customers={customers ?? []}
        products={(products ?? []).map((p) => ({
          ...p,
          // 창고가 1개뿐인 화면(대부분)은 기존처럼 전체 합계를 쓰고,
          // 2개 이상이면 아래 stockByWarehouse가 선택된 창고 기준으로
          // 다시 계산해준다. 파생 SKU는 effectiveInventory가 모품목 재고로
          // 대신 치환해준다(resolveEffectiveInventory 참고).
          stock: sumInventoryQuantity(effectiveInventory.get(p.id)),
        }))}
        stockByWarehouse={Object.fromEntries(
          (products ?? []).map((p) => [p.id, inventoryQuantityByWarehouse(effectiveInventory.get(p.id))]),
        )}
        futureStock={futureStock}
        todayKst={todayKst}
        warehouseId={warehouses[0]?.id ?? order.warehouse_id}
        warehouses={warehouses}
        prices={prices ?? []}
        history={priceHistory}
        productLocations={productLocations}
        itemKinds={itemKinds}
        action={updateSale}
        submitLabel="매출 수정"
        backParam={back}
        initial={{
          id: order.id,
          customerId: order.customer_id,
          warehouseId: order.warehouse_id,
          orderDate: order.order_date,
          memo: order.memo ?? "",
          paymentMethod: order.payment_method,
          deliveryMethod: order.delivery_method,
          docNo: order.doc_no,
          isReturn: order.is_return,
          returnReason: order.return_reason,
          isCarryover: order.is_carryover,
          isSample: order.is_sample,
          taxType: order.tax_type,
          evidenceType: order.evidence_type,
          items: (items ?? []).map((item, i) => ({
            productId: item.product_id,
            customName: item.custom_name,
            spec: item.spec,
            quantity: item.quantity,
            unitPrice: Number(item.unit_price),
            quantityFormula: formulas[i].quantityFormula,
            unitPriceFormula: formulas[i].unitPriceFormula,
            remark: item.remark,
            lotNumber: item.lot_number,
            sourcePurchaseItemId: item.source_purchase_item_id ?? null,
            kindId: (item as { item_kind_id?: string | null }).item_kind_id ?? null,
            customCost: (item as { custom_cost?: number | string | null }).custom_cost == null ? null : Number((item as { custom_cost?: number | string | null }).custom_cost),
          })),
        }}
        initialColWidths={gridColWidths}
      />
    </div>
  );
}
