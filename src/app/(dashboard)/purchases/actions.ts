"use server";

import { selectInChunks } from "@/lib/fetch-all-rows";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { parseOrderItems, type ParsedOrderItem } from "@/lib/order-items-input";
import { saveInputFormulas } from "@/lib/input-formulas-server";
import { savePurchaseWithExtras } from "@/lib/item-kinds";
import { createClient, getUser } from "@/lib/supabase/server";
import { attachPaperCalcToPurchase, attachPaperCalcToSale, readPaperCalcFields } from "@/modules/paper-calc/order-actions";
import { markTodoSideDone } from "@/lib/todo-flow";
import { resolveListHref } from "@/lib/list-return";
import type { FormState } from "@/components/form-message";
import { parseDocNo, docNoErrorMessage } from "@/lib/doc-no";
import { pickImportablePurchaseItems, sumLinkedQuantity } from "@/lib/purchase-import";
import { logOperationFailure } from "@/lib/log-operation-failure";
import { classifyOrderDeleteError } from "@/lib/classify-order-delete-error";
import { normalizeLotNumber } from "@/lib/lot-number";
import { applyOrderLocationStock, reverseOrderLocationStock, parseAllocationChoices } from "@/lib/location-stock-sync";
import { countIssuedTaxInvoices, ISSUED_INVOICE_UNKNOWN_MESSAGE } from "@/lib/issued-tax-invoice";

type PurchaseItemInput = {
  productId: string;
  // 품목관리에 등록하지 않고 그 자리에서 이름만 직접 입력하는 1회성 줄
  // (예: "소프너 교체" 같은 서비스/청구 항목) — productId가 비어있으면
  // 이 값이 있어야 한다. 재고 반영/품목 연결이 전혀 없다. "매입+출고
  // 동시등록"(alsoCreateSale)에서는 당일 매칭 대상이 실제 품목이어야
  // 하므로 이 값이 있는 줄은 허용하지 않는다(아래 검증).
  customName?: string | null;
  spec?: string | null;
  quantity: number;
  unitCost: number;
  remark?: string | null;
  lotNumber?: string | null;
  // 품목 없는 줄의 구분(item_kinds.id) — 저장과 한 트랜잭션으로 붙인다(lib/item-kinds, 매입은 원가 열 없음).
  kindId?: string | null;
};

type SaleItemInput = {
  productId: string;
  spec?: string | null;
  quantity: number;
  unitPrice: number;
  remark?: string | null;
  lotNumber?: string | null;
};

function parseItems(itemsRaw: string): PurchaseItemInput[] | null {
  return parseOrderItems<PurchaseItemInput & ParsedOrderItem>(itemsRaw, { allowCustom: true });
}

function parseSaleItems(itemsRaw: string): SaleItemInput[] | null {
  return parseOrderItems<SaleItemInput & ParsedOrderItem>(itemsRaw, { allowCustom: false });
}

// "No"(전표번호) 입력칸을 비워두면 자동 채번(DB 시퀀스 기본값)에 맡기고,
// 값을 직접 입력했을 때만 그 번호를 그대로 쓴다.
// 품목별 수량 합계 맵 — 출고 수량이 매입 수량을 넘는지 미리(DB까지 가기 전에)
// 확인해서 더 친절한 오류 메시지를 보여주기 위한 용도. 실제 안전장치는
// create_purchase_and_sale_with_items 함수 안의 검증이다(여기서는 못 걸러도
// 거기서 막힌다).
function sumQuantityByProduct(items: { productId: string; quantity: number }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) {
    map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
  }
  return map;
}

export type TodayPurchaseItem = {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  spec: string;
  quantity: number;
  unit: string;
  supplierName: string;
  purchaseOrderId: string;
  supplierId: string;
  lotNumber: string;
  // 받은 수량(quantity는 아직 안 나간 남은 수량)
  receivedQuantity: number;
};

