// 단가 편집 창의 계산 — 일괄 적용(% 또는 정액)과 변동률 표시. 화면과 시험이 같은 함수를 쓴다.
export type BulkOp = "percent" | "amount" | "set";

/** 단가 입력칸 문자열 → 숫자. 비었거나 잘못된 값은 null(음수·NaN·무한대 포함). 쉼표는 무시한다. */
export function parsePriceInput(text: string): number | null {
  const t = text.replace(/,/g, "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** 반올림 단위 — 0 은 소수 둘째 자리까지(소수 단가 업종), 1·10·100 은 그 단위로 반올림. */
export type RoundUnit = 0 | 1 | 10 | 100;
export const ROUND_UNIT_OPTIONS: { value: RoundUnit; label: string }[] = [
  { value: 0, label: "소수 둘째 자리" },
  { value: 1, label: "1원 단위" },
  { value: 10, label: "10원 단위" },
  { value: 100, label: "100원 단위" },
];

/** 일괄 적용 결과 단가 — percent: 현재×(1+값/100), amount: 현재+값, set: 값으로 고정. unit 에 맞춰 반올림(기본 소수 둘째 자리 = DB numeric(12,2)), 0 미만은 0. 현재 단가가 없으면 기준(기본가)을 쓴다. */
export function applyBulkOp(current: number | null, basis: number | null, op: BulkOp, value: number, unit: RoundUnit = 0): number | null {
  if (!Number.isFinite(value)) return null;
  const round = (n: number) => (unit === 0 ? round2(n) : Math.round(n / unit) * unit);
  if (op === "set") return round(Math.max(0, value));
  const from = current ?? basis;
  if (from == null) return null;
  const next = op === "percent" ? from * (1 + value / 100) : from + value;
  return round(Math.max(0, next));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** 기준 대비 변동률(%) — 기준이 없거나 0이면 null. 소수 첫째 자리까지. */
export function changePercent(basis: number | null, price: number | null): number | null {
  if (basis == null || price == null || basis === 0) return null;
  return Math.round(((price - basis) / basis) * 1000) / 10;
}

export function formatPercent(p: number | null): string {
  if (p == null) return "";
  return `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}%`;
}
