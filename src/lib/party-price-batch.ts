// 단가 저장의 서버 쪽 공용 입구 — 화면(편집 창·일괄 변경 창)·거래처/공급처 상세의 단건 폼이 모두 DB 함수 apply_price_batch(마이그레이션 307) 하나로 저장한다.
// 한 번에 저장(전부 성공 또는 전부 취소)·관리자/매니저 권한·동시 수정 감지·묶음 되돌리기는 DB 함수가 맡고, 여기서는 호출과 결과 변환만 한다.
import { PRICE_KIND, type BatchItem, type BatchRecord, type BatchResult, type BatchSkip, type PriceChange, type PriceKind, type UndoResult } from "@/lib/party-price-kind";
import type { createClient } from "@/lib/supabase/server";
import { dynamicTable } from "@/lib/party-crud";
import { chunkIds } from "@/lib/fetch-all-rows";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type RpcCall = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };

export const MAX_PRICE_CHANGES = 2000;
/** 사유(묶음 메모) 최대 글자 수 — DB 함수(apply_price_batch)와 같은 값 */
export const MAX_REASON_LENGTH = 200;
const MAX_PRICE = 9_999_999_999.99;

// 생성된 DB 타입에 아직 없는 새 함수 — 이 파일에서만 타입 없이 부른다.
const rpc = (supabase: Supabase) => (supabase as unknown as RpcCall).rpc.bind(supabase);

/** 저장 전 검증 — 문제가 있으면 사람이 읽는 문장을 돌려준다(DB 함수도 같은 규칙으로 한 번 더 검사한다). */
export function validatePriceChanges(changes: unknown, kind: PriceKind = "customer"): string | null {
  if (!Array.isArray(changes) || changes.length === 0) return "바꿀 단가가 없습니다.";
  if (changes.length > MAX_PRICE_CHANGES) return `한 번에 ${MAX_PRICE_CHANGES.toLocaleString("ko-KR")}줄까지 저장할 수 있습니다.`;
  const seen = new Set<string>();
  for (const c of changes as PriceChange[]) {
    if (!c || typeof c.productId !== "string" || !c.productId) return "잘못된 요청입니다.";
    if (c.partyId != null && (typeof c.partyId !== "string" || !c.partyId)) return "잘못된 요청입니다.";
    if (c.partyId == null && kind === "supplier") return "기본 판매가 변경은 판매단가(거래처)에서만 할 수 있습니다.";
    const key = `${c.productId}|${c.partyId ?? ""}|${c.date ?? ""}`;
    if (seen.has(key)) return "같은 항목이 두 번 들어 있습니다.";
    seen.add(key);
    if (typeof c.price !== "number" || !Number.isFinite(c.price) || c.price < 0 || c.price > MAX_PRICE) return "단가는 0 이상의 올바른 숫자여야 합니다.";
    if (c.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) return "적용일 형식이 올바르지 않습니다.";
    if (c.expected !== undefined && c.expected !== null && (typeof c.expected !== "number" || !Number.isFinite(c.expected) || c.expected < 0)) return "잘못된 요청입니다.";
  }
  return null;
}

type RawSkip = { product_id: string; party_id: string | null; reason: string; expected: number | null; current: number | null; updated_at: string | null; actor: string | null };
type RawResult = { batch_id: string | null; batch_no: number | null; applied: number; scheduled: number; base: number; unchanged: number; skipped: RawSkip[] };

export async function applyPriceBatch(supabase: Supabase, kind: PriceKind, changes: PriceChange[], memo: string | null): Promise<{ error: string } | BatchResult> {
  const invalid = validatePriceChanges(changes, kind);
  if (invalid) return { error: invalid };
  const payload = changes.map((c) => ({
    product_id: c.productId,
    party_id: c.partyId,
    price: c.price,
    date: c.date,
    // expected 키가 있느냐 없느냐가 뜻이 다르다(없음 = 검사 안 함, null = "등록 없음이어야 함")
    ...(c.expected !== undefined ? { expected: c.expected } : {}),
  }));
  const { data, error } = await rpc(supabase)("apply_price_batch", { p_kind: kind, p_changes: payload, p_memo: memo?.trim() || null });
  if (error) return { error: error.message };
  const r = data as RawResult;
  return {
    batchId: r.batch_id,
    batchNo: r.batch_no,
    applied: r.applied,
    scheduled: r.scheduled,
    base: r.base,
    unchanged: r.unchanged,
    skipped: (r.skipped ?? []).map((s): BatchSkip => ({ productId: s.product_id, partyId: s.party_id, reason: s.reason, expected: s.expected, current: s.current, updatedAt: s.updated_at, actor: s.actor })),
  };
}

export async function undoPriceBatch(supabase: Supabase, batchId: string): Promise<{ error: string } | UndoResult> {
  if (!batchId) return { error: "잘못된 요청입니다." };
  const { data, error } = await rpc(supabase)("undo_price_batch", { p_batch_id: batchId });
  if (error) return { error: error.message };
  const r = data as { restored: number; skipped: number };
  return { restored: r.restored, skipped: r.skipped };
}