// 당일 입고된 품목을 그대로 매출/할일로 옮겨 담을 수 있게, 특정 거래일자에
// 입고된 매입 품목 목록을 불러온다. 모조지처럼 당일 입고 후 바로 당일
// 출고되는 품목을 이중 입력하지 않아도 되게 하려는 용도다.
export async function getPurchaseItemsForDate(date: string): Promise<TodayPurchaseItem[]> {
  if (!date) return [];

  const supabase = await createClient();
  const { data } = await supabase
    .from("purchase_order_items")
    .select(
      "id, product_id, quantity, spec, lot_number, purchase_order_id, products(sku, name, spec, unit), purchase_orders!inner(purchase_date, supplier_id, suppliers(name))"
    )
    .eq("purchase_orders.purchase_date", date)
    .order("created_at", { ascending: true })
    .order("line_no", { ascending: true });

  // 직접입력(품목 미연결) 줄은 연결할 품목이 없어 "가져오기" 대상이 될 수
  // 없으므로 제외한다.
  const rows = (data ?? [])
    .filter((item): item is typeof item & { product_id: string } => item.product_id !== null)
    .map((item) => ({
      id: item.id,
      productId: item.product_id,
      productName: item.products?.name ?? "상품 미상",
      sku: item.products?.sku ?? "",
      spec: item.spec || item.products?.spec || "",
      quantity: Number(item.quantity),
      unit: item.products?.unit ?? "",
      supplierName: item.purchase_orders?.suppliers?.name ?? "공급처 미상",
      purchaseOrderId: item.purchase_order_id,
      supplierId: item.purchase_orders?.supplier_id ?? "",
      lotNumber: item.lot_number ?? "",
    }));
  // 이미 판매로 불러온 수량은 빼서 같은 입고를 두 번 불러오는 이중 등록을 막는다 — 재고 숫자가 아니라 판매 품목의 연결 기록 기준(lib/purchase-import.ts).
  const { data: links } = rows.length
    ? await selectInChunks(rows.map((r) => r.id), (idChunk) => supabase.from("sales_order_items").select("source_purchase_item_id, quantity").in("source_purchase_item_id", idChunk))
    : { data: [] };
  return pickImportablePurchaseItems(rows, sumLinkedQuantity(links ?? []));
}

// 직납 [묶음 수정] 전 확인 — 묶음의 두 전표를 찾고, 지우면 기록이 사라지거나 끊기는 경우(발행된 세금계산서, 연결된 모조지 계산)는 막는다.
// (삭제·재생성은 DB 함수 replace_direct_group 이 한 번에 처리하고, 본인 전표·마감일·소진 검사는 그 안에서 기존 삭제 함수가 그대로 적용한다.)
async function guardReplaceDirectGroup(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
): Promise<{ purchaseId: string | null; saleId: string | null } | { error: string }> {
  const [{ data: sale }, { data: purchase }] = await Promise.all([
    supabase.from("sales_orders").select("id").eq("direct_group_id", groupId).maybeSingle(),
    supabase.from("purchase_orders").select("id").eq("direct_group_id", groupId).maybeSingle(),
  ]);
  if (!sale && !purchase) return { error: "매입·매출 묶음을 찾을 수 없습니다. 이미 삭제됐거나 해제됐을 수 있습니다." };
  if (sale) {
    const issued = await countIssuedTaxInvoices(supabase, [sale.id]);
    if (issued === null) return { error: ISSUED_INVOICE_UNKNOWN_MESSAGE.replace("삭제", "묶음 수정") };
    if (issued > 0) return { error: "세금계산서가 발행된 매출이 있어 묶음 수정을 할 수 없습니다. 먼저 수정세금계산서(취소)를 발행해 주세요." };
  }
  const ids = [sale?.id, purchase?.id].filter((v): v is string => !!v);
  const orFilter = [sale ? `sales_order_id.eq.${sale.id}` : null, purchase ? `purchase_order_id.eq.${purchase.id}` : null].filter(Boolean).join(",");
  const { count, error } = await supabase.from("paper_calculations").select("id", { count: "exact", head: true }).or(orFilter);
  if (error) return { error: "모조지 계산 연결 여부를 확인하지 못해 묶음 수정을 중단했습니다. 잠시 뒤 다시 시도해 주세요." };
  if ((count ?? 0) > 0 && ids.length > 0) {
    return { error: "모조지 계산 이력이 연결된 묶음 전표는 묶음 수정을 할 수 없습니다(이력이 끊어집니다). 각 전표를 개별로 수정하거나 [묶음 해제] 후 수정해 주세요." };
  }
  return { purchaseId: purchase?.id ?? null, saleId: sale?.id ?? null };
}

