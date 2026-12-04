"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import type { FormState } from "@/components/form-message";

// 생성된 DB 타입에 아직 없는 새 함수(마이그레이션 308) — 이 파일에서만 타입 없이 부른다.
type RpcCall = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
const callRpc = (supabase: Awaited<ReturnType<typeof createClient>>, fn: string, args?: Record<string, unknown>) => (supabase as unknown as RpcCall).rpc(fn, args);

// 데이터 점검 화면의 버튼 두 개. 점검 자체는 읽기만 하고(결과는 이력으로 남는다), 바로잡기는 날짜 어긋남 하나뿐 —
// 나머지는 사람이 판단한다. 권한(관리자만 바로잡기)은 DB 함수가 최종으로 막는다.
export async function runDataChecks(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("run_data_checks");
  if (error) {
    return { error: toFriendlyDbErrorMessage(error) ?? `데이터 점검에 실패했습니다: ${error.message}` };
  }
  revalidatePath("/inventory/data-check");
  return { success: "검사를 마쳤습니다." };
}

export async function fixOrderDateMismatches(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fix_order_date_mismatches");
  if (error) {
    return { error: toFriendlyDbErrorMessage(error) ?? `날짜 바로잡기에 실패했습니다: ${error.message}` };
  }
  // 고친 항목이 정말 0건이 됐는지 바로 다시 검사해서 보여준다("고쳤다"는 말만 하지 않는다).
  const { error: recheckError } = await supabase.rpc("run_data_checks");
  if (recheckError) {
    return { error: `날짜는 바로잡았지만 다시 검사하지 못했습니다: ${recheckError.message}` };
  }
  revalidatePath("/inventory/data-check");
  revalidatePath("/inventory");
  return { success: `입출고 기록 날짜 ${data ?? 0}건을 바로잡고 다시 검사했습니다.` };
}

// 저장 재고(캐시)를 입출고 기록 합계에 맞춘다 — 기존 recalculate_inventory_cache(관리자 전용) 그대로, 끝나면 바로 다시 검사한다.
export async function recalculateAndRecheck(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("recalculate_inventory_cache");
  if (error) {
    return { error: toFriendlyDbErrorMessage(error) ?? `저장 재고 재계산에 실패했습니다: ${error.message}` };
  }
  const { error: recheckError } = await supabase.rpc("run_data_checks");
  if (recheckError) {
    return { error: `재계산은 했지만 다시 검사하지 못했습니다: ${recheckError.message}` };
  }
  revalidatePath("/inventory/data-check");
  revalidatePath("/inventory");
  revalidatePath("/inventory/count");
  return { success: `저장 재고 ${Array.isArray(data) ? data.length : 0}건을 기록 합계에 맞추고 다시 검사했습니다.` };
}

// 옛 직납(묶음 번호가 없던 '매입+매출 동시등록')의 확실한 1:1 짝에만 묶음 번호를 붙인다 — 재고·금액은 안 바꾸고, 관리자 전용·이력 기록은 DB 함수가 한다.
// 끝나면 바로 다시 검사해서 화면의 숫자와 맞춘다.
export async function applyLegacyDirectGroups(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_direct_group_legacy");
  if (error) {
    return { error: toFriendlyDbErrorMessage(error) ?? `묶음 번호 붙이기에 실패했습니다: ${error.message}` };
  }
  const { error: recheckError } = await supabase.rpc("run_data_checks");
  if (recheckError) {
    return { error: `묶음 번호는 붙였지만 다시 검사하지 못했습니다: ${recheckError.message}` };
  }
  revalidatePath("/inventory/data-check");
  revalidatePath("/sales");
  revalidatePath("/purchases");
  return { success: `옛 직납 ${data ?? 0}쌍에 묶음 번호를 붙이고 다시 검사했습니다.` };
}

