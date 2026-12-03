// 단가 표 읽기 — 한 품목(편집 창)·여러 품목(일괄 변경 창)·한 거래처(거래처 기준 일괄 변경)가 같은 조회 하나를 쓴다. 저장은 party-price-batch.ts(DB 함수 한 개).
import { dynamicTable } from "@/lib/party-crud";
import { PRICE_KIND, type PartyPriceRow, type PriceKind, type PriceMatrix } from "@/lib/party-price-kind";
import { applyDuePriceSchedules, applyDuePurchasePriceSchedules } from "@/lib/price-schedule";
import { chunkIds } from "@/lib/fetch-all-rows";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Rec = Record<string, unknown>;

export const MATRIX_MAX_ROWS = 2000;
export const MATRIX_MAX_PRODUCTS = 200;

/** 이미 날짜가 된 예약을 먼저 반영해 둔다 — 화면에 "지금 단가"가 실제와 같게 보이도록. */
export async function applyDueSchedules(supabase: Supabase, kind: PriceKind) {
  await (kind === "customer" ? applyDuePriceSchedules(supabase) : applyDuePurchasePriceSchedules(supabase));
}

/** scope: productIds(여러 품목) 또는 partyId(한 거래처의 전 품목). 한도를 넘으면 truncated. canEdit 은 호출부가 채운다. */
export async function fetchPriceMatrix(supabase: Supabase, kind: PriceKind, scope: { productIds?: string[]; partyId?: string }): Promise<Omit<PriceMatrix, "canEdit">> {
  const k = PRICE_KIND[kind];
  await applyDueSchedules(supabase, kind);
  const productIds = [...new Set(scope.productIds ?? [])].slice(0, MATRIX_MAX_PRODUCTS);
  const run = async (table: string, select: string, extra: (q: ReturnType<typeof dynamicTable>) => ReturnType<typeof dynamicTable>): Promise<Rec[]> => {
    const filters: ((q: ReturnType<typeof dynamicTable>) => ReturnType<typeof dynamicTable>)[] = [];
    if (scope.partyId) filters.push((q) => q.eq(k.partyField, scope.partyId));
    else for (const chunk of chunkIds(productIds)) filters.push((q) => q.in("product_id", chunk));
    const out: Rec[] = [];
    for (const f of filters) {
      const { data } = await extra(f(dynamicTable(supabase, table).select(select))).limit(MATRIX_MAX_ROWS + 1);
      out.push(...((data as Rec[] | null) ?? []));
    }
    return out;
  };
  const [prices, schedules] = await Promise.all([
    run(k.priceTable, `product_id, ${k.partyField}, ${k.priceField}, ${k.partyTable}(name)`, (q) => q),
    run(k.scheduleTable, `id, product_id, ${k.partyField}, ${k.scheduleField}, effective_date, ${k.partyTable}(name)`, (q) => q.is("applied_at", null)),
  ]);
  const byKey = new Map<string, PartyPriceRow & { productId: string }>();
  const nameOf = (r: Rec) => ((r[k.partyTable] as { name?: string } | null)?.name ?? "-");
  for (const r of prices) {
    const key = `${r.product_id}|${r[k.partyField]}`;
    byKey.set(key, { productId: String(r.product_id), partyId: String(r[k.partyField]), partyName: nameOf(r), price: Number(r[k.priceField]), scheduled: null });
  }
  for (const r of schedules) {
    const key = `${r.product_id}|${r[k.partyField]}`;
    const row = byKey.get(key) ?? { productId: String(r.product_id), partyId: String(r[k.partyField]), partyName: nameOf(r), price: null, scheduled: null };
    const cand = { id: String(r.id), price: Number(r[k.scheduleField]), date: String(r.effective_date) };
    if (!row.scheduled || cand.date < row.scheduled.date) row.scheduled = cand; // 가장 이른 예약만 보여 준다
    byKey.set(key, row);
  }
  let rows = [...byKey.values()];
  const truncated = rows.length > MATRIX_MAX_ROWS;
  if (truncated) rows = rows.slice(0, MATRIX_MAX_ROWS);
  const ids = [...new Set([...productIds, ...rows.map((r) => r.productId)])];
  const products: PriceMatrix["products"] = [];
  for (const chunk of chunkIds(ids)) {
    const { data } = await supabase.from("products").select("id, name, sku, spec, price").in("id", chunk);
    for (const p of data ?? []) products.push({ id: p.id, name: p.name, sku: p.sku, spec: p.spec ?? null, basePrice: k.hasBasePrice && p.price != null ? Number(p.price) : null });
  }
  const pname = new Map(products.map((p) => [p.id, p.name]));
  products.sort((a, b) => a.name.localeCompare(b.name, "ko"));
  rows.sort((a, b) => (pname.get(a.productId) ?? "").localeCompare(pname.get(b.productId) ?? "", "ko") || a.partyName.localeCompare(b.partyName, "ko"));
  return { products, rows, truncated };
}