export async function createPurchase(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const supplierId = String(formData.get("supplier_id") ?? "");
  const warehouseId = String(formData.get("warehouse_id") ?? "");
  const purchaseDate = String(formData.get("purchase_date") ?? "");
  const memo = String(formData.get("memo") ?? "") || null;
  // "항상 외상" 체크박스가 켜져 있으면(기본값) 폼에서 이 필드를 아예 안
  // 보내서 null(외상)로 저장된다 — 체크를 끄고 결제방법을 고른 경우에만 값이 온다.
  const paymentMethod = String(formData.get("payment_method") ?? "") || null;
  const deliveryMethod = String(formData.get("delivery_method") ?? "") || null;
  // 매입(입고방법)과 매출(납품방법)은 서로 다른 개념이라 값도 따로 받는다 —
  // 같이 등록되는 매출에 매입 쪽 입고방법(기본 방문수령)이 그대로 들어가면
  // 매출 단독 등록의 기본값(직납)과 어긋난다.
  const saleDeliveryMethod = String(formData.get("sale_delivery_method") ?? "") || null;
  const docNo = parseDocNo(String(formData.get("doc_no") ?? ""));
  const isCarryover = formData.get("is_carryover") === "1";
  const taxType = String(formData.get("tax_type") ?? "") || "과세";
  const evidenceType = String(formData.get("evidence_type") ?? "") || null;
  const items = parseItems(String(formData.get("items") ?? "[]"));
  const paperCalc = readPaperCalcFields(formData);
  // 할일 가져오기로 채운 할일 id들 — 등록이 실제로 성공하면 해당 할일의
  // 매입 방향을 완료 처리한다(유형에 따라 할일 자체가 완료될 수도 있음).
  const importedTodoIdsRaw = String(formData.get("importedTodoIds") ?? "");
  // 당일 입고 후 바로 출고되는 건을 위해, 매입 등록과 동시에 매출 전표까지
  // 한 번에 만든다. 출고 수량은 매입 수량과 별도로 받는다 — 매입한 수량
  // 전부가 아니라 일부만 당일 출고되고 나머지는 재고로 남는 경우가 있기
  // 때문이다(품목별로 다를 수 있음).
  const alsoCreateSale = String(formData.get("alsoCreateSale") ?? "") === "1";
  // 직납 [묶음 수정]으로 들어온 경우의 묶음 번호 — 있으면 새로 등록하는 대신 기존 두 전표를 지우고 이 내용으로 한 번에 다시 만든다.
  const replaceGroupId = String(formData.get("replace_group_id") ?? "").trim();
  const saleCustomerId = String(formData.get("sale_customer_id") ?? "").trim();
  const saleDate = String(formData.get("sale_date") ?? "").trim() || purchaseDate;
  const saleItems = alsoCreateSale ? parseSaleItems(String(formData.get("sale_items") ?? "[]")) : [];
  // 품목이 보관 위치 2곳 이상에 나뉘어 있어서 등록 화면의 확인 모달을
  // 거친 경우에만 값이 들어온다. 매입(입고)용과, 매입+출고 동시등록일 때
  // 매출(출고)용이 서로 다른 hidden input으로 넘어온다.
  const locationAllocations = parseAllocationChoices(String(formData.get("location_allocations") ?? ""));
  const saleLocationAllocations = parseAllocationChoices(String(formData.get("sale_location_allocations") ?? ""));
  // "저장 후 계속 등록" 버튼을 눌렀을 때만 값이 온다 — 저장 후 방금 만든
  // 거래 상세로 가는 대신 새 등록 화면으로 바로 돌아간다.
  const continueNew = formData.get("continue_new") === "1";

  if (!supplierId || !warehouseId || !purchaseDate) {
    return { error: "공급처, 창고, 매입일자를 모두 입력해주세요." };
  }
  if (!items) {
    return { error: "품목 정보를 처리하지 못했습니다." };
  }
  // 모조지 계산을 미리 연결해둔 경우, 그 계산이 만들 TG0 품목 한 줄로도
  // 충분하므로 여기서는 수동 품목이 0개여도 등록을 막지 않는다.
  if (items.length === 0 && !paperCalc.hasAny) {
    return { error: "품목을 1개 이상 선택하고 수량을 입력해주세요." };
  }
  if (alsoCreateSale && !saleCustomerId) {
    return { error: "매출도 같이 등록하려면 출고처를 선택해주세요." };
  }
  // 직접입력(품목 미연결) 줄은 당일 매입-매출을 같은 품목으로 매칭하는
  // 개념 자체가 성립하지 않으므로 매입+출고 동시등록에서는 허용하지 않는다.
  if (alsoCreateSale && items.some((item) => !item.productId)) {
    return { error: "매입+출고 동시등록에서는 직접입력 품목을 쓸 수 없습니다. 품목을 선택해주세요." };
  }
  if (alsoCreateSale && !saleItems) {
    return { error: "출고 품목 정보를 처리하지 못했습니다." };
  }
  if (alsoCreateSale && saleItems && saleItems.length === 0 && !paperCalc.hasAny) {
    return { error: "출고할 품목을 1개 이상 선택하고 수량을 입력해주세요." };
  }
  // 출고 수량이 매입 수량보다 많은 품목이 있으면 실제로 없는 재고를 출고
  // 처리하게 되므로 미리 막는다 — 최종 안전장치는
  // create_purchase_and_sale_with_items 함수 안의 검증이고, 여기서는 더
  // 친절한 메시지를 먼저 보여주기 위한 것이다.
  if (alsoCreateSale && saleItems && saleItems.length > 0) {
    const purchaseQtyByProduct = sumQuantityByProduct(items);
    for (const [productId, saleQty] of sumQuantityByProduct(saleItems)) {
      if (saleQty > (purchaseQtyByProduct.get(productId) ?? 0)) {
        return { error: "출고 수량이 매입 수량보다 많은 품목이 있습니다. 수량을 확인해주세요." };
      }
    }
  }

  const supabase = await createClient();
  const user = await getUser();

  let purchaseOrderId: string;
  let createExtrasWarning: string | null = null;
  let salesOrderId: string | null = null;

  if (alsoCreateSale && saleItems) {
    // 매입+매출을 함수 하나로 묶어서 원자적으로 처리한다 — 따로 호출하면
    // 매입이 커밋된 뒤 매출 쪽만 실패해서 매입만 영구히 남는 불일치가
    // 생길 수 있다. 단가는 화면에서 미리 보여준 값을 그대로 신뢰한다
    // (매출 등록 폼과 동일한 방식) — 서버가 다시 조회해서 화면에 안 보인
    // 값으로 몰래 바꾸지 않는다.
    let oldPairIds: { purchaseId: string | null; saleId: string | null } | null = null;
    if (replaceGroupId) {
      const guard = await guardReplaceDirectGroup(supabase, replaceGroupId);
      if ("error" in guard) return { error: guard.error };
      oldPairIds = guard;
    }
    const { data, error } = await supabase
      .rpc(replaceGroupId ? "replace_direct_group" : "create_purchase_and_sale_with_items", {
        ...(replaceGroupId ? { p_group_id: replaceGroupId } : {}),
        p_supplier_id: supplierId,
        p_customer_id: saleCustomerId,
        p_warehouse_id: warehouseId,
        p_purchase_date: purchaseDate,
        p_sale_date: saleDate,
        p_purchase_memo: memo,
        p_sale_memo: memo,
        p_created_by: user?.id ?? null,
        p_purchase_items: items.map((item) => ({
          productId: item.productId,
          spec: item.spec || null,
          quantity: item.quantity,
          unitCost: item.unitCost,
          remark: item.remark || null,
          lotNumber: item.lotNumber ? normalizeLotNumber(item.lotNumber) : null,
        })),
        p_sale_items: saleItems.map((item) => ({
          productId: item.productId,
          spec: item.spec || null,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          remark: item.remark || null,
          lotNumber: item.lotNumber ? normalizeLotNumber(item.lotNumber) : null,
        })),
        p_payment_method: paymentMethod,
        p_delivery_method: deliveryMethod,
        p_purchase_doc_no: docNo,
        // 이 화면엔 매출 전표번호를 따로 입력하는 칸이 없어 항상 자동
        // 채번에 맡긴다 — 값을 아예 안 보내면(키 자체가 없으면) 옛 버전
        // 함수 오버로드가 남아있을 때 PostgREST가 어느 쪽을 불러야 할지
        // 못 정해서 "Could not choose the best candidate function" 오류가
        // 났었다(00000000000067). null이라도 키를 항상 보내서 이 문제가
        // 재발하지 않게 한다.
        p_sale_doc_no: null,
        p_sale_delivery_method: saleDeliveryMethod,
        p_tax_type: taxType,
        p_evidence_type: evidenceType,
      })
      .single();

    if (error || !data) {
      return { error: docNoErrorMessage(error, docNo) ?? `매입+매출 등록에 실패했습니다: ${error?.message ?? "알 수 없는 오류"}` };
    }
    purchaseOrderId = data.purchase_order_id;
    salesOrderId = data.sale_order_id;
    // 묶음 수정이면 지워진 옛 두 전표의 보관 위치별 재고를 되돌린다(삭제 액션과 같은 처리). 새 전표의 위치 재고는 아래 공통 단계에서 반영한다.
    if (oldPairIds) {
      if (oldPairIds.saleId) await reverseOrderLocationStock(supabase, "sale", oldPairIds.saleId);
      if (oldPairIds.purchaseId) await reverseOrderLocationStock(supabase, "purchase", oldPairIds.purchaseId);
    }

    // 매출 등록 폼과 동일하게, 이번에 실제로 적용한 단가를 거래처별 단가로
    // 저장해둔다 — 다음 등록부터 이 단가가 기본값으로 뜬다.
    const salePriceResults = await Promise.all(
      saleItems.map((item) =>
        supabase.from("customer_product_prices").upsert(
          {
            customer_id: saleCustomerId,
            product_id: item.productId,
            unit_price: item.unitPrice,
          },
          { onConflict: "customer_id,product_id" }
        )
      )
    );
    for (const { error: priceError } of salePriceResults) {
      if (priceError) console.error("거래처 단가 캐시 갱신 실패:", priceError.message);
    }
  } else {
    // 주문/품목/재고 반영을 DB 함수 하나로 묶어서 원자적으로 처리한다 —
    // 이전에는 세 단계를 개별 요청으로 보내고 실패 시 수동으로 delete해
    // 되돌렸는데, 그 되돌리기 자체가 실패하면 고아 데이터가 남을 수 있었다.
    const createArgs = {
      p_supplier_id: supplierId,
      p_warehouse_id: warehouseId,
      p_purchase_date: purchaseDate,
      p_memo: memo,
      p_created_by: user?.id ?? null,
      p_items: items.map((item) => ({
        productId: item.productId || null,
        customName: item.productId ? null : item.customName || null,
        spec: item.spec || null,
        quantity: item.quantity,
        unitCost: item.unitCost,
        remark: item.remark || null,
        lotNumber: item.lotNumber ? normalizeLotNumber(item.lotNumber) : null,
      })),
      p_payment_method: paymentMethod,
      p_delivery_method: deliveryMethod,
      p_doc_no: docNo,
      p_is_carryover: isCarryover,
      p_tax_type: taxType,
      p_evidence_type: evidenceType,
    };
    const { data: newPurchaseId, error, extrasWarning } = await savePurchaseWithExtras(supabase, "create", createArgs, items, () => supabase.rpc("create_purchase_with_items", createArgs));
    createExtrasWarning = extrasWarning;

    if (error || !newPurchaseId) {
      return { error: docNoErrorMessage(error, docNo) ?? `매입 거래 등록에 실패했습니다: ${error?.message ?? "알 수 없는 오류"}` };
    }
    purchaseOrderId = newPurchaseId;
  }

  await saveInputFormulas(supabase, "purchase_order", purchaseOrderId, items);

  // 보관 위치별 재고에도 이 매입만큼 반영한다(0곳이면 건너뜀, 1곳이면
  // 자동, 2곳 이상이면 등록 화면 확인 모달에서 고른 배분대로). 매입+출고
  // 동시등록이면 출고 쪽도 매출과 동일한 방식(direction "out")으로 같이
  // 반영한다.
  const purchaseLocationWarning = await applyOrderLocationStock(supabase, {
    orderType: "purchase",
    orderId: purchaseOrderId,
    warehouseId,
    items: items.map((item) => ({ productId: item.productId || null, quantity: item.quantity })),
    direction: "in",
    allocationChoices: locationAllocations,
  });
  let saleLocationWarning: string | null = null;
  if (salesOrderId && saleItems) {
    saleLocationWarning = await applyOrderLocationStock(supabase, {
      orderType: "sale",
      orderId: salesOrderId,
      warehouseId,
      items: saleItems.map((item) => ({ productId: item.productId, quantity: item.quantity })),
      direction: "out",
      allocationChoices: saleLocationAllocations,
    });
  }

  // 직접입력 품목(productId 없이 이름만 입력)은 상품 마스터가 없어 원가/
  // 단가 캐시를 갱신할 대상 자체가 없다 — updatePurchase는 이미 이렇게
  // 필터링하고 있어 그것과 맞춘다.
  const itemsWithProduct = items.filter((item) => item.productId);
  const costUpdateResults = await Promise.all(
    itemsWithProduct.map((item) =>
      supabase.from("products").update({ cost: item.unitCost }).eq("id", item.productId)
    )
  );
  for (const { error: costError } of costUpdateResults) {
    if (costError) console.error("품목 매입단가 갱신 실패:", costError.message);
  }

  // 매출 등록과 동일하게, 이번에 실제로 적용한 매입단가를 공급처별 단가로도
  // 저장해둔다 — 다음부터 같은 공급처+상품 조합은 이 단가가 기본값으로 뜬다.
  const supplierPriceResults = await Promise.all(
    itemsWithProduct.map((item) =>
      supabase.from("supplier_product_prices").upsert(
        {
          supplier_id: supplierId,
          product_id: item.productId,
          unit_cost: item.unitCost,
        },
        { onConflict: "supplier_id,product_id" }
      )
    )
  );
  for (const { error: priceError } of supplierPriceResults) {
    if (priceError) console.error("공급처 단가 캐시 갱신 실패:", priceError.message);
  }

  // 이 단계가 실패해도 매입 등록 자체는 이미 성공했으니 등록을 막지 않되,
  // 조용히 묻히지 않도록 상세 화면으로 경고 메시지를 실어 보낸다.
  let paperCalcWarning = await attachPaperCalcToPurchase(
    supabase,
    purchaseOrderId,
    paperCalc,
    createExtrasWarning ?? purchaseLocationWarning ?? saleLocationWarning,
  );

  // 매출도 같이 만들어졌으면(원자적으로 이미 성공한 상태) 모조지 계산도
  // 매출 쪽에 똑같이 복사해서 TG0 자동 반영/도면까지 그대로 이어준다.
  if (salesOrderId) {
    paperCalcWarning = await attachPaperCalcToSale(supabase, salesOrderId, paperCalc, paperCalcWarning);
    revalidatePath("/sales");
    // createSale과 동일하게, 이 매출도 거래처 미수금 잔액과 모조지 계산
    // 목록에 영향을 주므로 그쪽 화면도 같이 갱신한다.
    revalidatePath("/paper-calc");
    revalidatePath("/receivables");
    revalidatePath(`/customers/${saleCustomerId}`);
  }

  // 할일 가져오기로 채웠던 할일들의 매입 방향을 완료 처리한다. 등록이 실제로
  // 성공한 이 시점에만 찍는다 — 가져오기만 하고 등록을 취소하면 남아있어야
  // 한다. 매출까지 같이 등록됐으면(원자적으로 이미 확정) 매출 방향도 같이
  // 완료 처리한다.
  if (importedTodoIdsRaw) {
    try {
      const todoIds = JSON.parse(importedTodoIdsRaw);
      if (Array.isArray(todoIds)) {
        for (const todoId of todoIds) {
          if (typeof todoId === "string" && todoId) {
            await markTodoSideDone(supabase, todoId, "purchase", purchaseOrderId);
            if (salesOrderId) {
              await markTodoSideDone(supabase, todoId, "sale", salesOrderId);
            }
          }
        }
      }
    } catch {
      // 무시: 할일 완료 처리는 부가 동작이라 등록 자체를 막지 않는다.
    }
    revalidatePath("/todos");
  }

  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/dashboard");
  revalidatePath("/payables");
  revalidatePath(`/suppliers/${supplierId}`);
  // salesOrderId가 없는(매출도 같이 등록하지 않은) 평범한 매입에 모조지
  // 계산이 붙어 있는 경우, 여기 오기 전까지는 /paper-calc가 재검증되지
  // 않아서 방금 저장한 계산이 캐시된 화면에 안 보일 수 있었다.
  revalidatePath("/paper-calc");

  if (continueNew) {
    return { redirectTo: `/purchases/new?saved=${purchaseOrderId}` };
  }
  return {
    redirectTo: paperCalcWarning
      ? `/purchases/${purchaseOrderId}?warning=${encodeURIComponent(paperCalcWarning)}`
      : `/purchases/${purchaseOrderId}`,
  };
}

