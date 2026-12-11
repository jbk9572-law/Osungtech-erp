"use server";

import { chunkIds, selectInChunks } from "@/lib/fetch-all-rows";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { parseOrderItems, type ParsedOrderItem } from "@/lib/order-items-input";
import { saveInputFormulas } from "@/lib/input-formulas-server";
import { createClient, getUser } from "@/lib/supabase/server";
import { attachPaperCalcToSale, readPaperCalcFields } from "@/modules/paper-calc/order-actions";
import { markTodoSideDone } from "@/lib/todo-flow";
import { resolveListHref } from "@/lib/list-return";
import type { FormState } from "@/components/form-message";
import { parseDocNo, docNoErrorMessage } from "@/lib/doc-no";
import { normalizeLotNumber } from "@/lib/lot-number";
import { applyOrderLocationStock, reverseOrderLocationStock, parseAllocationChoices } from "@/lib/location-stock-sync";
import type { ImportableOrderItem } from "@/lib/order-import";
import { logOperationFailure } from "@/lib/log-operation-failure";
import { stockTimelineWarning } from "@/lib/stock-timeline-warning";
import { classifyOrderDeleteError } from "@/lib/classify-order-delete-error";
import { saveSaleWithExtras } from "@/lib/item-kinds";

type SaleItemInput = {
  productId: string;
  // 품목관리에 등록하지 않고 그 자리에서 이름만 직접 입력하는 1회성 줄
  // (예: "소프너 교체" 같은 서비스/청구 항목) — productId가 비어있으면
  // 이 값이 있어야 한다. 재고 반영/품목 연결이 전혀 없다.
  customName?: string | null;
  spec?: string | null;
  quantity: number;
  unitPrice: number;
  remark?: string | null;
  lotNumber?: string | null;
  // "입고 불러오기"로 가져온 줄이 나갈 입고분(매입 품목) id — 있으면 연결 기록으로만 저장한다(차감은 항상 선입선출).
  sourcePurchaseItemId?: string | null;
  // 품목 없는 줄의 구분(item_kinds.id)과 원가(선택) — 저장 직후 입력 순서로 붙인다(lib/item-kinds).
  kindId?: string | null;
  customCost?: number | null;
};

function parseItems(itemsRaw: string): SaleItemInput[] | null {
  return parseOrderItems<SaleItemInput & ParsedOrderItem>(itemsRaw, { allowCustom: true });
}


