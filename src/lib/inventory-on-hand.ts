import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { todayKstStr } from "@/lib/kst-date";
import { stockBreakdown, sumPendingByProduct, type PendingStock } from "@/lib/pending-stock";

// 재고 실사(화면·QR 스캔·인쇄용 실사표)가 "전산 재고"로 쓰는 값 = 오늘까지의 실재고.
// inventory.quantity 는 오늘 뒤 날짜로 미리 입력한 입출고(예: 12/8 입고 예정)까지 합친 값이라, 물건을 직접 센 수와 비교하면 예정분만큼 차이가 나는 것처럼 보인다.
// 실사 저장 쪽(submitStockCount)은 이미 "오늘까지의 원장 잔량"을 기준으로 차이를 계산하므로, 화면도 같은 기준(실재고)으로 맞춘다.
export type OnHandBase = { pendingByProduct: Map<string, PendingStock> };

/** 이 창고의 "아직 날짜가 안 된" 입출고를 품목별로 모은다. */
export async function loadWarehousePending(supabase: SupabaseClient<Database>, warehouseId: string): Promise<Map<string, PendingStock>> {
  if (!warehouseId) return new Map();
  const rows = await fetchAllRows<{ product_id: string; type: string; quantity: number; reference: string | null }>((from, to) =>
    supabase
      .from("inventory_transactions")
      .select("product_id, type, quantity, reference")
      .eq("warehouse_id", warehouseId)
      .gt("transaction_date", todayKstStr())
      .order("id", { ascending: true })
      .range(from, to),
  );
  return sumPendingByProduct(rows);
}

/** 장부 재고(미래 전표 포함) → 실사 기준 수량(실재고)과 예정분. */
export function onHandFor(bookQuantity: number, pending: PendingStock | undefined) {
  const b = stockBreakdown(bookQuantity, pending);
  return { onHand: b.onHand, pendingIn: b.pendingIn, pendingOut: b.pendingOut };
}
