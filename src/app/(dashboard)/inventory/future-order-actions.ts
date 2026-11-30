"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/is-uuid";

const MAX_BATCH = 300;

// 미리 입력한 전표가 날짜가 되어 "확인했다"고 표시한다(기록만 남기고 재고·원가는 건드리지 않는다). 한 건이든 여러 건(모두 확인)이든 같은 함수 하나로 처리한다.
export async function confirmFutureOrders(items: { kind: "sale" | "purchase"; id: string }[]): Promise<{ error?: string }> {
  if (!Array.isArray(items) || items.length === 0) return { error: "확인할 전표가 없습니다." };
  if (items.length > MAX_BATCH) return { error: `한 번에 ${MAX_BATCH}건까지만 확인할 수 있습니다.` };
  if (items.some((i) => (i.kind !== "sale" && i.kind !== "purchase") || !isUuid(i.id))) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  // 이미 확인된 전표가 섞여 있어도 오류 없이 넘어가게 upsert(중복 무시).
  const { error } = await supabase
    .from("future_order_checks")
    .upsert(items.map((i) => ({ order_kind: i.kind, order_id: i.id })), { onConflict: "tenant_id,order_kind,order_id", ignoreDuplicates: true });
  if (error) return { error: `확인 처리에 실패했습니다: ${error.message}` };
  for (const path of ["/inventory", "/sales", "/purchases"]) revalidatePath(path);
  return {};
}

export type ConfirmOneResult = { error?: string; status?: "confirmed" | "changed" | "already_checked"; warnings?: string[] };

// 한 건 확인 — "날짜가 맞다"(actualDate 없음) 또는 "실제 날짜는 이것이다"(actualDate)를 DB 전용 함수(confirm_future_order, 292)에 맡긴다.
// 권한·마감일·세금계산서·정산 순서 같은 조건은 전부 그 함수가 판단하고, 어긋나면 한국어 이유와 함께 아무것도 안 바꾸고 돌아온다.
// 화면이 본 날짜(expectedDate)를 같이 보내 그 사이 다른 사람이 바꾼 경우를 막는다.
export async function confirmFutureOrder(input: { kind: "sale" | "purchase"; id: string; expectedDate: string; actualDate?: string | null }): Promise<ConfirmOneResult> {
  const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
  if (!input || (input.kind !== "sale" && input.kind !== "purchase") || !isUuid(input.id) || !isDate(input.expectedDate)) return { error: "잘못된 요청입니다." };
  if (input.actualDate != null && !isDate(input.actualDate)) return { error: "날짜 형식이 올바르지 않습니다." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("confirm_future_order", {
    p_kind: input.kind,
    p_id: input.id,
    p_actual_date: input.actualDate ?? null,
    p_expected_date: input.expectedDate,
  });
  if (error) return { error: error.message };
  for (const path of ["/inventory", "/sales", "/purchases", `/${input.kind === "sale" ? "sales" : "purchases"}/${input.id}`]) revalidatePath(path);
  return { status: data.status, warnings: data.warnings ?? [] };
}