export async function createSale(_prevState: FormState, formData: FormData): Promise<FormState> {
  const customerId = String(formData.get("customer_id") ?? "");
  const warehouseId = String(formData.get("warehouse_id") ?? "");
  const orderDate = String(formData.get("order_date") ?? "");
  const memo = String(formData.get("memo") ?? "") || null;
  // "항상 외상" 체크박스가 켜져 있으면(기본값) 폼에서 이 필드를 아예 안
  // 보내서 null(외상)로 저장된다 — 체크를 끄고 결제방법을 고른 경우에만 값이 온다.
  const paymentMethod = String(formData.get("payment_method") ?? "") || null;
  const deliveryMethod = String(formData.get("delivery_method") ?? "") || null;
  const docNo = parseDocNo(String(formData.get("doc_no") ?? ""));
  const isReturn = formData.get("is_return") === "1";
  const returnReason = isReturn ? String(formData.get("return_reason") ?? "") || null : null;
  const isCarryover = formData.get("is_carryover") === "1";
  const taxType = String(formData.get("tax_type") ?? "") || "과세";
  const evidenceType = String(formData.get("evidence_type") ?? "") || null;
  const isSample = formData.get("is_sample") === "1";
  const items = parseItems(String(formData.get("items") ?? "[]"));
  // 모조지 계산을 미리 연결해둔 경우, 그 계산이 만들 TG0 품목 한 줄로도
  // 충분하므로 여기서는 수동 품목이 0개여도 등록을 막지 않는다.
  const paperCalc = readPaperCalcFields(formData);
  // 할일 가져오기로 채운 할일 id들 — 등록이 실제로 성공하면 해당 할일의
  // 매출 방향을 완료 처리한다(유형에 따라 할일 자체가 완료될 수도 있음).
  const importedTodoIdsRaw = String(formData.get("importedTodoIds") ?? "");
  // 품목이 보관 위치 2곳 이상에 나뉘어 있어서 등록 화면의 확인 모달을
  // 거친 경우에만 값이 들어온다 — 어느 위치에서 얼마나 뺄지 사용자가 고른
  // 배분값.
  const locationAllocations = parseAllocationChoices(String(formData.get("location_allocations") ?? ""));
  // "저장 후 계속 등록" 버튼을 눌렀을 때만 값이 온다(같은 <button name>을
  // 쓰는 일반 "저장" 버튼은 이 필드를 아예 안 보낸다) — 저장 후 방금 만든
  // 거래 상세로 가는 대신 새 등록 화면으로 바로 돌아가서, 여러 건을
  // 연달아 입력할 때 매번 메뉴를 다시 타지 않아도 되게 한다.
  const continueNew = formData.get("continue_new") === "1";

  if (!customerId || !warehouseId || !orderDate) {
    return { error: "출고처, 창고, 거래일자를 모두 입력해주세요." };
  }
  if (!items) {
    return { error: "품목 정보를 처리하지 못했습니다." };
  }
  if (items.length === 0 && !paperCalc.hasAny) {
    return { error: "품목을 1개 이상 선택하고 수량을 입력해주세요." };
  }
  // 샘플(무상증정)은 화면에서 이미 단가를 0으로 고정해 보내지만, 요청이
  // 조작됐을 가능성에 대비해 서버에서도 한 번 더 강제한다 — 매출/세액이
  // 조금이라도 잡히면 "무상 증정"이라는 전제 자체가 깨진다.
  if (isSample) {
    for (const item of items) item.unitPrice = 0;
  }

  const supabase = await createClient();
  const user = await getUser();

  // 주문/품목/재고 반영을 DB 함수 하나로 묶어서 원자적으로 처리한다 —
  // 이전에는 세 단계를 개별 요청으로 보내고 실패 시 수동으로 delete해
  // 되돌렸는데, 그 되돌리기 자체가 실패하면 고아 데이터가 남을 수 있었다.
  const createArgs = {
    p_customer_id: customerId,
    p_warehouse_id: warehouseId,
    p_order_date: orderDate,
    p_memo: memo,
    p_created_by: user?.id ?? null,
    p_items: items.map((item) => ({
      productId: item.productId || null,
      customName: item.productId ? null : item.customName || null,
      spec: item.spec || null,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      remark: item.remark || null,
      lotNumber: item.lotNumber ? normalizeLotNumber(item.lotNumber) : null,
      sourcePurchaseItemId: item.productId ? item.sourcePurchaseItemId || null : null,
    })),
    p_payment_method: paymentMethod,
    p_delivery_method: deliveryMethod,
    p_doc_no: docNo,
    p_is_return: isReturn,
    p_return_reason: returnReason,
    p_is_carryover: isCarryover,
    p_tax_type: taxType,
    p_evidence_type: evidenceType,
    p_is_sample: isSample,
  };
  const { data: salesOrderId, error, extrasWarning } = await saveSaleWithExtras(supabase, "create", createArgs, items, () => supabase.rpc("create_sale_with_items", createArgs));

  if (error || !salesOrderId) {
    return { error: docNoErrorMessage(error, docNo) ?? `판매 거래 등록에 실패했습니다: ${error?.message ?? "알 수 없는 오류"}` };
  }

  await saveInputFormulas(supabase, "sales_order", salesOrderId, items);

  // 샘플(무상)은 단가가 0으로 강제돼 있어서, 거래처별 단가 기억에 0원을 저장하면 다음 정상 매출 단가가 0으로 채워진다 → 건너뛴다.
  const itemsWithProduct = isSample ? [] : items.filter((item) => item.productId);
  if (itemsWithProduct.length > 0) {
    const priceResults = await Promise.all(
      itemsWithProduct.map((item) =>
        supabase.from("customer_product_prices").upsert(
          {
            customer_id: customerId,
            product_id: item.productId,
            unit_price: item.unitPrice,
          },
          { onConflict: "customer_id,product_id" }
        )
      )
    );
    for (const { error: priceError } of priceResults) {
      if (priceError) console.error("거래처 단가 캐시 갱신 실패:", priceError.message);
    }
  }

  // 보관 위치별 재고(inventory_locations)에도 이 판매만큼 반영한다. 주문
  // 등록 자체는 이미 끝난 뒤라 여기서 실패해도 등록을 막지는 않는다 — 위치
  // 재고는 부가적인 창고관리 보조 데이터라, 반영에 실패했다고 매출 등록
  // 자체를 되돌릴 필요는 없다고 판단했다.
  const locationStockWarning = await applyOrderLocationStock(supabase, {
    orderType: "sale",
    orderId: salesOrderId,
    warehouseId,
    items: itemsWithProduct.map((item) => ({ productId: item.productId, quantity: item.quantity })),
    direction: isReturn ? "in" : "out",
    allocationChoices: locationAllocations,
  });

  // 모조지 계산 화면에서 주문 생성 전에 미리 계산해둔 결과가 있으면
  // (localStorage에 임시 저장 → new-sale-form이 hidden input으로 넘김)
  // 방금 만든 주문에 붙여서 저장하고 TG0 판매 품목에도 반영한다. 이 단계가
  // 실패해도 주문 자체는 이미 생성됐으니 등록을 막지 않되, 조용히 묻히지
  // 않도록 상세 화면으로 경고 메시지를 실어 보낸다.
  const paperCalcWarning = await attachPaperCalcToSale(supabase, salesOrderId, paperCalc, locationStockWarning);

  // 할일 가져오기로 채웠던 할일들의 매출 방향을 완료 처리한다. 등록이 실제로
  // 성공한 이 시점에만 찍는다 — 가져오기만 하고 등록을 취소하면 남아있어야 한다.
  if (importedTodoIdsRaw) {
    try {
      const todoIds = JSON.parse(importedTodoIdsRaw);
      if (Array.isArray(todoIds)) {
        for (const todoId of todoIds) {
          if (typeof todoId === "string" && todoId) {
            await markTodoSideDone(supabase, todoId, "sale", salesOrderId);
          }
        }
      }
    } catch {
      // 무시: 할일 완료 처리는 부가 동작이라 등록 자체를 막지 않는다.
    }
    revalidatePath("/todos");
  }

  revalidatePath("/sales");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/paper-calc");
  revalidatePath("/receivables");
  revalidatePath(`/customers/${customerId}`);
  // 재고 시간축 검사가 '경고' 모드면 저장은 됐지만 예상 재고가 모자라는 날짜가 생겼을 수 있다 — 안내를 띄운다(다른 경고가 있으면 그쪽이 우선).
  // "저장 후 계속 등록"으로 새 입력 화면으로 넘어가는 경로에서도 같은 안내를 잃지 않도록 같은 경고를 같이 넘긴다.
  const createWarning = extrasWarning ?? paperCalcWarning ?? (await stockTimelineWarning(supabase, `sales_order:${salesOrderId}`));
  if (continueNew) {
    return { redirectTo: `/sales/new?saved=${salesOrderId}${createWarning ? `&warning=${encodeURIComponent(createWarning)}` : ""}` };
  }
  return {
    redirectTo: createWarning
      ? `/sales/${salesOrderId}?warning=${encodeURIComponent(createWarning)}`
      : `/sales/${salesOrderId}`,
  };
}

