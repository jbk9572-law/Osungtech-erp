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
