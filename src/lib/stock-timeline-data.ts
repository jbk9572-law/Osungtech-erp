import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { todayKstStr } from "@/lib/kst-date";
import { groupFuturePoints, type FutureStock } from "@/lib/stock-timeline-preview";

type FutureRow = { product_id: string; warehouse_id: string | null; type: string; quantity: number; transaction_date: string };

/** 판매 입력 화면의 "저장 전 영향 미리보기"에 줄 자료 — 오늘(KST) 이후 날짜의 입출고 기록만(양이 작다)을 품목·창고·날짜별 순변화로 묶는다. 읽기만 한다. */
export async function loadFutureStock(supabase: SupabaseClient<Database>): Promise<{ futureStock: FutureStock; todayKst: string }> {
  const todayKst = todayKstStr();
  try {
    const rows = await fetchAllRows<FutureRow>((from, to) =>
      supabase.from("inventory_transactions").select("product_id, warehouse_id, type, quantity, transaction_date").gt("transaction_date", todayKst).order("id", { ascending: true }).range(from, to),
    );
    return { futureStock: groupFuturePoints(rows), todayKst };
  } catch {
    // 미리보기는 부가 정보 — 못 읽으면 예전 경고 방식으로 돌아간다(저장 자체는 DB 가 지킨다).
    return { futureStock: {}, todayKst };
  }
}