export async function updatePurchase(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  const supplierId = String(formData.get("supplier_id") ?? "");
  const warehouseId = String(formData.get("warehouse_id") ?? "");
  const purchaseDate = String(formData.get("purchase_date") ?? "");
  const memo = String(formData.get("memo") ?? "") || null;
  const paymentMethod = String(formData.get("payment_method") ?? "") || null;
  const deliveryMethod = String(formData.get("delivery_method") ?? "") || null;
  const docNo = parseDocNo(String(formData.get("doc_no") ?? ""));
  const isCarryover = formData.get("is_carryover") === "1";
  const taxType = String(formData.get("tax_type") ?? "") || "과세";
  const evidenceType = String(formData.get("evidence_type") ?? "") || null;
  const items = parseItems(String(formData.get("items") ?? "[]"));
  const locationAllocations = parseAllocationChoices(String(formData.get("location_allocations") ?? ""));
  // 목록에서 검색/필터를 걸어둔 채로 상세 → 수정으로 들어왔으면, 저장 후
  // 상세가 아니라 그 목록으로 돌아간다.
  const back = String(formData.get("back") ?? "") || undefined;

  if (!id || !supplierId || !warehouseId || !purchaseDate) {
    return { error: "공급처, 창고, 매입일자를 모두 입력해주세요." };
  }
  if (!items) {
    return { error: "품목 정보를 처리하지 못했습니다." };
  }
  if (items.length === 0) {
    return { error: "품목을 1개 이상 선택하고 수량을 입력해주세요." };
  }

  const supabase = await createClient();
  const user = await getUser();

  // 헤더 수정 + 기존 재고 되돌리기 + 품목 교체 + 새 재고 반영을 DB 함수
  // 하나로 묶어 원자적으로 처리한다 — createPurchase와 같은 이유로, 이전에는
  // 이 단계들을 개별 요청으로 보내서 중간(특히 "새 품목 삽입")에 실패하면
  // 헤더/재고는 이미 바뀌었는데 품목이 0개로 남는 불일치가 생길 수 있었다.
  const updateArgs = {
    p_id: id,
    p_supplier_id: supplierId,
    p_warehouse_id: warehouseId,
    p_purchase_date: purchaseDate,
    p_memo: memo,
    p_updated_by: user?.id ?? null,
    p_items: items.map((item) => ({
      productId: item.productId || null,
      customName: item.productId ? null : item.customName || null,
      spec: item.spec || null,
      quantity: item.quantity,
      unitCost: item.unitCost,
      remark: item.remark || null,
      lotNumber: item.lotNumber ? normalizeLotNumber(item.lotNumber) : null,
    })),
    p_payment_method: paymentMethod,
    p_delivery_method: deliveryMethod,
    p_doc_no: docNo,
    p_is_carryover: isCarryover,
    p_tax_type: taxType,
    p_evidence_type: evidenceType,
  };
  const { error, extrasWarning: updateExtrasWarning } = await savePurchaseWithExtras(supabase, "update", updateArgs, items, () => supabase.rpc("update_purchase_with_items", updateArgs));

  if (error) {
    return { error: docNoErrorMessage(error, docNo) ?? `매입 거래 수정에 실패했습니다: ${error.message}` };
  }

  await saveInputFormulas(supabase, "purchase_order", id, items);

  await reverseOrderLocationStock(supabase, "purchase", id);
  const locationStockWarning = await applyOrderLocationStock(supabase, {
    orderType: "purchase",
    orderId: id,
    warehouseId,
    items: items.map((item) => ({ productId: item.productId || null, quantity: item.quantity })),
    direction: "in",
    allocationChoices: locationAllocations,
  });

  const costUpdateResults = await Promise.all(
    items
      .filter((item) => item.productId)
      .map((item) =>
        supabase.from("products").update({ cost: item.unitCost }).eq("id", item.productId)
      )
  );
  for (const { error: costError } of costUpdateResults) {
    if (costError) console.error("품목 매입단가 갱신 실패:", costError.message);
  }

  revalidatePath("/purchases");
  revalidatePath(`/purchases/${id}`);
  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/dashboard");
  revalidatePath("/payables");
  revalidatePath(`/suppliers/${supplierId}`);
  if (back) {
    return { redirectTo: resolveListHref("/purchases", back) };
  }
  return {
    redirectTo: (updateExtrasWarning ?? locationStockWarning) ? `/purchases/${id}?warning=${encodeURIComponent((updateExtrasWarning ?? locationStockWarning) as string)}` : `/purchases/${id}`,
  };
}

