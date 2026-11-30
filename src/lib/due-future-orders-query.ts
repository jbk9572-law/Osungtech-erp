import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { filterDueFutureOrders } from "@/lib/due-future-orders";
import { selectInChunks } from "@/lib/fetch-all-rows";
import { todayKstStr } from "@/lib/kst-date";
import type { DueOrderView } from "@/components/erp/due-future-orders";

// "미리 입력해 둔 전표가 날짜가 됐는데 아직 확인 안 한 것"을 읽어 오는 서버 공용 함수 — 매출·매입 목록, 재고현황 요약, 전표 상세가 모두 이 함수 하나를 쓴다.
// 최근 45일만 본다. 실패하면 null(보조 안내라 본 화면은 그대로 보여 준다).
export async function loadDueFutureOrders(supabase: SupabaseClient<Database>, kind?: "sale" | "purchase"): Promise<DueOrderView[] | null> {
  const today = todayKstStr();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 45 * 86400000).toISOString().slice(0, 10);
  type Cand = DueOrderView & { createdAt: string };
  const cands: Cand[] = [];
  if (kind !== "purchase") {
    const { data, error } = await supabase
      .from("sales_orders")
      .select("id, order_date, created_at, doc_no, customers(name)")
      .gte("order_date", since)
      .lte("order_date", today)
      .order("order_date", { ascending: true })
      .limit(300);
    if (error) return null;
    for (const o of data ?? []) cands.push({ kind: "sale", id: o.id, orderDate: o.order_date, createdAt: o.created_at, partyName: o.customers?.name ?? "-", docNo: o.doc_no != null ? String(o.doc_no) : null });
  }
  if (kind !== "sale") {
    const { data, error } = await supabase
      .from("purchase_orders")
      .select("id, purchase_date, created_at, doc_no, suppliers(name)")
      .gte("purchase_date", since)
      .lte("purchase_date", today)
      .order("purchase_date", { ascending: true })
      .limit(300);
    if (error) return null;
    for (const o of data ?? []) cands.push({ kind: "purchase", id: o.id, orderDate: o.purchase_date, createdAt: o.created_at, partyName: o.suppliers?.name ?? "-", docNo: o.doc_no != null ? String(o.doc_no) : null });
  }
  const due = filterDueFutureOrders(cands, today);
  if (due.length === 0) return [];
  const { data: checked, error } = await selectInChunks<{ order_kind: string; order_id: string }, string>(due.map((d) => d.id), (chunk) =>
    supabase.from("future_order_checks").select("order_kind, order_id").in("order_id", chunk),
  );
  if (error) return null;
  const checkedKeys = new Set(checked.map((c) => `${c.order_kind}:${c.order_id}`));
  return due.filter((d) => !checkedKeys.has(`${d.kind}:${d.id}`)).map(({ createdAt: _c, ...rest }) => rest);
}

/** 목록 줄에 "확인 대기" 표시를 붙인다 — 확인할 전표 목록(loadDueFutureOrders)과 같은 기준이라 안내 막대와 표가 어긋나지 않는다. */
export function markCheckPending<T extends { orderId?: string; checkPending?: boolean }>(rows: T[], due: readonly DueOrderView[]): void {
  const ids = new Set(due.map((d) => d.id));
  for (const r of rows) if (r.orderId && ids.has(r.orderId)) r.checkPending = true;
}
