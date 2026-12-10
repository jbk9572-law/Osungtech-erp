"use server";

import { revalidatePath } from "next/cache";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import { isSaneNumber, MAX_SANE_QUANTITY } from "@/lib/form-number";
import { countAdjustmentRow, loadWarehouseCountDeltas } from "@/lib/inventory-count-write";
import { requireAdmin } from "@/lib/require-admin";

// 삭제된 전표 기록 — "창고에 실제로 있는 수량"을 입력받아 처리한다. 사용자는 확인함/되돌리기를 고르지 않는다.
//  · 입력 = 지금 장부 잔량  → 재고는 그대로, "실제 수량 확인함"으로 점검 목록에서 뺀다(기존 ack_data_check_rows 재사용).
//  · 입력 ≠ 장부 잔량      → 재고실사와 같은 조정 기록(확정 수량 앵커)을 남긴다. 그 뒤 실사가 있으므로 점검에서 자동으로 빠진다(마이그레이션 324).
// 입력하는 사이 재고가 바뀌었으면(화면에 보인 값과 지금 장부가 다르면) 그 줄은 건너뛰고 알린다.
export type RemnantEntry = {
  productId: string;
  warehouseId: string;
  /** 사용자가 입력한 실제 수량(빈 문자열이면 처리하지 않음) */
  counted: string;
  /** 화면에 보였던 장부 잔량 */
  shownBalance: number;
  /** 이 (품목·창고)에 남은 삭제된 전표 id 들 */
  refIds: string[];
};

type RpcCall = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };

export async function resolveDeletedOrderRemnants(entries: RemnantEntry[]): Promise<{ error?: string; success?: string }> {
  const { supabase, isAdmin, selfId } = await requireAdmin();
  if (!selfId) return { error: "로그인이 필요합니다." };
  if (!isAdmin) return { error: "관리자만 처리할 수 있습니다." };

  const filled = (entries ?? []).filter((e) => e && String(e.counted ?? "").trim() !== "");
  if (filled.length === 0) return { error: "실제 수량을 입력한 줄이 없습니다." };
  if (filled.length > 200) return { error: "한 번에 200줄까지 처리할 수 있습니다." };

  const parsed: (RemnantEntry & { qty: number })[] = [];
  for (const e of filled) {
    const qty = Number(String(e.counted).replace(/,/g, "").trim());
    if (!isSaneNumber(qty, MAX_SANE_QUANTITY) || qty < 0) return { error: "실제 수량은 0 이상의 숫자만 입력할 수 있습니다." };
    parsed.push({ ...e, qty });
  }

  const byWarehouse = new Map<string, typeof parsed>();
  for (const e of parsed) byWarehouse.set(e.warehouseId, [...(byWarehouse.get(e.warehouseId) ?? []), e]);

  const adjustRows: ReturnType<typeof countAdjustmentRow>[] = [];
  const sameEntries: typeof parsed = [];
  let stale = 0;
  const sessionRef = `stock_count:${new Date().toISOString()}`;
  for (const [warehouseId, list] of byWarehouse) {
    const r = await loadWarehouseCountDeltas(supabase, warehouseId, list.map((e) => ({ productId: e.productId, countedQuantity: e.qty })));
    if (r.error) return { error: r.error };
    for (const e of list) {
      const balance = r.balances.get(e.productId) ?? 0;
      if (balance !== e.shownBalance) { stale += 1; continue; }
      const delta = e.qty - balance;
      if (delta === 0) sameEntries.push(e);
      else adjustRows.push(countAdjustmentRow({ productId: e.productId, warehouseId, delta, countedQuantity: e.qty, reference: sessionRef, note: "재고실사: 삭제된 전표 기록 실제 수량 입력", userId: selfId }));
    }
  }

  if (adjustRows.length > 0) {
    const { error } = await supabase.from("inventory_transactions").insert(adjustRows);
    if (error) return { error: `재고 실사 조정 저장에 실패했습니다: ${error.message}` };
    const { error: recalcError } = await supabase.rpc("recalculate_inventory_cache");
    if (recalcError) console.error("실사 후 캐시 자가치유 실패:", recalcError.message);
  }

  if (sameEntries.length > 0) {
    const rows = sameEntries.flatMap((e) => e.refIds.map((ref) => ({ product_id: e.productId, warehouse_id: null, ref_id: ref })));
    const { error } = await (supabase as unknown as RpcCall).rpc("ack_data_check_rows", { p_key: "order_net", p_rows: rows, p_reason: "실제 수량을 확인함(재고 그대로)" });
    if (error) return { error: toFriendlyDbErrorMessage(error) ?? `확인 처리에 실패했습니다: ${error.message}` };
  }

  const { error: recheckError } = await supabase.rpc("run_data_checks");
  revalidatePath("/inventory/count");
  revalidatePath("/inventory/data-check");
  revalidatePath("/inventory");
  const parts = [`재고 변경 ${adjustRows.length}건`, `재고 그대로 확인 ${sameEntries.length}건`];
  if (stale > 0) parts.push(`그 사이 재고가 바뀌어 건너뜀 ${stale}건(새로 고친 뒤 다시 입력해 주세요)`);
  return { success: `처리했습니다 — ${parts.join(" · ")}.${recheckError ? " (다시 검사는 못 했습니다.)" : ""}` };
}
