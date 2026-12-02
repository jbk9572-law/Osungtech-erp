import { formatNumber } from "@/lib/format-number";

// 목록 한 줄이 품목 여러 개("외 N건")일 때, 공유 이미지로 복사하면 품목까지 펼쳐서 보낼 수 있도록 줄(<tr>)에 품목 정보를 실어 둔다.
// 드래그로 고른 열만 펼친다 — 단가를 고르지 않았다면 품목 줄에도 단가가 나오지 않는다(lib/grid-range-copy.ts의 readShareData).
export type ShareItemInput = {
  productLabel: string;
  spec: string;
  lotNumber?: string | null;
  remark?: string | null;
  quantity: number;
  unit?: string | null;
  unitPrice?: number | null;
  unitCost?: number | null;
  supplyAmount: number;
  taxAmount: number;
};

export type ShareItem = { p: string; s: string; l: string; r: string; q: string; u: string; a: string; t: string };

/** 반품 수량 표시 — 공유 이미지·복사 글에서 "+100"만으로는 반품인지 알 수 없어 앞에 "반품"을 붙인다(합계는 이 표시를 보고 뺀다). */
export const RETURN_QTY_PREFIX = "반품 ";
export const returnQtyText = (q: string) => `${RETURN_QTY_PREFIX}${q.replace(/^\+/, "")}`;

/** 품목이 2건 이상일 때만 값을 돌려준다(한 건이면 펼칠 게 없다). */
/** isReturn이면 화면 줄과 똑같이 수량 앞에 "반품", 금액·세액 앞에 −를 붙인다(합계가 반품을 더하지 않고 빼도록). */
export function buildShareItemsAttr(items: readonly ShareItemInput[] | undefined, isReturn = false): string | undefined {
  if (!items || items.length < 2) return undefined;
  const out: ShareItem[] = items.map((i) => {
    const price = i.unitPrice ?? i.unitCost;
    return {
      p: i.productLabel,
      s: i.spec && i.spec !== "-" ? i.spec : "",
      l: i.lotNumber ?? "",
      r: i.remark ?? "",
      q: isReturn ? returnQtyText(`${formatNumber(i.quantity)}${i.unit ? ` ${i.unit}` : ""}`) : `${formatNumber(i.quantity)}${i.unit ? ` ${i.unit}` : ""}`,
      u: price == null ? "" : formatNumber(price),
      a: `${isReturn ? "-" : ""}${formatNumber(i.supplyAmount)}`,
      t: `${isReturn ? "-" : ""}${formatNumber(i.taxAmount)}`,
    };
  });
  return JSON.stringify(out);
}

export function parseShareItems(raw: string | undefined): ShareItem[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) && v.length >= 2 ? (v as ShareItem[]) : null;
  } catch {
    return null;
  }
}
