import type { SupabaseClient } from "@supabase/supabase-js";
import { selectInChunks } from "@/lib/fetch-all-rows";
import { formatKstDate } from "@/lib/kst-date";
import type { Database } from "@/types/database.types";

// 재고 입출고 기록의 reference("sales_order:<uuid>" 같은 시스템 문자열)를
// 사람이 읽는 이름("매출 #123 · 거래처명")으로 바꾼다. 수불부 화면과 엑셀이
// 같은 함수를 쓴다 — 화면마다 따로 풀어 쓰면 표기가 어긋난다.

type RefKind = "sales_order" | "purchase_order" | "work_order";

// 전표번호까지 풀 수 있는 종류. 나머지는 종류 이름만 보여 준다.
const LOOKUP_RE = /^(sales_order|purchase_order|work_order)(_reversal|_delete)?:(.+)$/;
const SUFFIX_LABEL: Record<string, string> = { _reversal: "취소", _delete: "삭제" };

const PLAIN_LABEL: Array<[string, string, TxKind]> = [
  ["stock_transfer_reversal:", "창고 이동 (취소)", "transfer_cancel"],
  ["stock_transfer:", "창고 이동", "transfer"],
  ["stock_loan_return:", "일시반출 반납", "loan_return"],
  ["stock_loan_cancel:", "일시반출 (취소)", "loan_cancel"],
  ["stock_loan:", "일시반출", "loan"],
  ["stock_count:", "재고실사", "count"],
  ["process_step_return:", "공정 반납", "work_order"],
  ["work_order_process_step:", "작업지시 공정", "work_order"],
];

const KIND_NAME: Record<RefKind, string> = { sales_order: "매출", purchase_order: "매입", work_order: "작업지시" };
const KIND_PATH: Partial<Record<RefKind, string>> = { sales_order: "sales", purchase_order: "purchases" };

// 재고 기록의 "구분" — 수불부·재고 입출고내역·엑셀이 모두 이 목록의 이름·색을 쓴다(화면마다 따로 이름 붙이지 않는다).
export type TxKind =
  | "sale" | "purchase" | "sale_cancel" | "purchase_cancel" | "transfer" | "transfer_cancel"
  | "loan" | "loan_return" | "loan_cancel" | "count" | "work_order" | "adjust" | "in" | "out";
export const TX_KIND_BADGE: Record<TxKind, { label: string; tone: "info" | "ok" | "danger" | "warn" | "muted" }> = {
  sale: { label: "매출", tone: "info" },
  purchase: { label: "매입", tone: "ok" },
  sale_cancel: { label: "매출 취소", tone: "danger" },
  purchase_cancel: { label: "매입 취소", tone: "danger" },
  transfer: { label: "창고 이동", tone: "muted" },
  transfer_cancel: { label: "창고 이동 취소", tone: "danger" },
  loan: { label: "일시반출", tone: "warn" },
  loan_return: { label: "반출 반납", tone: "warn" },
  loan_cancel: { label: "반출 취소", tone: "danger" },
  count: { label: "재고실사", tone: "warn" },
  work_order: { label: "작업지시", tone: "muted" },
  adjust: { label: "재고 조정", tone: "warn" },
  in: { label: "입고", tone: "ok" },
  out: { label: "출고", tone: "info" },
};
/** 참조가 없는 기록의 구분 — 입출고 종류로 정한다. */
export const kindOfPlainTx = (type: string): TxKind => (type === "in" ? "in" : type === "out" ? "out" : "adjust");

export type ReferenceInfo = {
  label: string;
  href: string | null;
  kind: TxKind;
  /** 거래처(전표가 삭제됐으면 감사 로그에서 복구) */
  party: string | null;
  /** 한 줄 설명 — 예: "11/27 김준법 삭제 · 에이플랜트 · 전표 4924". 설명할 게 없으면 null */
  detail: string | null;
};

export type Parsed = { kind: RefKind; id: string; suffix: string };

function parse(reference: string): Parsed | null {
  const m = reference.match(LOOKUP_RE);
  if (!m) return null;
  return { kind: m[1] as RefKind, suffix: m[2] ?? "", id: m[3] };
}

function plainInfo(reference: string): { label: string; kind: TxKind } {
  const hit = PLAIN_LABEL.find(([prefix]) => reference.startsWith(prefix));
  return hit ? { label: hit[1], kind: hit[2] } : { label: reference, kind: "adjust" };
}

/** 구분 이름 + 한 줄 설명을 만든다(순수 함수 — 시험 가능). deleted 는 감사 로그에서 복구한 삭제 정보. */
export type DeletedInfo = { docNo: number | null; party: string | null; deletedAt: string; deletedBy: string | null };
export function describeOrderRef(
  p: Parsed,
  found: { docNo: number; party: string | null } | undefined,
  deleted: DeletedInfo | undefined,
  fmtDate: (iso: string) => string,
): { kind: TxKind; party: string | null; detail: string | null } {
  const isSale = p.kind === "sales_order";
  const isOrder = p.kind === "sales_order" || p.kind === "purchase_order";
  if (!isOrder) return { kind: "work_order", party: null, detail: null };
  const name = isSale ? "매출" : "매입";
  const docNo = found?.docNo ?? deleted?.docNo ?? null;
  const party = found?.party ?? deleted?.party ?? null;
  const delText = deleted ? `${fmtDate(deleted.deletedAt)}${deleted.deletedBy ? ` ${deleted.deletedBy}` : ""} 삭제` : null;
  const head = [party, docNo != null ? `전표 ${docNo}` : null].filter(Boolean).join(" · ");
  if (p.suffix === "_reversal") {
    // 전표가 아직 있으면 수정으로 생긴 되돌림, 없으면 삭제로 생긴 되돌림
    return found
      ? { kind: isSale ? "sale_cancel" : "purchase_cancel", party, detail: `${name} 수정으로 이전 내용 취소${head ? ` · ${head}` : ""}` }
      : { kind: isSale ? "sale_cancel" : "purchase_cancel", party, detail: [delText ?? `${name} 삭제로 취소`, head].filter(Boolean).join(" · ") };
  }
  return found
    ? { kind: isSale ? "sale" : "purchase", party, detail: null }
    : { kind: isSale ? "sale" : "purchase", party, detail: ["원래 전표", delText ?? "삭제된 전표", head].filter(Boolean).join(" · ") };
}

