"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { toFriendlyDbErrorMessage } from "@/lib/db-error-message";
import { isUuid } from "@/lib/is-uuid";
import { buildStockTrail, type TrailTx } from "@/lib/stock-trail";
import { resolveInventoryReferences, TX_KIND_BADGE, kindOfPlainTx } from "@/lib/inventory-reference";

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

export type StockTrailView = {
  balanceOnSaleDate: number | null;
  reasons: string[];
  rows: { id: string; date: string; kindLabel: string; quantity: number; balanceAfter: number; afterSale: boolean }[];
};

// "그날 재고 계산 내역" — 한 출고 줄의 품목·창고 입출고 기록 흐름(출고일 전·후 몇 줄)과 부족했던 이유. 읽기만 하며 회사 격리·권한은 DB(RLS)가 지킨다.
// 클릭한 한 줄 분량만 불러온다(응답속도 기준). 잔량은 수불부와 같은 RPC(get_product_ledger_rows)가 계산한다.
export async function loadStockTrail(salesOrderItemId: string): Promise<StockTrailView | null> {
  if (!(await getUser()) || !isUuid(salesOrderItemId)) return null;
  try {
    const supabase = await createClient();
    const { data: item } = await supabase
      .from("sales_order_items")
      .select("product_id, sales_orders(order_date, warehouse_id)")
      .eq("id", salesOrderItemId)
      .maybeSingle();
    const order = item?.sales_orders as { order_date: string; warehouse_id: string | null } | null | undefined;
    if (!item?.product_id || !order) return null;
    const { data: product } = await supabase.from("products").select("parent_product_id").eq("id", item.product_id).maybeSingle();
    const lotProductId = product?.parent_product_id ?? item.product_id; // 재고 기록은 모품목 기준
    const { data: rows, error } = await supabase.rpc("get_product_ledger_rows", {
      p_product_id: lotProductId,
      p_warehouse_id: order.warehouse_id,
      p_to: new Date(Date.parse(order.order_date) + 120 * 86400000).toISOString().slice(0, 10),
    });
    if (error) return null;
    const txs: TrailTx[] = (rows ?? []).map((r) => ({
      id: r.id, date: r.transaction_date.slice(0, 10), createdAt: r.created_at, type: r.type, quantity: Number(r.quantity), reference: r.reference, balanceAfter: Number(r.balance_after),
    }));
    const trail = buildStockTrail(txs, order.order_date.slice(0, 10));
    const refInfo = await resolveInventoryReferences(supabase, trail.rows.map((t) => t.reference));
    return {
      balanceOnSaleDate: trail.balanceOnSaleDate,
      reasons: trail.reasons,
      rows: trail.rows.map((t) => {
        const kind = (t.reference ? refInfo.get(t.reference)?.kind : undefined) ?? kindOfPlainTx(t.type);
        return { id: t.id, date: t.date, kindLabel: TX_KIND_BADGE[kind].label, quantity: t.type === "out" ? -Math.abs(t.quantity) : t.quantity, balanceAfter: t.balanceAfter, afterSale: t.afterSale };
      }),
    };
  } catch {
    return null;
  }
}
