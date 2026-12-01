"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import type { FormState } from "@/components/form-message";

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
