"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import { isUuid } from "@/lib/is-uuid";

// 생성된 DB 타입에 아직 없는 새 함수(마이그레이션 317) — 이 파일에서만 타입 없이 부른다.
type RpcResult = { data: unknown; error: { message: string } | null };
type RpcCall = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<RpcResult> };
const callRpc = (supabase: Awaited<ReturnType<typeof createClient>>, fn: string, args?: Record<string, unknown>) => (supabase as unknown as RpcCall).rpc(fn, args);

export type ReconcileLot = {
  purchaseItemId: string;
  purchaseDate: string;
  docNo: number | null;
  supplierName: string | null;
  unitCost: number;
  remaining: number;
  reduce: number;
};

type PlanRow = {
  purchase_order_item_id: string;
  purchase_date: string;
  doc_no: number | null;
  supplier_name: string | null;
  unit_cost: number | string;
  remaining_quantity: number | string;
  reduce_quantity: number | string;
};

// 한 품목의 정합 계획(어느 입고분에서 얼마를 빼는지). 패널을 열 때만 불러온다 — 목록에서 전 품목의 계획을 받지 않는다.
// id 는 "품목id|정리할양" — 정합 뒤 양이 바뀌면 같은 품목이라도 다시 불러오게 한다.
export async function loadReconcilePlan(key: string): Promise<ReconcileLot[] | null> {
  const productId = key.split("|")[0];
  if (!(await getUser()) || !isUuid(productId)) return null;
  try {
    const supabase = await createClient();
    const { data, error } = await callRpc(supabase, "fifo_reconcile_plan", { p_product_id: productId });
    if (error) return null;
    return ((data ?? []) as PlanRow[]).map((r) => ({
      purchaseItemId: r.purchase_order_item_id,
      purchaseDate: r.purchase_date,
      docNo: r.doc_no,
      supplierName: r.supplier_name,
      unitCost: Number(r.unit_cost),
      remaining: Number(r.remaining_quantity),
      reduce: Number(r.reduce_quantity),
    }));
  } catch {
    return null;
  }
}

export type ReconcileResult = { error: string } | { success: string };

// 옛 입고분 정합 적용 — 입고분 남은 수량과 소진 기록만 바뀌고 재고 수량·판매 금액·세금계산서는 그대로다. 관리자 검사·변경 감지는 DB 함수가 한다.
export async function applyReconcile(productId: string, expectedExcess: number): Promise<ReconcileResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!isUuid(productId) || !Number.isFinite(expectedExcess) || expectedExcess <= 0) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  const { error } = await callRpc(supabase, "apply_fifo_reconcile", { p_product_id: productId, p_expected_excess: expectedExcess });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `정합하지 못했습니다: ${error.message}` };
  revalidatePath("/inventory/reconcile");
  revalidatePath("/inventory");
  return { success: "정합했습니다. 앞으로의 판매는 남은 입고분부터 원가를 가져갑니다." };
}

export async function undoReconcile(batchId: string): Promise<ReconcileResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!isUuid(batchId)) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  const { error } = await callRpc(supabase, "undo_fifo_reconcile", { p_batch_id: batchId });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `되돌리지 못했습니다: ${error.message}` };
  revalidatePath("/inventory/reconcile");
  revalidatePath("/inventory");
  return { success: "정합을 되돌렸습니다. 입고분 남은 수량이 이전 상태로 돌아갔습니다." };
}