// 발행된 세금계산서가 있는 매출을 지우면 계산서 기록(홈택스에 보낸 것 포함)이 cascade로 같이 사라지고,
// 금액을 고치면 계산서는 옛 금액 그대로 남아 어긋난다 — 삭제는 막고 수정은 경고를 띄운다.
// 조회가 실패하면 null — "0건"으로 착각해 삭제가 통과하면 홈택스에 보낸 계산서 기록까지 cascade 로 사라진다(감사에서 발견). 호출부는 null 이면 삭제를 막는다.
async function countIssuedTaxInvoices(supabase: Awaited<ReturnType<typeof createClient>>, salesOrderIds: string[]): Promise<number | null> {
  let total = 0;
  for (const idChunk of chunkIds(salesOrderIds)) {
    const { count, error } = await supabase
      .from("tax_invoices")
      .select("id", { count: "exact", head: true })
      .in("sales_order_id", idChunk);
    if (error) return null;
    total += count ?? 0;
  }
  return total;
}
const ISSUED_INVOICE_UNKNOWN_MESSAGE = "세금계산서 발행 여부를 확인하지 못해 삭제를 중단했습니다. 잠시 뒤 다시 시도해 주세요.";

const ISSUED_INVOICE_DELETE_MESSAGE =
  "세금계산서가 발행된 매출은 삭제할 수 없습니다 — 계산서 기록이 함께 사라지기 때문입니다. 먼저 수정세금계산서(취소)를 발행해주세요.";
