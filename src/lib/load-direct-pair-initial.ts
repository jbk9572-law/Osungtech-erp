import { attachFormulaRows } from "@/lib/item-formulas";
import { loadInputFormulas } from "@/lib/input-formulas-server";
import { getCurrentActor } from "@/lib/current-actor";
import { canManage } from "@/lib/can-manage";
import type { createClient } from "@/lib/supabase/server";
import type { PairInitial } from "@/lib/direct-pair-initial";

/**
 * 직납 [묶음 수정] 화면용 — 묶음 번호로 매입·매출 전표를 읽어 폼의 처음 값으로 만든다.
 * 짝이 한쪽만 남았거나(다른 쪽 삭제) 본인 전표가 아니면(관리자 제외) 사유를 돌려준다. 실제 교체의 권한·마감일·소진 검사는 DB 함수가 다시 한다.
 */
export async function loadDirectPairInitial(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
): Promise<{ pair: PairInitial } | { blocked: string }> {
  const [{ data: purchase }, { data: sale }, actor] = await Promise.all([
    supabase.from("purchase_orders").select("*").eq("direct_group_id", groupId).maybeSingle(),
    supabase.from("sales_orders").select("*").eq("direct_group_id", groupId).maybeSingle(),
    getCurrentActor(supabase),
  ]);
  if (!purchase || !sale) {
    return { blocked: "매입·매출 묶음의 짝 전표가 이미 삭제됐거나 묶음이 해제돼 묶음 수정을 할 수 없습니다. 남은 전표를 각각 수정해 주세요." };
  }
  if (!canManage(purchase.created_by, actor.userId, actor.isAdmin) || !canManage(sale.created_by, actor.userId, actor.isAdmin)) {
    return { blocked: "본인이 등록한 매입·매출 묶음만 묶음 수정을 할 수 있습니다." };
  }
  const [{ data: items }, { data: saleItems }] = await Promise.all([
    supabase.from("purchase_order_items").select("*").eq("purchase_order_id", purchase.id).order("line_no", { ascending: true }).order("created_at"),
    supabase.from("sales_order_items").select("product_id, quantity, unit_price").eq("sales_order_id", sale.id).order("line_no", { ascending: true }).order("created_at"),
  ]);
  const formulas = attachFormulaRows(
    (items ?? []).map((item) => ({ productId: item.product_id, customName: item.custom_name, quantity: item.quantity, price: Number(item.unit_cost) })),
    await loadInputFormulas(supabase, "purchase_order", purchase.id),
  );
  return {
    pair: {
      groupId,
      purchase: {
        supplierId: purchase.supplier_id,
        warehouseId: purchase.warehouse_id,
        purchaseDate: purchase.purchase_date,
        memo: purchase.memo ?? "",
        paymentMethod: purchase.payment_method,
        deliveryMethod: purchase.delivery_method,
        docNo: purchase.doc_no,
        isCarryover: purchase.is_carryover,
        taxType: purchase.tax_type,
        evidenceType: purchase.evidence_type,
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
      },
      sale: {
        customerId: sale.customer_id,
        saleDate: sale.order_date,
        deliveryMethod: sale.delivery_method,
        items: (saleItems ?? [])
          .filter((it): it is typeof it & { product_id: string } => !!it.product_id)
          .map((it) => ({ productId: it.product_id, quantity: Number(it.quantity), unitPrice: Number(it.unit_price) })),
      },
    },
  };
}
