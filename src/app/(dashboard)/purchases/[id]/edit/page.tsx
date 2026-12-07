import { ListPageHeader } from "@/components/erp/page-header";
import { attachFormulaRows } from "@/lib/item-formulas";
import { loadInputFormulas } from "@/lib/input-formulas-server";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { NewPurchaseForm } from "@/components/new-purchase-form";
import { PaperCalcNavLink } from "@/modules/paper-calc/ui";
import { updatePurchase } from "@/app/(dashboard)/purchases/actions";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { getCurrentActor } from "@/lib/current-actor";
import { canManage } from "@/lib/can-manage";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { getGridColumnWidths } from "@/lib/grid-column-widths-actions";
import type { LocationOption } from "@/lib/location-stock-sync";
import { loadItemKinds } from "@/lib/item-kinds";

export default async function EditPurchasePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ back?: string }>;
}) {
  const { id } = await params;
  const { back } = await searchParams;
  // 목록에서 검색/필터를 걸어둔 채로 상세 → 수정으로 들어왔으면, 저장 후
  // 상세가 아니라 그 검색 조건 그대로의 목록으로 돌아가게 한다(updatePurchase가
  // 이 값을 읽어 redirect 대상을 정한다). ESC/닫기는 기존처럼 상세로 간다.
  const supabase = await createClient();

  const [
    { data: order },
    { data: items },
    suppliers,
    products,
    warehouses,
    { data: history },
    actor,
    locationStockRows,
    baseColWidths,
  ] = await Promise.all([
    supabase.from("purchase_orders").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("purchase_order_items")
      // "*"로 읽는다 — 새 열(item_kind_id)이 있는 DB와 없는 DB(코드가 DB 변경보다 먼저 반영되는 짧은 사이) 둘 다에서 조회가 실패하지 않게.
      .select("*")
      .eq("purchase_order_id", id)
      .order("line_no", { ascending: true })
      .order("created_at"),
    fetchAllRows<{ id: string; name: string; notes: string | null }>((from, to) =>
      supabase.from("suppliers").select("id, name, notes").order("name").range(from, to),
    ),
    // 파생 SKU는 매입 대상이 아니다 — purchases/new/page.tsx와 같은 이유로
    // 선택지에서 제외한다.
    fetchAllRows<{
      id: string;
      sku: string;
      name: string;
      spec: string | null;
      unit: string;
      cost: number;
      base_package_qty: number | null;
      package_type: string | null;
    }>((from, to) =>
      supabase
        .from("products")
        .select("id, sku, name, spec, unit, cost, base_package_qty, package_type")
        .is("parent_product_id", null)
        .order("name")
        .range(from, to),
    ),
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from("warehouses").select("id, name").order("created_at", { ascending: true }).range(from, to),
    ),
    supabase
      .from("purchase_order_items")
      .select(
        "product_id, unit_cost, lot_number, purchase_orders!inner(supplier_id, purchase_date)",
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
        <KeyboardShortcuts
          shortcuts={{ Escape: { href: `/purchases/${id}` } }}
        />
        <ListPageHeader title="매입 거래 수정" />
        <p className="erp-grid-empty erp-u-mt-24">
          본인이 등록한 거래만 수정할 수 있습니다.
        </p>
      </div>
    );
  }

  // 입력 때 쓴 계산식(품목 칸의 fx) — 줄 값이 식의 결과와 맞는 것만 붙는다(lib/item-formulas.ts).
  const formulas = attachFormulaRows(
    (items ?? []).map((item) => ({
      productId: item.product_id,
      customName: item.custom_name,
      quantity: item.quantity,
      price: Number(item.unit_cost),
    })),
    await loadInputFormulas(supabase, "purchase_order", order.id),
  );

  const priceHistory = (history ?? [])
    .filter((row): row is typeof row & { product_id: string } => row.product_id !== null)
    .map((row) => ({
    supplierId: row.purchase_orders.supplier_id,
    productId: row.product_id,
    unitCost: Number(row.unit_cost),
    purchaseDate: row.purchase_orders.purchase_date,
    lotNumber: row.lot_number,
  }));

  const itemKinds = await loadItemKinds(supabase);

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: `/purchases/${id}` } }} />
      <ListPageHeader
        title="매입 거래 수정"
        actions={
          <PaperCalcNavLink href={`/paper-calc?purchaseOrderId=${id}`} className="erp-btn">
            모조지 계산
          </PaperCalcNavLink>
        }
      />
      <NewPurchaseForm
        suppliers={suppliers ?? []}
        products={products ?? []}
        warehouseId={warehouses[0]?.id ?? order.warehouse_id}
        warehouses={warehouses}
        productLocations={productLocations}
        itemKinds={itemKinds}
        action={updatePurchase}
        submitLabel="매입 수정"
        backParam={back}
        history={priceHistory}
        initial={{
          id: order.id,
          supplierId: order.supplier_id,
          warehouseId: order.warehouse_id,
          purchaseDate: order.purchase_date,
          memo: order.memo ?? "",
          paymentMethod: order.payment_method,
          deliveryMethod: order.delivery_method,
          docNo: order.doc_no,
          isCarryover: order.is_carryover,
          taxType: order.tax_type,
          evidenceType: order.evidence_type,
          items: (items ?? []).map((item, i) => ({
            productId: item.product_id,
            customName: item.custom_name,
            spec: item.spec,
            quantity: item.quantity,
            unitCost: Number(item.unit_cost),
            quantityFormula: formulas[i].quantityFormula,
            unitPriceFormula: formulas[i].unitPriceFormula,
            remark: item.remark,
            lotNumber: item.lot_number,
            kindId: (item as { item_kind_id?: string | null }).item_kind_id ?? null,
          })),
        }}
        initialBaseColWidths={baseColWidths}
      />
    </div>
  );
}