const ISSUED_INVOICE_UPDATE_WARNING =
  "이 매출에는 발행된 세금계산서가 있습니다. 금액·수량을 바꿨다면 수정세금계산서를 발행해 맞춰주세요.";

export async function updateSale(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  const customerId = String(formData.get("customer_id") ?? "");
  const warehouseId = String(formData.get("warehouse_id") ?? "");
  const orderDate = String(formData.get("order_date") ?? "");
  const memo = String(formData.get("memo") ?? "") || null;
  const paymentMethod = String(formData.get("payment_method") ?? "") || null;
  const deliveryMethod = String(formData.get("delivery_method") ?? "") || null;
  const docNo = parseDocNo(String(formData.get("doc_no") ?? ""));
  const isReturn = formData.get("is_return") === "1";
  const returnReason = isReturn ? String(formData.get("return_reason") ?? "") || null : null;
  const isCarryover = formData.get("is_carryover") === "1";
  const taxType = String(formData.get("tax_type") ?? "") || "과세";
  const evidenceType = String(formData.get("evidence_type") ?? "") || null;
  const isSample = formData.get("is_sample") === "1";
  const items = parseItems(String(formData.get("items") ?? "[]"));
  const locationAllocations = parseAllocationChoices(String(formData.get("location_allocations") ?? ""));
  // 목록에서 검색/필터를 걸어둔 채로 상세 → 수정으로 들어왔으면, 저장 후
  // 상세가 아니라 그 목록으로 돌아간다.
  const back = String(formData.get("back") ?? "") || undefined;

  if (!id || !customerId || !warehouseId || !orderDate) {
    return { error: "출고처, 창고, 거래일자를 모두 입력해주세요." };
  }
  if (!items) {
    return { error: "품목 정보를 처리하지 못했습니다." };
  }
  if (items.length === 0) {
    return { error: "품목을 1개 이상 선택하고 수량을 입력해주세요." };
  }
  if (isSample) {
    for (const item of items) item.unitPrice = 0;
  }

  const supabase = await createClient();
  const user = await getUser();

  // 헤더 수정 + 기존 재고 되돌리기 + 품목 교체 + 새 재고 반영을 DB 함수
  // 하나로 묶어 원자적으로 처리한다 — createSale과 같은 이유로, 이전에는
  // 이 단계들을 개별 요청으로 보내서 중간(특히 "새 품목 삽입")에 실패하면
  // 헤더/재고는 이미 바뀌었는데 품목이 0개로 남는 불일치가 생길 수 있었다.
  const updateArgs = {
    p_id: id,
    p_customer_id: customerId,
    p_warehouse_id: warehouseId,
    p_order_date: orderDate,
    p_memo: memo,
    p_updated_by: user?.id ?? null,
    p_items: items.map((item) => ({
      productId: item.productId || null,
      customName: item.productId ? null : item.customName || null,
      spec: item.spec || null,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      remark: item.remark || null,
      lotNumber: item.lotNumber ? normalizeLotNumber(item.lotNumber) : null,
      sourcePurchaseItemId: item.productId ? item.sourcePurchaseItemId || null : null,
    })),
    p_payment_method: paymentMethod,
    p_delivery_method: deliveryMethod,
    p_doc_no: docNo,
    p_is_return: isReturn,
    p_return_reason: returnReason,
    p_is_carryover: isCarryover,
    p_tax_type: taxType,
    p_evidence_type: evidenceType,
    p_is_sample: isSample,
  };
  const { error, extrasWarning: updateExtrasWarning } = await saveSaleWithExtras(supabase, "update", updateArgs, items, () => supabase.rpc("update_sale_with_items", updateArgs));

  if (error) {
    return { error: docNoErrorMessage(error, docNo) ?? `매출 거래 수정에 실패했습니다: ${error.message}` };
  }

  await saveInputFormulas(supabase, "sales_order", id, items);

  // 이 건 때문에 위치별 재고에 반영했던 이전 내용을 정확히 되돌린 뒤,
  // 방금 수정한 새 품목/수량 기준으로 다시 반영한다.
  await reverseOrderLocationStock(supabase, "sale", id);
  const itemsWithProduct = items.filter((item) => item.productId);
  const locationStockWarning = await applyOrderLocationStock(supabase, {
    orderType: "sale",
    orderId: id,
    warehouseId,
    items: itemsWithProduct.map((item) => ({ productId: item.productId, quantity: item.quantity })),
    direction: isReturn ? "in" : "out",
    allocationChoices: locationAllocations,
  });

  const priceResults = await Promise.all(
    items
      .filter((item) => item.productId && !isSample)
      .map((item) =>
      supabase.from("customer_product_prices").upsert(
        {
          customer_id: customerId,
          product_id: item.productId,
          unit_price: item.unitPrice,
        },
        { onConflict: "customer_id,product_id" }
      )
    )
  );
  for (const { error: priceError } of priceResults) {
    if (priceError) console.error("거래처 단가 캐시 갱신 실패:", priceError.message);
  }

  revalidatePath("/sales");
  revalidatePath(`/sales/${id}`);
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/receivables");
  revalidatePath(`/customers/${customerId}`);
  if (back && !updateExtrasWarning) {
    return { redirectTo: resolveListHref("/sales", back) };
  }
  const updateWarning =
    updateExtrasWarning ??
    locationStockWarning ??
    ((await countIssuedTaxInvoices(supabase, [id])) !== 0 ? ISSUED_INVOICE_UPDATE_WARNING : null) ??
    (await stockTimelineWarning(supabase, `sales_order:${id}`));
  return {
    redirectTo: updateWarning ? `/sales/${id}?warning=${encodeURIComponent(updateWarning)}` : `/sales/${id}`,
  };
}