// 재고 시간축 검사 "관리자 예외 승인" — 차단 정책인 회사에서 급한 판매를 잠깐 풀어 준다. 관리자 권한·사유·시간 범위는 DB 함수가 다시 확인한다(마이그레이션 305).
export async function grantStockTimelineOverride(_prev: FormState, formData: FormData): Promise<FormState> {
  const reason = String(formData.get("reason") ?? "").trim();
  const minutes = Number(formData.get("minutes") ?? 10);
  if (reason.length < 2) return { error: "예외 승인 사유를 적어 주세요." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("grant_stock_timeline_override", { p_reason: reason, p_minutes: minutes });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `예외 승인에 실패했습니다: ${error.message}` };
  revalidatePath("/inventory/data-check");
  return { success: `${minutes}분 동안 재고 부족 저장을 허용합니다. 허용된 저장은 사유와 함께 기록됩니다.` };
}

// 삭제된 전표에 남은 입출고 기록 정리 — 되돌림 기록을 더해 합을 0으로(기록은 지우지 않는다). 관리자 전용·이력 기록은 DB 함수가 한다.
// 그 재고가 이미 쓰여 되돌릴 수 없는 건은 건너뛰고 건수로 알린다. 끝나면 바로 다시 검사해서 화면의 숫자와 맞춘다.
export async function fixOrphanOrderTransactions(_prev: FormState, _formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await callRpc(supabase, "fix_orphan_order_transactions");
  if (error) {
    return { error: toFriendlyDbErrorMessage(error) ?? `잔여 기록 정리에 실패했습니다: ${error.message}` };
  }
  const { error: recheckError } = await supabase.rpc("run_data_checks");
  if (recheckError) {
    return { error: `정리는 했지만 다시 검사하지 못했습니다: ${recheckError.message}` };
  }
  const r = (data ?? {}) as { fixed?: number; skipped?: number };
  revalidatePath("/inventory/data-check");
  revalidatePath("/inventory");
  const skipped = r.skipped ?? 0;
  return {
    success: `삭제된 전표에 남은 기록 ${r.fixed ?? 0}건을 정리하고 다시 검사했습니다.${skipped > 0 ? ` 재고가 이미 쓰여 ${skipped}건은 건너뛰었습니다(그 품목의 입출고내역에서 확인해 주세요).` : ""}`,
  };
}

export type AckRow = { product_id: string | null; warehouse_id: string | null; ref_id: string | null };

// 참고 항목 [확인함] — 고른 줄을 건수에서 뺀다(오류 항목은 DB 함수가 거절). 끝나면 다시 검사해서 화면 숫자를 맞춘다.
export async function ackDataCheckRows(key: string, rows: AckRow[], reason: string | null): Promise<{ error?: string; success?: string }> {
  const supabase = await createClient();
  const { data, error } = await callRpc(supabase, "ack_data_check_rows", { p_key: key, p_rows: rows, p_reason: reason?.trim() || null });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `확인함 처리에 실패했습니다: ${error.message}` };
  const { error: recheckError } = await supabase.rpc("run_data_checks");
  if (recheckError) return { error: `확인함은 저장했지만 다시 검사하지 못했습니다: ${recheckError.message}` };
  revalidatePath("/inventory/data-check");
  return { success: `${Number(data ?? 0)}건을 확인함으로 표시했습니다.` };
}

// 항목 전체 끄기/켜기 — 켜면 그 항목의 확인함·끄기를 모두 푼다.
export async function setDataCheckItemOff(key: string, off: boolean): Promise<{ error?: string; success?: string }> {
  const supabase = await createClient();
  const { error } = await callRpc(supabase, "set_data_check_item_off", { p_key: key, p_off: off });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `변경에 실패했습니다: ${error.message}` };
  const { error: recheckError } = await supabase.rpc("run_data_checks");
  if (recheckError) return { error: `변경은 저장했지만 다시 검사하지 못했습니다: ${recheckError.message}` };
  revalidatePath("/inventory/data-check");
  return { success: off ? "이 항목을 껐습니다." : "이 항목을 다시 켰습니다(확인함도 모두 풀렸습니다)." };
}
