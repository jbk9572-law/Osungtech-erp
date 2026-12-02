import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

// 재고 시간축 검사가 '경고' 모드일 때: 저장은 됐지만 예상 재고가 0 미만이 되는 날짜가 생긴 전표에, 저장 직후 상세 화면에서 보여 줄 안내 문구를 만든다.
// (DB 트리거가 걸린 건을 stock_timeline_events 에 남긴다 — 마이그레이션 301.) 차단 모드는 저장 자체가 거절되므로 여기 오지 않는다.
// 이 안내는 부가 정보라서 조회가 실패하거나 기록이 없으면 null 을 돌려주고 저장 결과에는 영향을 주지 않는다.
const RECENT_MS = 2 * 60 * 1000;

export async function stockTimelineWarning(supabase: SupabaseClient<Database>, reference: string, now: Date = new Date()): Promise<string | null> {
  try {
    const since = new Date(now.getTime() - RECENT_MS).toISOString();
    const { data: events, error } = await supabase
      .from("stock_timeline_events")
      .select("product_id, min_quantity, min_date")
      .eq("reference", reference)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error || !events || events.length === 0) return null;

    // 품목마다 가장 부족한 한 건만(같은 전표의 여러 줄이 같은 품목이면 기록이 여러 개 생긴다).
    const worst = new Map<string, { qty: number; date: string }>();
    for (const e of events) {
      if (!e.product_id) continue;
      const cur = worst.get(e.product_id);
      if (!cur || Number(e.min_quantity) < cur.qty) worst.set(e.product_id, { qty: Number(e.min_quantity), date: e.min_date });
    }
    if (worst.size === 0) return null;

    const ids = [...worst.keys()].slice(0, 3);
    const { data: products } = await supabase.from("products").select("id, name").in("id", ids);
    const nameOf = new Map((products ?? []).map((p) => [p.id, p.name]));
    const lines = ids.map((id) => {
      const w = worst.get(id)!;
      return `${nameOf.get(id) ?? "품목"} (${w.date}에 예상 재고 ${w.qty}개)`;
    });
    const more = worst.size > ids.length ? ` 외 ${worst.size - ids.length}개 품목` : "";
    return `예상 재고가 모자라는 날짜가 있습니다 — ${lines.join(", ")}${more}. 입고 예정 전표나 판매 날짜를 확인해 주세요(저장은 되었습니다).`;
  } catch {
    return null;
  }
}