export async function deleteSale(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  if (!id) {
    return { error: "잘못된 요청입니다." };
  }

  const supabase = await createClient();
  const user = await getUser();

  const issuedCount = await countIssuedTaxInvoices(supabase, [id]);
  if (issuedCount === null) return { error: ISSUED_INVOICE_UNKNOWN_MESSAGE };
  if (issuedCount > 0) {
    return { error: ISSUED_INVOICE_DELETE_MESSAGE };
  }

  const { data: order } = await supabase.from("sales_orders").select("customer_id").eq("id", id).maybeSingle();

  // 주문 삭제 + 재고 되돌리기를 DB 함수 하나로 묶어 원자적으로 처리한다.
  // 이전에는 두 단계를 개별 요청으로 보내서, 삭제는 성공했는데 그 다음
  // 재고 되돌리기가 실패하면 거래 기록은 사라졌지만 재고 수량은 틀어진
  // 채로 남는 문제가 있었다.
  const { error } = await supabase.rpc("delete_sale_with_items", {
    p_id: id,
    p_deleted_by: user?.id ?? null,
  });

  if (error) {
    await logOperationFailure(supabase, {
      code: classifyOrderDeleteError("sale", error.message),
      messageKo: error.message,
      action: "sale_delete",
      entityType: "sales_order",
      entityId: id,
      detail: error.message,
    });
    return { error: `삭제에 실패했습니다: ${error.message}` };
  }

  await reverseOrderLocationStock(supabase, "sale", id);

  revalidatePath("/sales");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/receivables");
  if (order?.customer_id) revalidatePath(`/customers/${order.customer_id}`);
  redirect("/sales");
}