export async function listPriceBatches(supabase: Supabase, kind: PriceKind, limit = 50): Promise<BatchRecord[]> {
  const { data } = await (supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { order: (c: string, o: object) => { limit: (n: number) => Promise<{ data: Record<string, unknown>[] | null }> } } } } })
    .from("price_change_batches")
    .select("id, batch_no, kind, memo, created_at, applied_count, scheduled_count, base_count, undone_at, undo_restored_count, undo_skipped_count, created_by, profiles!price_change_batches_created_by_fkey(full_name)")
    .eq("kind", kind)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []).map((r) => ({
    id: String(r.id),
    batchNo: Number(r.batch_no),
    kind: r.kind as PriceKind,
    memo: (r.memo as string | null) ?? null,
    createdAt: String(r.created_at),
    createdByName: ((r.profiles as { full_name?: string } | null)?.full_name as string | undefined) ?? null,
    appliedCount: Number(r.applied_count),
    scheduledCount: Number(r.scheduled_count),
    baseCount: Number(r.base_count),
    undoneAt: (r.undone_at as string | null) ?? null,
    undoRestored: r.undo_restored_count == null ? null : Number(r.undo_restored_count),
    undoSkipped: r.undo_skipped_count == null ? null : Number(r.undo_skipped_count),
  }));
}

export const BATCH_ITEMS_SHOWN = 500;

/** 한 묶음의 줄 목록(품목 이름·코드·규격, 거래처, 이전 → 새 단가) — 변경 이력에서 [내용 보기]를 눌렀을 때만 불러온다. 이 묶음이 요청한 종류(판매/매입)의 것이 아니면 빈 목록. */
export async function listPriceBatchItems(supabase: Supabase, kind: PriceKind, batchId: string): Promise<{ items: BatchItem[]; total: number }> {
  const k = PRICE_KIND[kind];
  const { data: batch } = await dynamicTable(supabase, "price_change_batches").select("id").eq("id", batchId).eq("kind", kind).maybeSingle();
  if (!batch) return { items: [], total: 0 };
  const { data, count } = await dynamicTable(supabase, "price_change_batch_items")
    .select("item_type, product_id, party_id, old_price, new_price, effective_date, undo_status", { count: "exact" })
    .eq("batch_id", batchId)
    .order("item_type", { ascending: true })
    .limit(BATCH_ITEMS_SHOWN);
  const rows = (data ?? []) as Record<string, unknown>[];
  const productIds = [...new Set(rows.map((r) => String(r.product_id)))];
  const partyIds = [...new Set(rows.map((r) => (r.party_id ? String(r.party_id) : "")).filter(Boolean))];
  const products = new Map<string, { name: string; sku: string; spec: string | null }>();
  for (const chunk of chunkIds(productIds)) {
    const { data: ps } = await supabase.from("products").select("id, name, sku, spec").in("id", chunk);
    for (const p of ps ?? []) products.set(p.id, { name: p.name, sku: p.sku, spec: p.spec ?? null });
  }
  const parties = new Map<string, string>();
  for (const chunk of chunkIds(partyIds)) {
    const { data: ps } = await dynamicTable(supabase, k.partyTable).select("id, name").in("id", chunk);
    for (const p of (ps ?? []) as { id: string; name: string }[]) parties.set(p.id, p.name);
  }
  const items = rows.map((r) => {
    const p = products.get(String(r.product_id));
    return {
      itemType: r.item_type as BatchItem["itemType"],
      productId: String(r.product_id),
      productName: p?.name ?? "(삭제된 품목)",
      sku: p?.sku ?? "",
      spec: p?.spec ?? null,
      partyName: r.party_id ? (parties.get(String(r.party_id)) ?? "(삭제된 거래처)") : null,
      oldPrice: r.old_price == null ? null : Number(r.old_price),
      newPrice: Number(r.new_price),
      effectiveDate: (r.effective_date as string | null) ?? null,
      undoStatus: (r.undo_status as string | null) ?? null,
    };
  });
  // 품목 → 거래처 순서로 보여 준다(기본가 줄이 그 품목의 맨 위)
  items.sort((a, b) => a.productName.localeCompare(b.productName, "ko") || (a.partyName === null ? -1 : b.partyName === null ? 1 : (a.partyName ?? "").localeCompare(b.partyName ?? "", "ko")));
  return { items, total: count ?? items.length };
}

export const priceKindLabel = (kind: PriceKind) => PRICE_KIND[kind].priceLabel;

type FormResult = { error?: string; success?: string } | undefined;

/** 거래처/공급처 상세의 단건 [단가 저장] 폼 — 편집 창과 같은 저장 함수(권한·이력·소수 규칙이 한 벌)로 처리한다. date 가 없으면 즉시 반영. */
export async function savePriceFromForm(supabase: Supabase, kind: PriceKind, formData: FormData, opts: { scheduled: boolean }): Promise<FormResult> {
  const k = PRICE_KIND[kind];
  const partyId = String(formData.get(k.partyField) ?? "");
  const productId = String(formData.get("product_id") ?? "");
  const price = Number(formData.get(opts.scheduled ? k.scheduleField : k.priceField) ?? NaN);
  const date = opts.scheduled ? String(formData.get("effective_date") ?? "") : "";
  if (!partyId || !productId || (opts.scheduled && !date)) return { error: opts.scheduled ? "상품과 적용일을 모두 입력해주세요." : "상품을 선택해주세요." };
  if (!Number.isFinite(price) || price < 0) return { error: "단가는 0 이상이어야 합니다." };
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length > MAX_REASON_LENGTH) return { error: `사유는 ${MAX_REASON_LENGTH}자까지 쓸 수 있습니다.` };
  const result = await applyPriceBatch(supabase, kind, [{ productId, partyId, price, date: date || null }], reason || null);
  if ("error" in result) return { error: result.error };
  if (opts.scheduled) return result.scheduled ? { success: "단가 변경을 예약했습니다." } : { error: "바뀐 내용이 없습니다(이미 같은 단가·같은 적용일의 예약이 있습니다)." };
  return result.applied ? { success: `${k.priceLabel}가 저장되었습니다.` } : { success: "이미 같은 단가입니다." };
}
