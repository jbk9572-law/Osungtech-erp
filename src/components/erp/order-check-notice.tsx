import { createClient } from "@/lib/supabase/server";
import { filterDueFutureOrders } from "@/lib/due-future-orders";
import { OrderCheckBar } from "@/components/erp/order-check-bar";

// 전표 상세 위쪽에 둔다 — 이 전표가 "미리 입력했다가 날짜가 됐고 아직 확인 안 한" 전표일 때만 확인 막대를 보여 준다(매출·매입 상세 공용).
export async function OrderCheckNotice({ kind, id, orderDate, createdAt, editHref }: { kind: "sale" | "purchase"; id: string; orderDate: string; createdAt: string; editHref: string }) {
  if (filterDueFutureOrders([{ kind, id, orderDate, createdAt }]).length === 0) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("future_order_checks").select("id").eq("order_kind", kind).eq("order_id", id).maybeSingle();
  if (error || data) return null;
  return <OrderCheckBar kind={kind} id={id} orderDate={orderDate.slice(0, 10)} editHref={editHref} />;
}