// 직납(매입+매출 동시등록) 묶음 삭제 — 짝인 매출·매입 전표를 한 번에 지운다(DB 함수 하나로 원자 처리).
// 한쪽만 지우고 싶으면 각 전표의 일반 [삭제]를 쓴다. 세금계산서가 발행된 매출은 일반 삭제와 똑같이 막는다.
export async function deleteDirectGroup(_prevState: FormState, formData: FormData): Promise<FormState> {
  const groupId = String(formData.get("id") ?? "");
  if (!groupId) return { error: "잘못된 요청입니다." };

  const supabase = await createClient();
  const user = await getUser();

  const [{ data: sale }, { data: purchase }] = await Promise.all([
    supabase.from("sales_orders").select("id, customer_id").eq("direct_group_id", groupId).maybeSingle(),
    supabase.from("purchase_orders").select("id, supplier_id").eq("direct_group_id", groupId).maybeSingle(),
  ]);
  if (!sale && !purchase) return { error: "직납 묶음을 찾을 수 없습니다. 이미 삭제됐을 수 있습니다." };

  const groupIssued = sale ? await countIssuedTaxInvoices(supabase, [sale.id]) : 0;
  if (groupIssued === null) return { error: ISSUED_INVOICE_UNKNOWN_MESSAGE };
  if (groupIssued > 0) {
    return { error: ISSUED_INVOICE_DELETE_MESSAGE };
  }

  const { error } = await supabase.rpc("delete_direct_group", { p_group_id: groupId, p_deleted_by: user?.id ?? null });
  if (error) {
    await logOperationFailure(supabase, {
      code: classifyOrderDeleteError("sale", error.message),
      messageKo: error.message,
      action: "direct_group_delete",
      entityType: "sales_order",
      entityId: sale?.id ?? purchase?.id ?? groupId,
      detail: error.message,
    });
    return { error: `삭제에 실패했습니다: ${error.message}` };
  }

  if (sale) await reverseOrderLocationStock(supabase, "sale", sale.id);
  if (purchase) await reverseOrderLocationStock(supabase, "purchase", purchase.id);

  for (const path of ["/sales", "/purchases", "/inventory", "/dashboard", "/receivables", "/payables"]) revalidatePath(path);
  if (sale?.customer_id) revalidatePath(`/customers/${sale.customer_id}`);
  if (purchase?.supplier_id) revalidatePath(`/suppliers/${purchase.supplier_id}`);
  redirect("/sales");
}

