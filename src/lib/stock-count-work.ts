// 재고 실사 작업 화면(수백 품목)의 순수 규칙 — 화면 코드와 시험이 같은 함수를 쓴다(개발헌법 3번).
//  · "입력 안 함"(아직 안 센 품목)과 "0개로 셈"을 구분한다: 입력 맵에 키가 없으면 안 센 것, 0이면 센 결과가 0.
//  · 안 센 품목은 저장 대상이 아니다(전산 수량을 그대로 둔다).
import { evalFormula } from "@/lib/eval-formula";

export type CountTab = "all" | "untouched" | "entered" | "diff";

/** 전산 재고 대비 20% 이상, 그리고 5개 이상 차이 나면 "큰 오차"로 본다(저장 때 한 번 더 확인). 작은 수량 품목의 1~2개 차이는 제외한다. */
export const LARGE_DIFF_RATIO = 0.2;
export const LARGE_DIFF_MIN_ABS = 5;
export function isLargeCountDiff(systemQuantity: number, countedQuantity: number): boolean {
  const diff = countedQuantity - systemQuantity;
  if (diff === 0) return false;
  const base = Math.max(Math.abs(systemQuantity), 1);
  return Math.abs(diff) >= LARGE_DIFF_MIN_ABS && Math.abs(diff) / base >= LARGE_DIFF_RATIO;
}

/** 입력칸 글자 → 수량. 빈 칸=null(입력 안 함), "=10+5"·"12*3" 같은 식도 계산, 음수·글자는 "invalid". */
export function parseCountInput(raw: string): number | null | "invalid" {
  const t = raw.replace(/,/g, "").trim();
  if (t === "") return null;
  const expr = t.startsWith("=") ? t.slice(1) : t;
  const n = /^[0-9.]+$/.test(expr) ? Number(expr) : evalFormula(expr);
  if (n === null || !Number.isFinite(n) || n < 0) return "invalid";
  return Math.round(n * 1000) / 1000;
}

type RowLike = { productId: string; sku: string; name: string; spec: string | null; systemQuantity: number; categoryName?: string | null };
export type CountEntered = Record<string, number>;

/** 탭 + 분류 + 검색어로 보일 행을 고른다. */
export function filterCountRows<T extends RowLike>(rows: T[], entered: CountEntered, opts: { tab: CountTab; category: string; keyword: string }): T[] {
  const kw = opts.keyword.trim().toLowerCase();
  return rows.filter((r) => {
    const has = Object.prototype.hasOwnProperty.call(entered, r.productId);
    if (opts.tab === "untouched" && has) return false;
    if (opts.tab === "entered" && !has) return false;
    if (opts.tab === "diff" && !(has && entered[r.productId] !== r.systemQuantity)) return false;
    if (opts.category && (r.categoryName ?? "") !== opts.category) return false;
    if (kw && !(r.sku.toLowerCase().includes(kw) || r.name.toLowerCase().includes(kw) || (r.spec ?? "").toLowerCase().includes(kw))) return false;
    return true;
  });
}

export type CountSummary = { total: number; entered: number; untouched: number; diff: number; large: number; net: number };
export function summarizeCount(rows: RowLike[], entered: CountEntered): CountSummary {
  let enteredN = 0, diff = 0, large = 0, net = 0;
  for (const r of rows) {
    if (!Object.prototype.hasOwnProperty.call(entered, r.productId)) continue;
    enteredN++;
    const d = entered[r.productId] - r.systemQuantity;
    if (d !== 0) { diff++; net += d; if (isLargeCountDiff(r.systemQuantity, entered[r.productId])) large++; }
  }
  return { total: rows.length, entered: enteredN, untouched: rows.length - enteredN, diff, large, net };
}

// ── 임시 저장(이 브라우저에만 남는다) ──
export type CountDraft = { v: 1; savedAt: string; note: string; entered: CountEntered };
export const countDraftKey = (warehouseId: string) => `stock-count-draft:${warehouseId}`;

/** 저장된 글을 검증해서 돌려준다 — 깨졌거나 양식이 다르면 null. 현재 품목에 없는 키·잘못된 수량은 버린다. */
export function parseCountDraft(json: string | null, validProductIds: Set<string>): CountDraft | null {
  if (!json) return null;
  try {
    const o = JSON.parse(json);
    if (!o || o.v !== 1 || typeof o.savedAt !== "string" || typeof o.entered !== "object" || o.entered === null) return null;
    const entered: CountEntered = {};
    for (const [k, val] of Object.entries(o.entered as Record<string, unknown>)) {
      if (validProductIds.has(k) && typeof val === "number" && Number.isFinite(val) && val >= 0) entered[k] = val;
    }
    if (Object.keys(entered).length === 0) return null;
    return { v: 1, savedAt: o.savedAt, note: typeof o.note === "string" ? o.note : "", entered };
  } catch {
    return null;
  }
}
