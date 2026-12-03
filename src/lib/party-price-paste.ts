// 엑셀에서 복사해 붙여넣은 단가표 읽기. 열 구분은 탭(엑셀 복사)·쉼표·세미콜론. 줄 모양은 편집 창 종류에 따라 다르다:
//   party          한 품목 편집:        거래처(공급처)명 ⇥ 단가 [⇥ 적용일]
//   product-party  여러 품목 일괄 변경:  품목(코드 또는 이름) ⇥ 거래처(공급처)명 ⇥ 단가 [⇥ 적용일]
//   product        한 거래처 일괄 변경:  품목(코드 또는 이름) ⇥ 단가 [⇥ 적용일]
// 저장하지 않는다: 읽은 결과를 편집 창의 표에 채워 넣고, 사람이 확인한 뒤 [저장]으로 저장한다(입력 경로·검증은 한 곳).
import { parsePriceInput } from "@/lib/party-price-calc";

export type NamedRef = { id: string; name: string; sku?: string | null };
/** 예전 이름 — 거래처(공급처) 한 줄 */
export type PartyRef = NamedRef;
export type PasteLayout = "party" | "product-party" | "product";
export type PasteContext = {
  layout: PasteLayout;
  /** 거래처(공급처) 후보 — party·product-party 에서 이름을 찾는 범위 */
  parties?: NamedRef[];
  /** 품목 후보 — product-party·product 에서 코드/이름을 찾는 범위 */
  products?: NamedRef[];
  /** party 모양에서 고정된 품목 */
  fixedProduct?: NamedRef;
  /** product 모양에서 고정된 거래처(공급처) */
  fixedParty?: NamedRef;
};
export type PasteMatch = { productId: string; productName: string; partyId: string; partyName: string; price: number; date: string | null };
export type PasteIssue = { line: number; text: string; reason: string };
export type PasteResult = { matches: PasteMatch[]; issues: PasteIssue[]; lineCount: number };

export const normalizeName = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** 엑셀 날짜 표기(2026-12-01 · 2026.12.01 · 2026/12/1 · "2026. 12. 1.")를 YYYY-MM-DD로. 잘못된 날짜(2월 30일 등)·다른 모양은 null. */
export function parsePasteDate(text: string): string | null {
  const m = text.trim().match(/^(\d{4})[.\-/\s]+(\d{1,2})[.\-/\s]+(\d{1,2})\.?$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${m[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function splitCells(line: string): string[] {
  const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
  return line.split(sep).map((c) => c.trim());
}

type Lookup = { find: (name: string) => NamedRef[] };
function lookupOf(list: NamedRef[], bySku: boolean): Lookup {
  const map = new Map<string, NamedRef[]>();
  const add = (k: string, r: NamedRef) => {
    if (!k) return;
    const arr = map.get(k) ?? [];
    if (!arr.includes(r)) arr.push(r);
    map.set(k, arr);
  };
  for (const r of list) {
    add(normalizeName(r.name), r);
    if (bySku && r.sku) add(normalizeName(r.sku), r);
  }
  return { find: (name) => map.get(normalizeName(name)) ?? [] };
}

export function parsePricePaste(text: string, ctx: PasteContext, maxRows = 500): PasteResult {
  const parties = lookupOf(ctx.parties ?? [], false);
  const products = lookupOf(ctx.products ?? [], true);
  const priceIdx = ctx.layout === "product-party" ? 2 : 1;
  const issues: PasteIssue[] = [];
  const matches = new Map<string, PasteMatch>();
  let lineCount = 0;
  text.replace(/\r/g, "").split("\n").forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = splitCells(raw);
    const cell = (n: number) => cells[n] ?? "";
    const first = lineCount === 0;
    lineCount += 1;
    // 첫 줄이 제목줄("거래처 / 단가")이면 건너뛴다 — 단가 칸이 숫자가 아니고, 이름 칸이 후보에 없을 때만.
    if (first && parsePriceInput(cell(priceIdx)) == null && !(ctx.layout !== "party" ? products.find(cell(0)).length : parties.find(cell(0)).length)) return;
    const line = i + 1;
    const fail = (reason: string) => void issues.push({ line, text: raw, reason });

    let product: NamedRef | undefined = ctx.fixedProduct;
    let party: NamedRef | undefined = ctx.fixedParty;
    if (ctx.layout !== "party") {
      const name = cell(0);
      if (!name) return fail("품목 이름(또는 코드)이 비어 있습니다.");
      const found = products.find(name);
      if (!found.length) return fail(`"${name}" — 품목 이름·코드와 일치하는 곳이 없습니다.`);
      if (found.length > 1) return fail(`"${name}" — 같은 이름·코드의 품목이 ${found.length}개라 구분할 수 없습니다(표에서 직접 입력).`);
      product = found[0];
    }
    if (ctx.layout !== "product") {
      const name = cell(ctx.layout === "party" ? 0 : 1);
      if (!name) return fail("거래처(공급처) 이름이 비어 있습니다.");
      const found = parties.find(name);
      if (!found.length) return fail(`"${name}" — 등록된 이름과 일치하는 곳이 없습니다.`);
      if (found.length > 1) return fail(`"${name}" — 같은 이름이 ${found.length}곳이라 구분할 수 없습니다(표에서 직접 입력).`);
      party = found[0];
    }
    if (!product || !party) return fail("읽을 수 없는 줄입니다.");
    const label = ctx.layout === "party" ? party.name : ctx.layout === "product" ? product.name : `${product.name} · ${party.name}`;
    const price = parsePriceInput(cell(priceIdx));
    if (price == null) return fail(`"${label}" — 단가 "${cell(priceIdx)}"는 0 이상의 숫자여야 합니다.`);
    let date: string | null = null;
    if (cell(priceIdx + 1)) {
      date = parsePasteDate(cell(priceIdx + 1));
      if (!date) return fail(`"${label}" — 적용일 "${cell(priceIdx + 1)}"는 2026-12-01 같은 날짜여야 합니다.`);
    }
    const key = `${product.id}|${party.id}`;
    if (matches.has(key)) issues.push({ line, text: raw, reason: `"${label}" — 같은 항목이 위에도 있어 이 줄의 값으로 바꿨습니다(주의).` });
    matches.set(key, { productId: product.id, productName: product.name, partyId: party.id, partyName: party.name, price, date });
  });
  const list = [...matches.values()];
  if (list.length > maxRows) issues.unshift({ line: 0, text: "", reason: `한 번에 ${maxRows}곳까지 읽을 수 있습니다(지금 ${list.length}곳). 나눠서 붙여넣어 주세요.` });
  return { matches: list.length > maxRows ? [] : list, issues, lineCount };
}
