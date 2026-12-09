"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import { isUuid } from "@/lib/is-uuid";
import { loadExcessOf, loadReconcileCandidates, loadReconcileTargets } from "@/lib/reconcile-data";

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

export type SettlementPreview = { productCount: number; reducedQuantity: number; shortfallLines: number; ackRows: number; fingerprint: string; targetIds: string[] };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REVALIDATE = ["/inventory/reconcile", "/inventory/shortfalls", "/inventory/data-check", "/inventory"];

// 정리 기준일 미리보기 — 정합할 품목·차감 수량 / 경고에서 빠질 입고 전 출고 줄 수 / 확인함 처리될 점검 참고 항목 수. 읽기만 한다(관리자 확인은 DB 함수).
// 무거운 계산은 모두 작은 요청으로 나눈다(정합량은 품목 10개씩, 나머지는 요청 따로) — 요청마다 따로 시간 제한을 받아 한 요청이 몰려 멈추지 않는다.
export async function previewSettlement(cutoff: string): Promise<{ error: string } | { preview: SettlementPreview }> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!DATE_RE.test(cutoff)) return { error: "기준일을 날짜로 입력해 주세요." };
  const supabase = await createClient();
  const [targets, fp, sf, ack] = await Promise.all([
    loadReconcileTargets(supabase, { after: cutoff, details: false }),
    callRpc(supabase, "settlement_fingerprint"),
    callRpc(supabase, "settlement_shortfall_count", { p_cutoff: cutoff }),
    callRpc(supabase, "settle_data_check_acks", { p_reason: "preview", p_apply: false }),
  ]);
  const failed = targets.error ? { message: targets.error } : (fp.error ?? sf.error ?? ack.error);
  if (failed) return { error: toFriendlyDbErrorMessage(failed) ?? `미리보기를 불러오지 못했습니다: ${failed.message}` };
  return {
    preview: {
      productCount: targets.targets.length,
      reducedQuantity: targets.targets.reduce((n, t) => n + t.excess, 0),
      shortfallLines: Number(sf.data ?? 0),
      ackRows: Number(ack.data ?? 0),
      fingerprint: String(fp.data ?? ""),
      targetIds: targets.targets.map((t) => t.productId),
    },
  };
}

// 정리 기준일 선언은 3단계다(시작 → 품목별 정합 → 마무리) — 품목이 많아도 한 번의 요청이 시간 제한에 걸리지 않게 화면이 나눠서 부른다.
// 1) 시작: 미리보기 이후 재고·입고분이 바뀌었으면 DB 가 거절한다(싼 지문 비교). 정합할 품목 id 목록을 돌려준다(화면이 이 목록을 조금씩 나눠 보낸다).
export async function beginSettlement(cutoff: string, expected: SettlementPreview): Promise<{ error: string } | { id: string; targetIds: string[] }> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!DATE_RE.test(cutoff)) return { error: "기준일을 날짜로 입력해 주세요." };
  const supabase = await createClient();
  const begun = await callRpc(supabase, "begin_settlement", {
    p_cutoff: cutoff,
    p_fingerprint: expected.fingerprint,
    p_products: expected.productCount,
    p_quantity: expected.reducedQuantity,
    p_shortfall_lines: expected.shortfallLines,
  });
  if (begun.error) return { error: toFriendlyDbErrorMessage(begun.error) ?? `기준일을 시작하지 못했습니다: ${begun.error.message}` };
  revalidatePath("/inventory/reconcile");
  return { id: String(begun.data), targetIds: expected.targetIds };
}

// 진행 중인 선언을 이어서 할 때 — 후보 품목 id(싼 조회). 정합할 것이 없는 품목은 정합 단계에서 DB 가 건너뛴다.
export async function resumeSettlementTargets(): Promise<{ error: string } | { targetIds: string[] }> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  const supabase = await createClient();
  const cand = await loadReconcileCandidates(supabase);
  if (cand.error) return { error: `품목을 불러오지 못했습니다: ${cand.error}` };
  return { targetIds: cand.candidates.map((c) => c.productId) };
}

// 2) 품목별 정합 — 한 번에 몇 품목만(최대 20). 정합량은 DB 가 다시 계산해 쓴다(0이면 건너뜀). 하나라도 실패하면 거기서 멈추고 이유를 돌려준다(이미 한 것은 [이어서 적용]·[되돌리기]로 다룬다).
export async function settleChunk(id: string, productIds: string[]): Promise<{ error: string } | { done: number }> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!isUuid(id) || !Array.isArray(productIds) || productIds.length > 20 || productIds.some((p) => !isUuid(p))) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  let done = 0;
  for (const productId of productIds) {
    const { error } = await callRpc(supabase, "apply_fifo_reconcile", { p_product_id: productId, p_expected_excess: null, p_settlement_id: id });
    if (error) return { error: toFriendlyDbErrorMessage(error) ?? `정합하지 못했습니다: ${error.message}` };
    done += 1;
  }
  return { done };
}

// 3) 마무리 — 정합이 다 끝났는지 후보를 나눠 확인한 뒤(남았으면 거절) 확인함 처리를 한다. 전체를 한 요청에서 다시 계산하지 않는다.
export async function finishSettlement(id: string, cutoff: string): Promise<ReconcileResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!isUuid(id)) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  const cand = await loadReconcileCandidates(supabase);
  if (cand.error) return { error: `마무리 전 확인에 실패했습니다: ${cand.error}` };
  const ex = await loadExcessOf(supabase, cand.candidates.map((c) => c.productId), null);
  if (ex.error) return { error: `마무리 전 확인에 실패했습니다: ${ex.error}` };
  const left = [...ex.excess.values()].filter((v) => v > 0).length;
  if (left > 0) return { error: `아직 정합하지 못한 품목이 ${left}개 있습니다. [이어서 적용]을 눌러 주세요.` };
  const { error } = await callRpc(supabase, "finish_settlement", { p_id: id });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `기준일을 마무리하지 못했습니다: ${error.message}` };
  for (const path of REVALIDATE) revalidatePath(path);
  return { success: `${cutoff} 이전 기록을 확정했습니다.` };
}

export async function undoSettlement(id: string): Promise<ReconcileResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!isUuid(id)) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  const { error } = await callRpc(supabase, "undo_settlement", { p_id: id });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `되돌리지 못했습니다: ${error.message}` };
  for (const path of REVALIDATE) revalidatePath(path);
  return { success: "정리 기준일을 되돌렸습니다." };
}