// 직납 묶음 해제 — 두 전표(매출·매입)는 그대로 두고 "묶음" 연결만 끊는다. 잘못 묶어서 만들었을 때 삭제보다 안전한 탈출구.
// 재고·원가·출처 입고분 기록은 건드리지 않는다(DB 함수 unlink_direct_group). 해제한 뒤에는 각 전표가 일반 전표처럼 수정·삭제된다.
export async function unlinkDirectGroup(_prevState: FormState, formData: FormData): Promise<FormState> {
  const groupId = String(formData.get("id") ?? "");
  if (!groupId) return { error: "잘못된 요청입니다." };
  const user = await getUser();
  if (!user) return { error: "로그인이 필요합니다." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("unlink_direct_group", { p_group_id: groupId });
  if (error) return { error: `묶음 해제에 실패했습니다: ${error.message}` };
  for (const path of ["/sales", "/purchases"]) revalidatePath(path);
  revalidatePath("/sales/[id]", "page");
  revalidatePath("/purchases/[id]", "page");
  return { success: "묶음을 해제했습니다. 두 전표는 각각 일반 전표로 남습니다." };
}

// 목록에서 여러 건을 체크박스로 골라 한 번에 삭제한다. 각 건은
// delete_sale_with_items로 개별적으로 원자 처리되므로(주문 삭제 + 재고
// 되돌리기), 일부만 실패해도 나머지는 정상 삭제된 채로 남는다 — 실패한
// 건이 있으면 몇 건이 실패했는지만 알려준다.
export async function bulkDeleteSales(_prevState: FormState, formData: FormData): Promise<FormState> {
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

  const bulkIssued = await countIssuedTaxInvoices(supabase, ids);
  if (bulkIssued === null) return { error: ISSUED_INVOICE_UNKNOWN_MESSAGE };
  if (bulkIssued > 0) {
    return { error: `선택한 매출 중 세금계산서가 발행된 건이 있어 삭제할 수 없습니다. 해당 건을 제외하거나 먼저 수정세금계산서(취소)를 발행해주세요.` };
  }

  const { data: orders } = await selectInChunks(ids, (idChunk) => supabase.from("sales_orders").select("customer_id").in("id", idChunk));

  const results = await Promise.all(
    ids.map((id) => supabase.rpc("delete_sale_with_items", { p_id: id, p_deleted_by: user?.id ?? null }))
  );
  const failCount = results.filter((r) => r.error).length;

  await Promise.all(
    results
      .map((r, i) => ({ r, id: ids[i] }))
      .filter(({ r }) => r.error)
      .map(({ r, id }) =>
        logOperationFailure(supabase, {
          code: classifyOrderDeleteError("sale", r.error!.message),
          messageKo: r.error!.message,
          action: "sale_delete_bulk",
          entityType: "sales_order",
          entityId: id,
          detail: r.error!.message,
        }),
      ),
  );

  await Promise.all(
    ids
      .filter((_, i) => !results[i].error)
      .map((id) => reverseOrderLocationStock(supabase, "sale", id)),
  );

  revalidatePath("/sales");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/receivables");
  for (const customerId of new Set((orders ?? []).map((o) => o.customer_id))) {
    revalidatePath(`/customers/${customerId}`);
  }

  if (failCount > 0) {
    return { error: `${ids.length - failCount}건 삭제, ${failCount}건 실패했습니다.` };
  }
  return { success: `${ids.length}건 삭제했습니다.` };
}

// 계산서(세금계산서) 발행 — 예전엔 이 두 액션이 발행일자/번호만 수기로
// 남기는 "상태관리"였는데, 이제 실제 세금계산서 내용(품목별 공급가액/
// 세액 등)을 기록하는 /sales/[id]/tax-invoice 화면
// (components/tax-invoice-form.tsx, .../tax-invoice/actions.ts의
// createTaxInvoice/cancelTaxInvoice)으로 옮겼다 — sales_orders.invoice_*
// 컬럼은 그 액션들이 계속 갱신해서 이 화면/목록이 보는 값은 그대로다.

// 할일 등록 화면의 "매출에서 불러오기" — 특정 거래일자의 매출 품목(반품 제외)을 불러온다. 매입 쪽(getPurchaseItemsForDate)과 같은 모양으로 돌려준다.
export async function getSaleItemsForDate(date: string): Promise<ImportableOrderItem[]> {
  if (!date) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("sales_order_items")
    .select(
      "id, product_id, quantity, spec, lot_number, sales_order_id, products(sku, name, spec, unit), sales_orders!inner(order_date, is_return, customer_id, customers(name))"
    )
    .eq("sales_orders.order_date", date)
    .eq("sales_orders.is_return", false)
    .order("created_at", { ascending: true })
    .order("line_no", { ascending: true });
  // 직접입력(품목 미연결) 줄은 할일 품목으로 옮길 수 없어 제외한다.
  return (data ?? [])
    .filter((item): item is typeof item & { product_id: string } => item.product_id !== null)
    .map((item) => ({
      id: item.id,
      orderId: item.sales_order_id,
      productId: item.product_id,
      productName: item.products?.name ?? "상품 미상",
      sku: item.products?.sku ?? "",
      spec: item.spec || item.products?.spec || "",
      quantity: item.quantity,
      unit: item.products?.unit ?? "",
      lotNumber: item.lot_number ?? "",
      partnerId: item.sales_orders?.customer_id ?? "",
      partnerName: item.sales_orders?.customers?.name ?? "거래처 미상",
    }));
}
