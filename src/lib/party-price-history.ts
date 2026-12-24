// 단가 변경 이력(줄별) 조회 — 묶음(일괄 변경 한 번)에 상관없이 "누가 언제 어느 거래처의 어느 품목 단가를 얼마에서 얼마로, 왜" 바꿨는지를 검색한다.
// 단가 저장은 편집 창·일괄 변경·거래처/공급처 상세의 단건 폼이 모두 DB 함수 apply_price_batch 하나를 거치므로(party-price-batch.ts),
// 이력 줄은 전부 price_change_batch_items 에 남아 있다 — 사유는 그 묶음의 메모(price_change_batches.memo)를 "사유"라는 이름으로 보여 준다.
import { dynamicTable } from "@/lib/party-crud";
import { chunkIds } from "@/lib/fetch-all-rows";
import { isValidYmd } from "@/lib/kst-date";
import { matchesDirection } from "@/lib/party-price-history-calc";
import { PRICE_KIND, type PriceHistoryFilter, type PriceHistoryLine, type PriceHistoryResult, type PriceHistoryStatus, type PriceKind } from "@/lib/party-price-kind";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Rec = Record<string, unknown>;

/** 한 번에 보여 주는 줄 수 / 묶음 수 / 묶음 하나에서 읽는 줄 수 한도 — 넘으면 truncated 로 알린다. */
export const HISTORY_SHOWN = 300;
const BATCH_FETCH = 500;
const ITEM_FETCH = 1000;
const NAME_MATCH_LIMIT = 200;

/** 한국 날짜(YYYY-MM-DD)의 시작/끝을 UTC 시각 문자열로 — 묶음 시각(created_at)과 비교한다. */
const startOfKstDay = (ymd: string) => `${ymd}T00:00:00+09:00`;
const endOfKstDay = (ymd: string) => `${ymd}T23:59:59.999+09:00`;

/** LIKE 검색어에서 와일드카드·쉼표·괄호를 없앤다(PostgREST 필터 문법을 깨지 않게). */
const likeTerm = (q: string) => q.replace(/[%_,()\\]/g, " ").trim().slice(0, 50);

export function normalizeHistoryFilter(raw: unknown): PriceHistoryFilter | null {
  const f = (raw && typeof raw === "object" ? raw : {}) as Rec;
  const out: PriceHistoryFilter = { direction: "all" };
  for (const key of ["from", "to"] as const) {
    const v = f[key];
    if (v == null || v === "") continue;
    if (typeof v !== "string" || !isValidYmd(v)) return null;
    out[key] = v;
  }
  if (f.direction === "up" || f.direction === "down") out.direction = f.direction;
  if (typeof f.q === "string" && f.q.trim()) out.q = f.q.trim().slice(0, 50);
  return out;
}

