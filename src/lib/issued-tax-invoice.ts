import { chunkIds } from "@/lib/fetch-all-rows";
import type { createClient } from "@/lib/supabase/server";

// 발행된 세금계산서가 있는 매출을 지우면 계산서 기록(홈택스에 보낸 것 포함)이 cascade로 같이 사라지고,
// 금액을 고치면 계산서는 옛 금액 그대로 남아 어긋난다 — 삭제는 막고 수정은 경고를 띄운다.
// 매출 삭제·매입·매출 묶음 삭제·매입·매출 묶음 수정이 같은 확인을 쓰도록 한 곳에 둔다(서버 액션 파일에 두면 외부에서 불리는 액션이 되어 여기로 뺐다).
// 조회가 실패하면 null — "0건"으로 착각해 삭제가 통과하면 홈택스에 보낸 계산서 기록까지 cascade 로 사라진다(감사에서 발견).
export async function countIssuedTaxInvoices(supabase: Awaited<ReturnType<typeof createClient>>, salesOrderIds: string[]): Promise<number | null> {
  let total = 0;
  for (const idChunk of chunkIds(salesOrderIds)) {
    const { count, error } = await supabase
      .from("tax_invoices")
      .select("id", { count: "exact", head: true })
      .in("sales_order_id", idChunk);
    if (error) return null;
    total += count ?? 0;
  }
  return total;
}
export const ISSUED_INVOICE_UNKNOWN_MESSAGE = "세금계산서 발행 여부를 확인하지 못해 삭제를 중단했습니다. 잠시 뒤 다시 시도해 주세요.";

export const ISSUED_INVOICE_DELETE_MESSAGE =
  "세금계산서가 발행된 매출은 삭제할 수 없습니다 — 계산서 기록이 함께 사라지기 때문입니다. 먼저 수정세금계산서(취소)를 발행해주세요.";
export const ISSUED_INVOICE_UPDATE_WARNING =
  "이 매출에는 발행된 세금계산서가 있습니다. 금액·수량을 바꿨다면 수정세금계산서를 발행해 맞춰주세요.";