export async function bulkDeletePurchases(_prevState: FormState, formData: FormData): Promise<FormState> {
  let ids: string[];
  try {
    ids = JSON.parse(String(formData.get("ids") ?? "[]"));
  } catch {
    return { error: "잘못된 요청입니다." };
  }
  if (!Array.isArray(ids) || ids.length === 0) {
    return { error: "삭제할 항목을 선택해주세요." };
  }
  ids = [...new Set(ids)]; // 같은 id 가 두 번 들어오면 같은 전표를 동시에 두 번 지우려다 실패 건수가 부풀려진다

  const supabase = await createClient();
  const user = await getUser();

  const { data: orders } = await selectInChunks(ids, (idChunk) => supabase.from("purchase_orders").select("supplier_id").in("id", idChunk));

  const results = await Promise.all(
    ids.map((id) => supabase.rpc("delete_purchase_with_items", { p_id: id, p_deleted_by: user?.id ?? null }))
  );
  const failCount = results.filter((r) => r.error).length;

  await Promise.all(
    results
      .map((r, i) => ({ r, id: ids[i] }))
      .filter(({ r }) => r.error)
      .map(({ r, id }) =>
        logOperationFailure(supabase, {
          code: classifyOrderDeleteError("purchase", r.error!.message),
          messageKo: r.error!.message,
          action: "purchase_delete_bulk",
          entityType: "purchase_order",
          entityId: id,
          detail: r.error!.message,
        }),
      ),
  );

  await Promise.all(
    ids
      .filter((_, i) => !results[i].error)
      .map((id) => reverseOrderLocationStock(supabase, "purchase", id)),
  );

  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/payables");
  for (const supplierId of new Set((orders ?? []).map((o) => o.supplier_id))) {
    revalidatePath(`/suppliers/${supplierId}`);
  }

  if (failCount > 0) {
    return { error: `${ids.length - failCount}건 삭제, ${failCount}건 실패했습니다.` };
  }
  return { success: `${ids.length}건 삭제했습니다.` };
}

