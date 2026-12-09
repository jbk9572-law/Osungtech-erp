import type { createClient } from "@/lib/supabase/server";

// 창고 전체 기준 재고실사의 공용 부품 — 재고 실사 화면(submitStockCount)과 "삭제된 전표 기록 실제 수량 입력"이 같은 규칙으로 차이를 계산·기록한다.
type Supabase = Awaited<ReturnType<typeof createClient>>;

export type WarehouseCountRow = { productId: string; countedQuantity: number };
export type WarehouseCountDelta = WarehouseCountRow & { delta: number };

/**
 * 차이 = 실사 수량 − "지금까지의 진짜 장부 잔량"(get_ledger_opening_balance). 캐시가 밀려 있어도 조정 수량이 실제 변동과 맞는다.
 * p_before 는 오늘 거래까지 모두 포함하도록 내일로 둔다. 잔량을 못 읽은 품목이 하나라도 있으면 0으로 보고 저장하지 않도록 error 를 돌려준다.
 */
export async function loadWarehouseCountDeltas(
  supabase: Supabase,
  warehouseId: string,
  rows: WarehouseCountRow[],
): Promise<{ error?: string; deltas: WarehouseCountDelta[]; balances: Map<string, number> }> {
  const tomorrowIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const balances = new Map<string, number>();
  const failed: string[] = [];
  await Promise.all(
    rows.map(async (r) => {
      const { data, error } = await supabase.rpc("get_ledger_opening_balance", {
        p_product_id: r.productId,
        p_warehouse_id: warehouseId,
        p_before: tomorrowIso,
      });
      if (error) {
        console.error("원장 잔량 조회 실패:", error.message);
        failed.push(r.productId);
        return;
      }
      balances.set(r.productId, Number(data ?? 0));
    }),
  );
  if (failed.length > 0) {
    return { error: `재고 잔량을 확인하지 못한 품목이 ${failed.length}개 있어 저장하지 않았습니다. 잠시 뒤 다시 시도해 주세요.`, deltas: [], balances };
  }
  return {
    deltas: rows.map((r) => ({ ...r, delta: r.countedQuantity - (balances.get(r.productId) ?? 0) })),
    balances,
  };
}

/**
 * 재고실사 조정 한 줄. counted_absolute_quantity 는 "이 시점에 확정한 절대 수량"이라 장부 잔량 계산이 이 줄을 새 기준점으로 삼는다
 * (창고 전체 기준 실사만 해당 — 위치별 실사는 앵커를 쓰지 않는다). 컬럼은 numeric(마이그레이션 284)이라 소수 수량도 받는다.
 */
export function countAdjustmentRow(args: { productId: string; warehouseId: string; delta: number; countedQuantity: number; reference: string; note: string; userId: string | null }) {
  return {
    product_id: args.productId,
    warehouse_id: args.warehouseId,
    type: "adjustment" as const,
    quantity: args.delta,
    counted_absolute_quantity: args.countedQuantity,
    reference: args.reference,
    note: args.note,
    created_by: args.userId,
  };
}
