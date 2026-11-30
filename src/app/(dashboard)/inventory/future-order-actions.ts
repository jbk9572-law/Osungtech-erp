"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// 미리 입력한 전표가 날짜가 되어 "확인했다"고 표시한다(기록만 남기고 재고·원가는 건드리지 않는다).
export async function confirmFutureOrder(kind: "sale" | "purchase", orderId: string): Promise<{ error?: string }> {
  if ((kind !== "sale" && kind !== "purchase") || !orderId) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  // 이미 확인된 전표를 다시 눌러도 오류 없이 넘어가게 upsert(중복 무시).
  const { error } = await supabase
    .from("future_order_checks")
    .upsert({ order_kind: kind, order_id: orderId }, { onConflict: "tenant_id,order_kind,order_id", ignoreDuplicates: true });
  if (error) return { error: `확인 처리에 실패했습니다: ${error.message}` };
  revalidatePath("/inventory");
  return {};
}
