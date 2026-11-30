// "미리 입력한 전표" 중 날짜가 된(또는 지난) 것 — 입력한 날(KST)보다 전표 날짜가 뒤였고, 그 날짜가 오늘 이전·오늘인 전표.
// 사람이 확인했다는 기록(future_order_checks)이 없는 것만 "확인할 전표"로 보여 준다. 재고·원가 계산은 바꾸지 않는다.
import { todayKstStr } from "@/lib/kst-date";

export type DueOrderCandidate = { kind: "sale" | "purchase"; id: string; orderDate: string; createdAt: string };

/** 입력한 날(KST) < 전표 날짜 <= 오늘(KST) 인 전표만 — 미래로 미리 입력한 전표가 날짜에 도달한 경우. */
export function filterDueFutureOrders<T extends DueOrderCandidate>(rows: readonly T[], today: string = todayKstStr()): T[] {
  return rows.filter((r) => {
    const createdDay = todayKstStr(new Date(r.createdAt));
    return createdDay < r.orderDate && r.orderDate <= today;
  });
}
