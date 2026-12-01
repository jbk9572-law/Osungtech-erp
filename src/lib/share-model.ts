import { parseShareItems, returnQtyText, RETURN_QTY_PREFIX } from "@/lib/share-items";
import { quantityLabelByUnit } from "@/lib/quantity-by-unit";
import { cellAtX, cellCenterX, cellText } from "@/lib/grid-range-select";

// "공유 이미지"의 재료 — 목록에서 끌어 고른 줄을 (날짜 → 전표 → 품목) 구조로 바꾼다.
//  · 날짜는 파란 띠, 출고처(거래처)는 전표 줄 — 드래그하지 않았어도 항상 넣는다. 품명도 항상 넣는다(품목을 구분하려면 이름이 있어야 한다).
//  · 그 밖의 품목 열(규격·관리번호·수량·공급가·공급가액·세액·비고)은 드래그한 것만 나온다.
//  · "외 N건" 전표는 줄(<tr>)에 실어 둔 품목 정보(share-items.ts)로 품목마다 펼친다.
export type ItemRole = "name" | "spec" | "lot" | "qty" | "price" | "amount" | "tax" | "remark";
export const ITEM_ROLES: readonly ItemRole[] = ["name", "spec", "lot", "qty", "price", "amount", "tax", "remark"];

export type ShareItem = Record<ItemRole, string> & { include: boolean };
export type ShareEntry = { date: string; party: string; docNo: string; extras: string[]; items: ShareItem[]; include: boolean; /** 반품 전표 — 이미지에서 빨간 딱지·빨간 글씨로 보여 준다 */ isReturn?: boolean };
export type ShareModel = {
  title: string;
  today: string;
  roles: ItemRole[];
  entries: ShareEntry[];
  /** 이 표에 날짜·거래처·품명 열이 하나라도 있는가 — 없으면(거래처·재고 목록 등) 전표 카드가 의미 없으니 표 그림으로 복사한다. */
  recognized: boolean;
};

const ROLE_PATTERNS: [ItemRole, RegExp][] = [
  ["name", /^(품목명|품명)/],
  ["spec", /^규격/],
  ["lot", /^관리번호/],
  ["qty", /^수량/],
  ["amount", /^(공급가액|금액|합계)/],
  ["price", /^(공급가|단가|매입가)/],
  ["tax", /^세액/],
  ["remark", /^비고/],
];
export function roleOfLabel(label: string): ItemRole | null {
  const l = label.trim();
  return ROLE_PATTERNS.find(([, re]) => re.test(l))?.[0] ?? null;
}
// 매출은 "거래일자", 매입은 "매입일자"; "거래처코드"·"공급처코드"는 이름 열이 아니므로 거래처로 보지 않는다.
const DATE_HEAD = /^(거래일자|매출일자|매입일자|입고일자|출고일자|일자|날짜|작성일|발행일|기준일)/;
const PARTY_HEAD = /^(출고처|공급처|거래처|고객|납품처)(?!코드|번호)/;
const DOC_HEAD = /^전표번호/;
export const isDateHead = (h: string) => DATE_HEAD.test(h.trim());
export const isPartyHead = (h: string) => PARTY_HEAD.test(h.trim());

