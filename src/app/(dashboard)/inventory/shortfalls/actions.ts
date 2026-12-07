"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import { isUuid } from "@/lib/is-uuid";

// 생성된 DB 타입에 아직 없는 새 함수(마이그레이션 311) — 이 파일에서만 타입 없이 부른다.
type RpcResult = { data: unknown; error: { message: string } | null };
type RpcCall = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<RpcResult> };
const callRpc = (supabase: Awaited<ReturnType<typeof createClient>>, fn: string, args?: Record<string, unknown>) => (supabase as unknown as RpcCall).rpc(fn, args);

export type LinkCandidate = {
  purchaseItemId: string;
  purchaseDate: string;
  docNo: number | null;
  supplierName: string | null;
  remaining: number;
  unitCost: number;
  dateGap: number;
};

type CandidateRow = {
  purchase_order_item_id: string;
  purchase_date: string;
  doc_no: number | null;
  supplier_name: string | null;
  remaining_quantity: number | string;
  unit_cost: number | string;
  date_gap: number;
};

// 한 출고 줄에 연결할 수 있는 입고분 후보(날짜가 가까운 순). 권한·회사 격리는 DB(RLS)가 지킨다.
export async function loadLinkCandidates(salesOrderItemId: string): Promise<LinkCandidate[] | null> {
  if (!(await getUser()) || !isUuid(salesOrderItemId)) return null;
  try {
    const supabase = await createClient();
    const { data, error } = await callRpc(supabase, "list_link_candidates", { p_sales_order_item_id: salesOrderItemId });
    if (error) return null;
    return ((data ?? []) as CandidateRow[]).map((r) => ({
      purchaseItemId: r.purchase_order_item_id,
      purchaseDate: r.purchase_date,
      docNo: r.doc_no,
      supplierName: r.supplier_name,
      remaining: Number(r.remaining_quantity),
      unitCost: Number(r.unit_cost),
      dateGap: r.date_gap,
    }));
  } catch {
    return null;
  }
}

export type LinkResult = { error: string } | { success: string };

// 출고 줄에 입고분을 연결한다 — 판매 금액·세금계산서·재고 수량은 그대로, 연결 기록과 원가만 바뀐다. 권한(관리자·매니저)·마감일·수량 검사는 DB 함수가 한다.
export async function linkShortfall(salesOrderItemId: string, purchaseItemId: string, quantity: number | null): Promise<LinkResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!isUuid(salesOrderItemId) || !isUuid(purchaseItemId)) return { error: "잘못된 요청입니다." };
  if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0)) return { error: "연결 수량은 0보다 커야 합니다." };
  const supabase = await createClient();
  const { error } = await callRpc(supabase, "link_sale_shortfall", { p_sales_order_item_id: salesOrderItemId, p_purchase_order_item_id: purchaseItemId, p_quantity: quantity });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `연결하지 못했습니다: ${error.message}` };
  revalidatePath("/inventory/shortfalls");
  revalidatePath("/inventory");
  return { success: "연결했습니다. 해당 출고의 원가가 갱신됐습니다." };
}

export async function unlinkShortfall(historyId: string): Promise<LinkResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  if (!isUuid(historyId)) return { error: "잘못된 요청입니다." };
  const supabase = await createClient();
  const { error } = await callRpc(supabase, "unlink_sale_shortfall", { p_history_id: historyId });
  if (error) return { error: toFriendlyDbErrorMessage(error) ?? `해제하지 못했습니다: ${error.message}` };
  revalidatePath("/inventory/shortfalls");
  revalidatePath("/inventory");
  return { success: "연결을 해제했습니다. 원가가 임시 원가로 돌아갔습니다." };
}
