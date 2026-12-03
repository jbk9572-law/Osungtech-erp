// 엑셀에서 복사해 붙여넣은 단가표 읽기 — 한 줄 = "거래처(공급처)명 ⇥ 단가 [⇥ 적용일]". 열 구분은 탭(엑셀 복사)·쉼표·세미콜론.
// 저장하지 않는다: 읽은 결과를 단가 편집 창의 표에 채워 넣고, 사람이 확인한 뒤 [저장]으로 저장한다(입력 경로·검증은 한 곳).
import { parsePriceInput } from "@/lib/party-price-calc";

export type PartyRef = { id: string; name: string };
export type PasteMatch = { partyId: string; partyName: string; price: number; date: string | null };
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

export function parsePricePaste(text: string, parties: PartyRef[], maxRows = 500): PasteResult {
  const byName = new Map<string, PartyRef[]>();
  for (const p of parties) {
    const k = normalizeName(p.name);
    byName.set(k, [...(byName.get(k) ?? []), p]);
  }
  const issues: PasteIssue[] = [];
  const matches = new Map<string, PasteMatch>();
  const lines = text.replace(/\r/g, "").split("\n");
  let lineCount = 0;
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = splitCells(raw);
    const [name, priceText, dateText] = [cells[0] ?? "", cells[1] ?? "", cells[2] ?? ""];
    // 첫 줄이 제목줄("거래처 / 단가")이면 건너뛴다 — 단가 칸이 숫자가 아니고 첫 줄일 때만.
    if (lineCount === 0 && parsePriceInput(priceText) == null && !byName.has(normalizeName(name))) {
      lineCount += 1;
      return;
    }
    lineCount += 1;
    const line = i + 1;
    if (!name) return void issues.push({ line, text: raw, reason: "거래처 이름이 비어 있습니다." });
    const found = byName.get(normalizeName(name));
    if (!found) return void issues.push({ line, text: raw, reason: `"${name}" — 등록된 이름과 일치하는 곳이 없습니다.` });
    if (found.length > 1) return void issues.push({ line, text: raw, reason: `"${name}" — 같은 이름이 ${found.length}곳이라 구분할 수 없습니다(표에서 직접 입력).` });
    const price = parsePriceInput(priceText);
    if (price == null) return void issues.push({ line, text: raw, reason: `"${name}" — 단가 "${priceText}"는 0 이상의 숫자여야 합니다.` });
    let date: string | null = null;
    if (dateText) {
      date = parsePasteDate(dateText);
      if (!date) return void issues.push({ line, text: raw, reason: `"${name}" — 적용일 "${dateText}"는 2026-12-01 같은 날짜여야 합니다.` });
    }
    if (matches.has(found[0].id)) issues.push({ line, text: raw, reason: `"${name}" — 같은 이름이 위에도 있어 이 줄의 값으로 바꿨습니다(주의).` });
    matches.set(found[0].id, { partyId: found[0].id, partyName: found[0].name, price, date });
  });
  const list = [...matches.values()];
  if (list.length > maxRows) issues.unshift({ line: 0, text: "", reason: `한 번에 ${maxRows}곳까지 읽을 수 있습니다(지금 ${list.length}곳). 나눠서 붙여넣어 주세요.` });
  return { matches: list.length > maxRows ? [] : list, issues, lineCount };
}
