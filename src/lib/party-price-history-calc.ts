// 단가 변경 이력(줄별)의 계산 — 화면(price-history-lines.tsx)과 시험이 같은 함수를 쓴다.
import { changePercent } from "@/lib/party-price-calc";
import type { PriceHistoryLine } from "@/lib/party-price-kind";

export type HistoryDirection = "up" | "down" | "same" | "new";

/** 이 줄의 방향 — 올랐나(up)·내렸나(down)·같나(same)·처음 등록인가(new, 이전 단가 없음). */
export function lineDirection(line: Pick<PriceHistoryLine, "oldPrice" | "newPrice">): HistoryDirection {
  if (line.oldPrice == null) return "new";
  if (line.newPrice > line.oldPrice) return "up";
  if (line.newPrice < line.oldPrice) return "down";
  return "same";
}

/** 인상률(%) — 이전 단가가 없거나 0이면 null. */
export function linePercent(line: Pick<PriceHistoryLine, "oldPrice" | "newPrice">): number | null {
  return changePercent(line.oldPrice, line.newPrice);
}

/** 인상/인하 필터 — "all"은 전부, "up"/"down"은 그 방향만(처음 등록·변동 없음은 둘 다에서 빠진다). */
export function matchesDirection(line: Pick<PriceHistoryLine, "oldPrice" | "newPrice">, direction: "all" | "up" | "down"): boolean {
  return direction === "all" || lineDirection(line) === direction;
}

export type HistorySummary = { total: number; up: number; down: number; avgUpPercent: number | null };

/** 위 요약 줄 — 전체 줄 수, 인상·인하 줄 수, 인상된 줄들의 평균 인상률(소수 첫째 자리). */
export function summarizeHistory(lines: Pick<PriceHistoryLine, "oldPrice" | "newPrice">[]): HistorySummary {
  let up = 0;
  let down = 0;
  const ups: number[] = [];
  for (const l of lines) {
    const d = lineDirection(l);
    if (d === "up") {
      up += 1;
      const p = linePercent(l);
      if (p != null) ups.push(p);
    } else if (d === "down") down += 1;
  }
  const avgUpPercent = ups.length ? Math.round((ups.reduce((a, b) => a + b, 0) / ups.length) * 10) / 10 : null;
  return { total: lines.length, up, down, avgUpPercent };
}