/** 참조 문자열 목록 → { 원문: {label, href} } (전표번호·거래처는 DB에서 한 번에 조회) */
export async function resolveInventoryReferences(
  supabase: SupabaseClient<Database>,
  references: Array<string | null | undefined>,
): Promise<Map<string, ReferenceInfo>> {
  const out = new Map<string, ReferenceInfo>();
  const parsed = new Map<string, Parsed>();
  for (const ref of new Set(references.filter((r): r is string => !!r))) {
    const p = parse(ref);
    if (p) parsed.set(ref, p);
    else {
      const pl = plainInfo(ref);
      out.set(ref, { label: pl.label, href: null, kind: pl.kind, party: null, detail: null });
    }
  }
  const idsOf = (kind: RefKind) => [...new Set([...parsed.values()].filter((p) => p.kind === kind).map((p) => p.id))];

  const [sales, purchases, works] = await Promise.all([
    selectInChunks(idsOf("sales_order"), (idChunk) => supabase.from("sales_orders").select("id, doc_no, customers(name)").in("id", idChunk)),
    selectInChunks(idsOf("purchase_order"), (idChunk) =>
      supabase.from("purchase_orders").select("id, doc_no, suppliers(name)").in("id", idChunk),
    ),
    selectInChunks(idsOf("work_order"), (idChunk) => supabase.from("work_orders").select("id, doc_no").in("id", idChunk)),
  ]);

  // 지워진 전표의 거래처·번호·삭제한 사람은 감사 로그에서 복구한다(읽기 전용 RPC, 권한·회사 구분은 DB 안에서 걸림).
  const foundIds = new Set([...(sales.data ?? []).map((r) => r.id), ...(purchases.data ?? []).map((r) => r.id)]);
  const missing = (kind: RefKind) => idsOf(kind).filter((id) => !foundIds.has(id));
  const [delSales, delPurchases] = await Promise.all([
    missing("sales_order").length ? supabase.rpc("get_deleted_order_info", { p_kind: "sale", p_ids: missing("sales_order") }) : Promise.resolve({ data: [] }),
    missing("purchase_order").length ? supabase.rpc("get_deleted_order_info", { p_kind: "purchase", p_ids: missing("purchase_order") }) : Promise.resolve({ data: [] }),
  ]);
  const deletedById = new Map<string, DeletedInfo>();
  for (const d of [...(delSales.data ?? []), ...(delPurchases.data ?? [])]) {
    deletedById.set(d.order_id, { docNo: d.doc_no, party: d.party_name, deletedAt: d.deleted_at, deletedBy: d.deleted_by_name });
  }
  const fmtDate = (iso: string) => formatKstDate(iso, { month: "numeric", day: "numeric" }).replace(/\.\s*$/, "").replace(/\.\s*/, "/");

  const info = new Map<string, { docNo: number; party: string | null }>();
  for (const r of sales.data ?? []) info.set(`sales_order:${r.id}`, { docNo: r.doc_no, party: r.customers?.name ?? null });
  for (const r of purchases.data ?? [])
    info.set(`purchase_order:${r.id}`, { docNo: r.doc_no, party: r.suppliers?.name ?? null });
  for (const r of works.data ?? []) info.set(`work_order:${r.id}`, { docNo: r.doc_no, party: null });

  for (const [ref, p] of parsed) {
    const found = info.get(`${p.kind}:${p.id}`);
    const deleted = deletedById.get(p.id);
    const suffix = SUFFIX_LABEL[p.suffix] ? ` (${SUFFIX_LABEL[p.suffix]})` : "";
    // 전표가 지워졌으면 감사 로그에서 번호·거래처를 복구하고, 그것도 없으면 종류만 보여 준다(시스템 문자열은 노출하지 않는다)
    const docNo = found?.docNo ?? deleted?.docNo ?? null;
    const party = found?.party ?? deleted?.party ?? null;
    const base = docNo != null || party
      ? `${KIND_NAME[p.kind]}${docNo != null ? ` #${docNo}` : ""}${party ? ` · ${party}` : ""}${found ? "" : " (삭제된 전표)"}`
      : `${KIND_NAME[p.kind]} (삭제된 전표)`;
    const path = KIND_PATH[p.kind];
    const d = describeOrderRef(p, found, deleted, fmtDate);
    out.set(ref, { label: `${base}${suffix}`, href: found && path ? `/${path}/${p.id}` : null, kind: d.kind, party: d.party, detail: d.detail });
  }
  return out;
}
