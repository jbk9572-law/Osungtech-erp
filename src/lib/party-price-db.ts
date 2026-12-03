// 한 품목의 거래처별(공급처별) 단가 읽기·저장 — 매출 단가와 매입 단가가 PRICE_KIND 표 하나로 같은 코드를 탄다.
// 저장 규칙: 적용일이 없거나 오늘 이전이면 즉시 반영(거래처+품목당 최신 단가 1건 upsert), 내일 이후면 단가 예약(price_change_schedules).
// 변경 이력은 DB 트리거(price_change_audit_log)가 남긴다 — 여기서 따로 기록하지 않는다.
import { dynamicTable, upsertPartyPrice, schedulePartyPriceChange, updatePartyPriceSchedule } from "@/lib/party-crud";
import { PRICE_KIND, type PartyPriceChange, type PartyPriceRow, type PriceKind, type ProductPartyPrices } from "@/lib/party-price-kind";
import { applyDuePriceSchedules, applyDuePurchasePriceSchedules } from "@/lib/price-schedule";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const MAX_PRICE_CHANGES = 500;
const MAX_PRICE = 9_999_999_999.99;

/** 이미 날짜가 된 예약을 먼저 반영한다 — 안 그러면 방금 저장한 즉시 단가를 다음 화면 열 때 옛 예약이 덮어쓴다. */
export async function applyDueSchedules(supabase: Supabase, kind: PriceKind) {
  await (kind === "customer" ? applyDuePriceSchedules(supabase) : applyDuePurchasePriceSchedules(supabase));
}

export async function fetchProductPartyPrices(supabase: Supabase, kind: PriceKind, productId: string): Promise<ProductPartyPrices> {
  const k = PRICE_KIND[kind];
  await applyDueSchedules(supabase, kind);
  type PriceRec = Record<string, unknown> & { [key: string]: unknown };
  const [prices, schedules, product] = await Promise.all([
    fetchAllRows<PriceRec>((from, to) =>
      dynamicTable(supabase, k.priceTable).select(`${k.partyField}, ${k.priceField}, ${k.partyTable}(name)`).eq("product_id", productId).range(from, to).order("id", { ascending: true }),
    ),
    fetchAllRows<PriceRec>((from, to) =>
      dynamicTable(supabase, k.scheduleTable).select(`id, ${k.partyField}, ${k.scheduleField}, effective_date, ${k.partyTable}(name)`).eq("product_id", productId).is("applied_at", null).range(from, to).order("id", { ascending: true }),
    ),
    kind === "customer" ? supabase.from("products").select("price").eq("id", productId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const byParty = new Map<string, PartyPriceRow>();
  const nameOf = (r: PriceRec) => ((r[k.partyTable] as { name?: string } | null)?.name ?? "-");
  for (const r of prices) {
    const id = String(r[k.partyField]);
    byParty.set(id, { partyId: id, partyName: nameOf(r), price: Number(r[k.priceField]), scheduled: null });
  }
  for (const r of schedules) {
    const id = String(r[k.partyField]);
    const row = byParty.get(id) ?? { partyId: id, partyName: nameOf(r), price: null, scheduled: null };
    const cand = { id: String(r.id), price: Number(r[k.scheduleField]), date: String(r.effective_date) };
    if (!row.scheduled || cand.date < row.scheduled.date) row.scheduled = cand; // 가장 이른 예약만 보여 준다
    byParty.set(id, row);
  }
  const base = (product.data as { price?: number | null } | null)?.price;
  return { basePrice: base == null ? null : Number(base), rows: [...byParty.values()].sort((a, b) => a.partyName.localeCompare(b.partyName, "ko")) };
}

/** 저장 전 검증 — 문제가 있으면 사람이 읽는 문장을 돌려준다. */
export function validatePriceChanges(changes: unknown): string | null {
  if (!Array.isArray(changes) || changes.length === 0) return "바꿀 단가가 없습니다.";
  if (changes.length > MAX_PRICE_CHANGES) return `한 번에 ${MAX_PRICE_CHANGES}곳까지 저장할 수 있습니다.`;
  const seen = new Set<string>();
  for (const c of changes as PartyPriceChange[]) {
    if (!c || typeof c.partyId !== "string" || !c.partyId) return "잘못된 요청입니다.";
    if (seen.has(c.partyId)) return "같은 거래처가 두 번 들어 있습니다.";
    seen.add(c.partyId);
    if (typeof c.price !== "number" || !Number.isFinite(c.price) || c.price < 0 || c.price > MAX_PRICE) return "단가는 0 이상의 올바른 숫자여야 합니다.";
    if (c.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) return "적용일 형식이 올바르지 않습니다.";
  }
  return null;
}

export type SavePricesResult = { saved: number; scheduled: number; failed: { partyId: string; message: string }[] };

export async function savePartyPriceChanges(supabase: Supabase, kind: PriceKind, productId: string, changes: PartyPriceChange[], today: string, userId: string | null): Promise<SavePricesResult> {
  const k = PRICE_KIND[kind];
  await applyDueSchedules(supabase, kind);
  const result: SavePricesResult = { saved: 0, scheduled: 0, failed: [] };
  // 같은 거래처·같은 적용일의 대기 예약이 이미 있으면 새로 쌓지 않고 그 예약의 단가를 고친다(예약 중복 방지).
  const pending = await fetchAllRows<Record<string, unknown>>((from, to) =>
    dynamicTable(supabase, k.scheduleTable).select(`id, ${k.partyField}, effective_date`).eq("product_id", productId).is("applied_at", null).range(from, to).order("id", { ascending: true }),
  );
  const pendingId = new Map(pending.map((p) => [`${p[k.partyField]}|${p.effective_date}`, String(p.id)]));
  const run = async (c: PartyPriceChange) => {
    const future = !!c.date && c.date > today;
    try {
      if (!future) {
        const err = await upsertPartyPrice(supabase, k.priceTable, k.partyField, c.partyId, productId, k.priceField, c.price);
        if (err) return result.failed.push({ partyId: c.partyId, message: err.error });
        result.saved += 1;
        return;
      }
      const existing = pendingId.get(`${c.partyId}|${c.date}`);
      if (existing) {
        const upd = await updatePartyPriceSchedule(supabase, k.scheduleTable, existing, k.scheduleField, c.price, c.date!);
        if (upd.error || !upd.data?.length) return result.failed.push({ partyId: c.partyId, message: "예약 수정에 실패했습니다." });
      } else {
        const err = await schedulePartyPriceChange(supabase, k.scheduleTable, k.partyField, c.partyId, productId, k.scheduleField, c.price, c.date!, userId);
        if (err) return result.failed.push({ partyId: c.partyId, message: err.error });
      }
      result.scheduled += 1;
    } catch (e) {
      result.failed.push({ partyId: c.partyId, message: e instanceof Error ? e.message : "저장에 실패했습니다." });
    }
  };
  // 한 번에 20곳씩 — 서버·DB 연결을 한꺼번에 몰아 쓰지 않게.
  for (let i = 0; i < changes.length; i += 20) await Promise.all(changes.slice(i, i + 20).map(run));
  return result;
}
