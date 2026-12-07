"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import { isUuid } from "@/lib/is-uuid";

type RpcCall = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };

export type CleanupResult = { error: string } | { success: string };

// 직접입력 줄 정리 — 고른 줄에 구분(·원가)을 한꺼번에 붙인다(마이그레이션 313의 bulk_set_custom_lines). 권한(관리자·매니저)·마감일·한도는 DB 함수가 최종으로 막는다.
export async function applyCustomLineCleanup(itemIds: string[], kindId: string | null, setCost: boolean, cost: number | null): Promise<CleanupResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!Array.isArray(itemIds) || itemIds.length === 0) return { error: "정리할 줄을 골라 주세요." };
  if (itemIds.length > 500) return { error: "한 번에 500줄까지 정리할 수 있습니다." };
  if (!itemIds.every(isUuid) || (kindId !== null && !isUuid(kindId))) return { error: "잘못된 요청입니다." };
  if (!kindId && !setCost) return { error: "구분이나 원가 중 하나는 지정해 주세요." };
  if (setCost && cost !== null && (!Number.isFinite(cost) || cost < 0)) return { error: "원가는 0 이상으로 적어 주세요." };
  const supabase = await createClient();
  const { data, error } = await (supabase as unknown as RpcCall).rpc("bulk_set_custom_lines", { p_item_ids: itemIds, p_kind: kindId, p_set_cost: setCost, p_cost: cost });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `정리하지 못했습니다: ${error.message}` };
  revalidatePath("/sales/custom-lines");
  revalidatePath("/reports/monthly");
  return { success: `${Number(data ?? 0)}줄을 정리했습니다.` };
}