export async function deletePurchase(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  if (!id) {
    return { error: "잘못된 요청입니다." };
  }

  const supabase = await createClient();
  const user = await getUser();

  const { data: order } = await supabase.from("purchase_orders").select("supplier_id").eq("id", id).maybeSingle();

  // 주문 삭제 + 재고 되돌리기를 DB 함수 하나로 묶어 원자적으로 처리한다.
  // 이전에는 두 단계를 개별 요청으로 보내서, 삭제는 성공했는데 그 다음
  // 재고 되돌리기가 실패하면 거래 기록은 사라졌지만 재고 수량은 틀어진
  // 채로 남는 문제가 있었다.
  const { error } = await supabase.rpc("delete_purchase_with_items", {
    p_id: id,
    p_deleted_by: user?.id ?? null,
  });

  if (error) {
    await logOperationFailure(supabase, {
      code: classifyOrderDeleteError("purchase", error.message),
      messageKo: error.message,
      action: "purchase_delete",
      entityType: "purchase_order",
      entityId: id,
      detail: error.message,
    });
    return { error: `삭제에 실패했습니다: ${error.message}` };
  }

  await reverseOrderLocationStock(supabase, "purchase", id);

  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/payables");
  if (order?.supplier_id) revalidatePath(`/suppliers/${order.supplier_id}`);
  redirect("/purchases");
}