export async function searchPriceHistory(supabase: Supabase, kind: PriceKind, rawFilter: PriceHistoryFilter): Promise<PriceHistoryResult> {
  const filter = normalizeHistoryFilter(rawFilter) ?? { direction: "all" as const };
  const k = PRICE_KIND[kind];
  const direction = filter.direction ?? "all";
  const q = filter.q ? likeTerm(filter.q) : "";

  // 1) 기간 안의 묶음(최신순)
  let bq = dynamicTable(supabase, "price_change_batches")
    .select("id, batch_no, memo, created_at, undone_at, profiles!price_change_batches_created_by_fkey(full_name)")
    .eq("kind", kind);
  if (filter.from) bq = bq.gte("created_at", startOfKstDay(filter.from));
  if (filter.to) bq = bq.lte("created_at", endOfKstDay(filter.to));
  const { data: batchData } = await bq.order("created_at", { ascending: false }).limit(BATCH_FETCH);
  const batches = new Map<string, Rec>(((batchData ?? []) as Rec[]).map((b) => [String(b.id), b]));
  let truncated = batches.size >= BATCH_FETCH;
  if (!batches.size) return { lines: [], truncated: false };
  const batchIds = [...batches.keys()];

  // 2) 그 묶음들의 줄 — 검색어가 있으면 (사유가 맞는 묶음의 전부) + (품목·거래처 이름이 맞는 줄)
  const itemSelect = "id, batch_id, item_type, product_id, party_id, record_id, old_price, new_price, effective_date, undo_status";
  const fetchItems = async (filterFn: (qq: ReturnType<typeof dynamicTable>) => ReturnType<typeof dynamicTable>, ids: string[]): Promise<Rec[]> => {
    const out: Rec[] = [];
    for (const chunk of chunkIds(ids, 100)) {
      const { data } = await filterFn(dynamicTable(supabase, "price_change_batch_items").select(itemSelect).in("batch_id", chunk)).limit(ITEM_FETCH);
      const rows = (data ?? []) as Rec[];
      if (rows.length >= ITEM_FETCH) truncated = true;
      out.push(...rows);
    }
    return out;
  };
  let items: Rec[];
  if (!q) {
    items = await fetchItems((x) => x, batchIds);
  } else {
    const lower = q.toLowerCase();
    const memoIds = batchIds.filter((id) => String(batches.get(id)?.memo ?? "").toLowerCase().includes(lower));
    const [prodRes, partyRes] = await Promise.all([
      dynamicTable(supabase, "products").select("id").or(`name.ilike.%${q}%,sku.ilike.%${q}%`).limit(NAME_MATCH_LIMIT),
      dynamicTable(supabase, k.partyTable).select("id").ilike("name", `%${q}%`).limit(NAME_MATCH_LIMIT),
    ]);
    const productIds = ((prodRes.data ?? []) as { id: string }[]).map((r) => r.id);
    const partyIds = ((partyRes.data ?? []) as { id: string }[]).map((r) => r.id);
    const parts: Rec[][] = [];
    if (memoIds.length) parts.push(await fetchItems((x) => x, memoIds));
    for (const chunk of chunkIds(productIds, 100)) parts.push(await fetchItems((x) => x.in("product_id", chunk), batchIds));
    for (const chunk of chunkIds(partyIds, 100)) parts.push(await fetchItems((x) => x.in("party_id", chunk), batchIds));
    const byId = new Map<string, Rec>();
    for (const r of parts.flat()) byId.set(String(r.id), r);
    items = [...byId.values()];
  }

  // 3) 이름(품목·거래처)과 예약의 지금 상태
  const productIdList = [...new Set(items.map((r) => String(r.product_id)))];
  const partyIdList = [...new Set(items.map((r) => (r.party_id ? String(r.party_id) : "")).filter(Boolean))];
  const scheduleIds = items.filter((r) => r.item_type === "schedule").map((r) => String(r.record_id));
  const products = new Map<string, { name: string; sku: string; spec: string | null }>();
  const parties = new Map<string, string>();
  const schedules = new Map<string, { price: number; date: string; applied: boolean }>();
  await Promise.all([
    (async () => {
      for (const chunk of chunkIds(productIdList)) {
        const { data } = await supabase.from("products").select("id, name, sku, spec").in("id", chunk);
        for (const p of data ?? []) products.set(p.id, { name: p.name, sku: p.sku, spec: p.spec ?? null });
      }
    })(),
    (async () => {
      for (const chunk of chunkIds(partyIdList)) {
        const { data } = await dynamicTable(supabase, k.partyTable).select("id, name").in("id", chunk);
        for (const p of (data ?? []) as { id: string; name: string }[]) parties.set(p.id, p.name);
      }
    })(),
    (async () => {
      for (const chunk of chunkIds(scheduleIds)) {
        const { data } = await dynamicTable(supabase, k.scheduleTable).select(`id, ${k.scheduleField}, effective_date, applied_at`).in("id", chunk);
        for (const s of (data ?? []) as Rec[]) schedules.set(String(s.id), { price: Number(s[k.scheduleField]), date: String(s.effective_date), applied: s.applied_at != null });
      }
    })(),
  ]);

  const lines: PriceHistoryLine[] = [];
  for (const r of items) {
    const b = batches.get(String(r.batch_id));
    if (!b) continue;
    const isSchedule = r.item_type === "schedule";
    const sched = isSchedule ? schedules.get(String(r.record_id)) : undefined;
    let status: PriceHistoryStatus = "applied";
    if (b.undone_at && r.undo_status === "restored") status = "undone";
    else if (isSchedule) status = !sched ? "cancelled" : sched.applied ? "applied" : "scheduled";
    const prod = products.get(String(r.product_id));
    lines.push({
      id: String(r.id),
      batchId: String(r.batch_id),
      batchNo: Number(b.batch_no),
      createdAt: String(b.created_at),
      createdByName: ((b.profiles as { full_name?: string } | null)?.full_name as string | undefined) ?? null,
      partyName: r.party_id ? (parties.get(String(r.party_id)) ?? "(삭제된 거래처)") : null,
      productName: prod?.name ?? "(삭제된 품목)",
      sku: prod?.sku ?? "",
      spec: prod?.spec ?? null,
      oldPrice: r.old_price == null ? null : Number(r.old_price),
      // 예약은 등록 뒤 [수정]으로 단가·적용일이 바뀔 수 있어 지금 예약 값을 보여 준다
      newPrice: sched && !sched.applied ? sched.price : Number(r.new_price),
      effectiveDate: sched && !sched.applied ? sched.date : ((r.effective_date as string | null) ?? null),
      reason: (b.memo as string | null) ?? null,
      status,
    });
  }
  const shown = lines
    .filter((l) => matchesDirection(l, direction))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.productName.localeCompare(b.productName, "ko") || (a.partyName ?? "").localeCompare(b.partyName ?? "", "ko"));
  if (shown.length > HISTORY_SHOWN) truncated = true;
  return { lines: shown.slice(0, HISTORY_SHOWN), truncated };
}

/** 예약(적용 전)한 줄들의 사유 — 거래처/공급처 상세의 예약 목록에 같이 보여 준다. 키 = 예약 id. 사유가 없으면 빠진다. */
export async function loadScheduleReasons(supabase: Supabase, scheduleIds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const chunk of chunkIds(scheduleIds, 100)) {
    const { data } = await dynamicTable(supabase, "price_change_batch_items")
      .select("record_id, price_change_batches!inner(memo, created_at)")
      .eq("item_type", "schedule")
      .in("record_id", chunk);
    const latest = new Map<string, { memo: string; at: string }>();
    for (const r of (data ?? []) as { record_id: string; price_change_batches: { memo: string | null; created_at: string } | { memo: string | null; created_at: string }[] }[]) {
      const b = Array.isArray(r.price_change_batches) ? r.price_change_batches[0] : r.price_change_batches;
      if (!b?.memo) continue;
      const prev = latest.get(r.record_id);
      if (!prev || b.created_at > prev.at) latest.set(r.record_id, { memo: b.memo, at: b.created_at });
    }
    for (const [id, v] of latest) out[id] = v.memo;
  }
  return out;
}
