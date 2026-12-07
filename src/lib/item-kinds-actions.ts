"use server";

import { createClient, getUser } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";

// 출고 등록 줄 옵션에서 새 구분을 바로 추가한다(마이그레이션 313의 add_item_kind) — 같은 이름이 있으면 그 구분을 돌려준다. 생성된 DB 타입에 아직 없는 함수라 타입 없이 부른다.
export async function addItemKind(name: string): Promise<{ id: string; name: string } | { error: string }> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  const trimmed = String(name ?? "").trim();
  if (trimmed.length < 1 || trimmed.length > 30) return { error: "구분 이름은 1~30자로 적어 주세요." };
  const supabase = await createClient();
  const { data, error } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> }).rpc("add_item_kind", { p_name: trimmed });
  if (error || typeof data !== "string") return { error: (error && toFriendlyDbErrorMessage(error)) ?? "구분을 추가하지 못했습니다." };
  return { id: data, name: trimmed };
}