export function parseAmount(v: string): number | null {
  const m = v.replace(/,/g, "").match(/^\s*([-+]?\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
/** 목록 칸의 날짜 글을 읽는다 — "26.11.18"(모던 YY.MM.DD)과 "2026. 11. 18."(클래식)을 둘 다 읽는다. 년도가 없거나("11.16 이월") 날짜가 아니면 null. 뒤에 붙은 "이월" 같은 딱지 글자는 무시한다. */
export function parseListDate(raw: string): { y: number; mo: number; d: number } | null {
  const m = raw.match(/(?<!\d)(\d{4}|\d{2})\D+(\d{1,2})\D+(\d{1,2})(?!\d)/);
  if (!m) return null;
  const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  const [mo, d] = [Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? { y, mo, d } : null;
}
/** 이월 딱지가 붙은 날짜 칸인지 — 칸 글자에 "이월"이 들어 있다. */
const isCarryoverText = (raw: string) => raw.includes("이월");

/** "26.11.16" / "2026. 11. 16." → "11월 16일 (월)". 읽을 수 없는 형식(예: "11.16 이월")은 그대로. */
export function dateBandLabel(raw: string): string {
  const p = parseListDate(raw);
  if (!p) return raw;
  return `${p.mo}월 ${p.d}일 (${WEEK[new Date(p.y, p.mo - 1, p.d).getDay()]})`;
}

/** 공유 이미지의 전표 순서 — 이월 건이 맨 위, 그 아래는 날짜 오름차순(오래된 날짜 먼저, 이월이 가장 오래된 것). 같은 날짜·같은 이월 안에서는 고른(입력) 순서를 지킨다.
 *  드래그한 순서나 목록 정렬과 상관없이 늘 같은 순서로 나오게 하려는 것(순서를 바꾸고 싶으면 이 한 곳만 고친다). */
export function sortShareEntries<T extends { date: string }>(entries: T[]): T[] {
  const key = (d: string) => {
    if (isCarryoverText(d)) return null; // 이월 딱지가 붙은 칸("26.11.30이월", 년도 없는 "10.28이월")은 이월로 본다
    const p = parseListDate(d);
    return p ? p.y * 10000 + p.mo * 100 + p.d : null;
  };
  return entries
    .map((e, i) => ({ e, i, k: key(e.date) }))
    .sort((a, b) => (a.k === null ? 0 : 1) - (b.k === null ? 0 : 1) || (a.k !== null && b.k !== null ? a.k - b.k : 0) || a.i - b.i)
    .map((x) => x.e);
}

/** "2026. 11. 3." → "11/3 (화)". 읽을 수 없는 형식(예: "10.28이월")은 그대로. */
export function dateShortLabel(raw: string): string {
  const p = parseListDate(raw);
  if (!p) return raw;
  const base = `${p.mo}/${p.d} (${WEEK[new Date(p.y, p.mo - 1, p.d).getDay()]})`;
  return isCarryoverText(raw) ? `${base} 이월` : base;
}

/** 공유 이미지의 묶음 구조 — 거래처 한 번 → (품명·규격·LOT이 같은 줄끼리) 묶음 → 날짜 줄들.
 *  거래처·묶음의 순서는 "처음 나온 순서"(전표가 이미 이월→오래된 날짜순이라 가장 오래된 날짜가 앞선 순). 드래그하지 않은 열(규격·LOT)은 묶는 기준에서 뺀다. */
export type ShareLine = { entry: ShareEntry; it: ShareItem };
export type ShareGroup = { name: string; spec: string; lot: string; lines: ShareLine[] };
export type ShareParty = { party: string; groups: ShareGroup[] };
export function groupShareByParty(entries: ShareEntry[], roles: readonly ItemRole[]): ShareParty[] {
  const useSpec = roles.includes("spec");
  const useLot = roles.includes("lot");
  const norm = (v: string) => (v.trim() === "-" ? "" : v.trim());
  const parties: ShareParty[] = [];
  const partyIndex = new Map<string, ShareParty>();
  const groupIndex = new Map<string, ShareGroup>();
  for (const entry of entries) {
    const pk = norm(entry.party);
    let party = partyIndex.get(pk);
    if (!party) {
      party = { party: entry.party, groups: [] };
      partyIndex.set(pk, party);
      parties.push(party);
    }
    for (const it of entry.items) {
      // 같은 거래처의 같은 품명(·LOT)이면 한 묶음 — 규격이 달라도 묶고, 규격은 줄마다 따로 보여 준다.
      const gk = [pk, norm(it.name), useLot ? norm(it.lot) : ""].join("\u0001");
      let g = groupIndex.get(gk);
      if (!g) {
        g = { name: it.name, spec: useSpec ? it.spec : "", lot: useLot ? it.lot : "", lines: [] };
        groupIndex.set(gk, g);
        party.groups.push(g);
      }
      g.lines.push({ entry, it });
    }
  }
  // 묶음 머리에 규격을 쓰는 건 모든 줄의 규격이 같을 때뿐이다 — 다르면 머리에서 빼고 줄마다 규격을 적는다.
  if (useSpec) {
    for (const p of parties) for (const g of p.groups) if (!g.lines.every((l) => norm(l.it.spec) === norm(g.lines[0].it.spec))) g.spec = "";
  }
  return parties;
}

type Cells = HTMLTableCellElement[];
const textOf = cellText;
const blank = (v: string) => !v || v === "-";

/** 고른 줄들을 공유 이미지와 같은 순서(이월 → 오래된 날짜)로 — 날짜 열이 없으면 그대로 둔다. 복사 글·표도 이미지와 같은 순서로 나가게 한다. */
export function sortPickedRows(table: HTMLTableElement, picked: Cells[]): Cells[] {
  const headRow = table.tHead?.rows[table.tHead.rows.length - 1];
  const dateTh = Array.from(headRow?.cells ?? []).find((th) => isDateHead((th.textContent ?? "").trim()));
  if (!dateTh) return picked;
  const wrapped = picked.map((cells) => {
    const tr = cells[0].parentElement as HTMLTableRowElement;
    return { cells, date: textOf(cellAtX(tr, cellCenterX(dateTh))) };
  });
  return sortShareEntries(wrapped).map((w) => w.cells);
}

/** 고른 줄들(줄마다 칸 묶음)로 공유 이미지 재료를 만든다. 칸 위치는 화면 좌표로 머리글과 맞춘다. */
export function buildShareModel(table: HTMLTableElement, picked: Cells[]): ShareModel {
  const headRow = table.tHead?.rows[table.tHead.rows.length - 1];
  const heads = Array.from(headRow?.cells ?? []);
  const label = (th: HTMLTableCellElement) => (th.textContent ?? "").trim();
  const findTh = (pred: (l: string) => boolean) => heads.find((th) => pred(label(th))) ?? null;
  const thByRole = new Map<ItemRole, HTMLTableCellElement>();
  for (const th of heads) {
    const r = roleOfLabel(label(th));
    if (r && !thByRole.has(r)) thByRole.set(r, th);
  }
  const dateTh = findTh(isDateHead);
  const partyTh = findTh(isPartyHead);
  const docTh = findTh((l) => DOC_HEAD.test(l));

  // 드래그한 열: 첫 줄의 칸 위치에 맞는 머리글로 이름을 알아낸다
  const draggedLabels = (picked[0] ?? []).map((td) => {
    const x = cellCenterX(td);
    const th = heads.find((h) => {
      const b = h.getBoundingClientRect();
      return x >= b.left && x <= b.right;
    });
    return th ? label(th) : "";
  });
  const dragged = new Set<ItemRole>(["name"]);
  const extraLabels: string[] = [];
  for (const l of draggedLabels) {
    const r = roleOfLabel(l);
    if (r) dragged.add(r);
    else if (l && !isDateHead(l) && !isPartyHead(l) && !DOC_HEAD.test(l)) extraLabels.push(l);
  }
  const roles = ITEM_ROLES.filter((r) => dragged.has(r));

  const entries: ShareEntry[] = picked.map((cells) => {
    const tr = cells[0].parentElement as HTMLTableRowElement;
    const at = (th: HTMLTableCellElement | null | undefined) => (th ? textOf(cellAtX(tr, cellCenterX(th))) : "");
    const attr = parseShareItems(tr.dataset.shareItems);
    const rowItem = (): ShareItem => {
      const v = {} as ShareItem;
      for (const r of ITEM_ROLES) v[r] = at(thByRole.get(r)).replace(/^-$/, "");
      v.include = true;
      if (tr.dataset.shareReturn && v.qty && !v.qty.startsWith(RETURN_QTY_PREFIX)) v.qty = returnQtyText(v.qty);
      return v;
    };
    const items: ShareItem[] = attr
      ? attr.map((it) => ({ name: it.p, spec: it.s, lot: it.l, qty: it.q, price: it.u, amount: it.a, tax: it.t, remark: it.r, include: true }))
      : [rowItem()];
    const extras = extraLabels.map((l) => at(findTh((h) => h === l))).filter((v) => !blank(v));
    return { date: at(dateTh), party: at(partyTh), docNo: at(docTh), extras, items, include: true, isReturn: !!tr.dataset.shareReturn };
  });

  const title = (document.querySelector(".erp-h1")?.textContent ?? document.title ?? "목록").trim() || "목록";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()).replace(/-/g, ".");
  return { title, today, roles, entries: sortShareEntries(entries), recognized: !!(dateTh || partyTh || thByRole.get("name")) };
}

/** 공유 이미지의 품목 줄 묶음 — 한 전표 안에서 입력 순서상 바로 이어진 같은 품명(2줄 이상)은 품명을 한 번만(head) 쓰고 나머지는 규격·수량만(sub).
 *  순서를 바꿔서 합치지 않는다(중간에 다른 품명이 끼면 따로 묶임). 전표·날짜가 다르면 호출이 따로라 합쳐지지 않는다. */
export type ShareRow = { kind: "single"; it: ShareItem } | { kind: "head"; name: string } | { kind: "sub"; it: ShareItem };
export function groupRowsByName(items: ShareItem[]): ShareRow[] {
  const key = (i: ShareItem) => i.name.trim();
  const rows: ShareRow[] = [];
  for (let a = 0; a < items.length; ) {
    let b = a + 1;
    while (b < items.length && key(items[a]) && key(items[a]) !== "-" && key(items[b]) === key(items[a])) b++;
    if (b - a >= 2) {
      rows.push({ kind: "head", name: items[a].name });
      for (let k = a; k < b; k++) rows.push({ kind: "sub", it: items[k] });
    } else rows.push({ kind: "single", it: items[a] });
    a = b;
  }
  return rows;
}

/** 공유 이미지와 같은 순서·묶음의 글(메신저에 글로 붙여넣기용). 반품은 "반품 수량"으로 이미 적혀 있다. */
export function shareModelText(model: ShareModel): string {
  const lines: string[] = [];
  for (const p of groupShareByParty(includedEntries(model), model.roles)) {
    lines.push(p.party || "-");
    for (const g of p.groups) {
      for (const l of g.lines) {
        // 묶음 안에서 규격이 서로 다르면(g.spec 이 비어 있음) 줄마다 규격을 적는다.
        const spec = g.spec || (model.roles.includes("spec") ? l.it.spec : "");
        const head = [g.name, spec, g.lot ? `LOT ${g.lot}` : ""].filter((v) => v && v !== "-").join(" ");
        const qty = model.roles.includes("qty") ? l.it.qty : "";
        lines.push(`  ${[dateShortLabel(l.entry.date), head, qty && `: ${qty}`].filter(Boolean).join(" ")}`.replace(/ : /, " : "));
      }
    }
  }
  return lines.join("\n");
}

/** 포함된 전표·품목만 — 이미지와 합계가 이것을 쓴다. */
export function includedEntries(model: ShareModel): ShareEntry[] {
  return model.entries
    .filter((e) => e.include)
    .map((e) => ({ ...e, items: e.items.filter((i) => i.include) }))
    .filter((e) => e.items.length > 0);
}

/** 수량 글("100 EA", "반품 100 EA", "225 ROLL · 532 KG")들을 단위별로 더한 글. 반품은 뺀다. */
export function sumQtyLabel(qtys: string[]): string {
  return quantityLabelByUnit(
    // 이월 줄처럼 한 칸에 "225 ROLL · 532 KG"가 들어 있어도 단위별로 나눠 읽는다
    qtys.flatMap((q) =>
      q.split("·").map((part) => {
        const isRet = part.trim().startsWith(RETURN_QTY_PREFIX.trim()); // 반품은 판매 수량에서 뺀다
        const m = part.replace(RETURN_QTY_PREFIX.trim(), "").replace(/,/g, "").match(/^\s*([-+]?\d+(?:\.\d+)?)\s*(.*)$/);
        return m ? { quantity: isRet ? -Math.abs(Number(m[1])) : Number(m[1]), unit: m[2].trim() } : { quantity: 0, unit: "" };
      }),
    ),
  );
}

export type ShareTotals = { count: number; amount: number | null; amountLabel: string; qtyLabel: string | null };
export function shareTotals(model: ShareModel): ShareTotals {
  const entries = includedEntries(model);
  const hasAmount = model.roles.includes("amount");
  const amount = hasAmount ? entries.reduce((s, e) => s + e.items.reduce((t, i) => t + (parseAmount(i.amount) ?? 0), 0), 0) : null;
  const qtyLabel = model.roles.includes("qty") ? sumQtyLabel(entries.flatMap((e) => e.items.map((i) => i.qty))) : null;
  return { count: entries.length, amount, amountLabel: "공급가액", qtyLabel };
}
