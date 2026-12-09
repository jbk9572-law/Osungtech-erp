import { createClient } from "@/lib/supabase/server";
import { selectInChunks } from "@/lib/fetch-all-rows";

// 옛 입고분 정합의 "어느 품목을 얼마나 정합하나" 계산 — 한 요청에서 전 품목을 계산하면 시간 제한(statement timeout)에 걸려서(운영 [이어서 적용]),
//  ① 싼 후보 목록(집계만) ② 후보 10개씩 정합량 계산(요청 하나는 몇 품목만, 4개씩 동시에) 으로 나눈다. 화면(목록)과 정리 기준일(미리보기·이어서 적용·마무리)이 같은 함수를 쓴다.
type Supabase = Awaited<ReturnType<typeof createClient>>;
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
const rpc = (s: Supabase) => s as unknown as Rpc;

const CHUNK = 10;
const PARALLEL = 4;

export type ReconcileCandidate = { productId: string; remainingTotal: number; stock: number };
export type ReconcileTarget = {
  productId: string;
  name: string;
  sku: string | null;
  stock: number;
  remainingTotal: number;
  realShortfall: number;
  excess: number;
  lotCount: number;
  oldestDate: string | null;
};

/** 입고분 남은 합계가 재고보다 많은 품목(부족 줄 계산 없는 싼 조회). 정합량은 이 중 일부만 > 0 이다. */
export async function loadReconcileCandidates(supabase: Supabase): Promise<{ error: string | null; candidates: ReconcileCandidate[] }> {
  const { data, error } = await rpc(supabase).rpc("list_fifo_reconcile_candidates");
  if (error) return { error: error.message, candidates: [] };
  const rows = ((data ?? []) as { product_id: string; remaining_total: number | string; stock: number | string }[]).map((r) => ({ productId: r.product_id, remainingTotal: Number(r.remaining_total), stock: Number(r.stock) }));
  return { error: null, candidates: rows };
}

/** 품목들의 정합량(excess) — CHUNK 개씩 PARALLEL 개 요청을 동시에. after: 선언 전 미리보기용 기준일(없으면 지금 유효한 기준일). */
export async function loadExcessOf(supabase: Supabase, ids: string[], after: string | null): Promise<{ error: string | null; excess: Map<string, number> }> {
  const excess = new Map<string, number>();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    const results = await Promise.all(chunks.slice(i, i + PARALLEL).map((c) => rpc(supabase).rpc("settlement_excess_of", { p_ids: c, p_after: after })));
    for (const res of results) {
      if (res.error) return { error: res.error.message, excess };
      for (const r of (res.data ?? []) as { product_id: string; excess: number | string }[]) excess.set(r.product_id, Number(r.excess));
    }
  }
  return { error: null, excess };
}

/** 정합할 품목(정합량 > 0). limit: 후보 중 (남은 합계 − 재고)가 큰 순으로 이만큼만 본다(목록 화면). details: 이름·입고분 수·가장 오래된 입고일까지 채울지. */
export async function loadReconcileTargets(
  supabase: Supabase,
  opts: { after?: string | null; limit?: number; details?: boolean } = {},
): Promise<{ error: string | null; targets: ReconcileTarget[] }> {
  const cand = await loadReconcileCandidates(supabase);
  if (cand.error) return { error: cand.error, targets: [] };
  const ordered = [...cand.candidates].sort((a, b) => b.remainingTotal - Math.max(b.stock, 0) - (a.remainingTotal - Math.max(a.stock, 0)));
  const picked = ordered.slice(0, opts.limit ?? ordered.length);
  const ex = await loadExcessOf(supabase, picked.map((c) => c.productId), opts.after ?? null);
  if (ex.error) return { error: ex.error, targets: [] };
  const positive = picked.filter((c) => (ex.excess.get(c.productId) ?? 0) > 0);

  const names = new Map<string, { name: string; sku: string | null }>();
  const lots = new Map<string, { n: number; oldest: string | null }>();
  if (opts.details !== false && positive.length) {
    const ids = positive.map((c) => c.productId);
    const prod = await selectInChunks<{ id: string; name: string | null; sku: string | null }, string>(ids, (chunk) => supabase.from("products").select("id, name, sku").in("id", chunk));
    for (const p of prod.data ?? []) names.set(p.id, { name: p.name ?? "품목", sku: p.sku });
    const lotRows = await selectInChunks<{ product_id: string | null; purchase_orders: { purchase_date: string } | null }, string>(ids, (chunk) =>
      supabase.from("purchase_order_items").select("product_id, purchase_orders(purchase_date)").in("product_id", chunk).gt("remaining_quantity", 0),
    );
    for (const l of lotRows.data ?? []) {
      if (!l.product_id) continue;
      const cur = lots.get(l.product_id) ?? { n: 0, oldest: null };
      const d = l.purchase_orders?.purchase_date ?? null;
      lots.set(l.product_id, { n: cur.n + 1, oldest: d && (!cur.oldest || d < cur.oldest) ? d : cur.oldest });
    }
  }
  const targets = positive
    .map((c): ReconcileTarget => {
      const excess = ex.excess.get(c.productId) ?? 0;
      const l = lots.get(c.productId);
      const n = names.get(c.productId);
      return {
        productId: c.productId,
        name: n?.name ?? "품목",
        sku: n?.sku ?? null,
        stock: c.stock,
        remainingTotal: c.remainingTotal,
        realShortfall: Math.max(c.remainingTotal - Math.max(c.stock, 0) - excess, 0),
        excess,
        lotCount: l?.n ?? 0,
        oldestDate: l?.oldest ?? null,
      };
    })
    .sort((a, b) => b.excess - a.excess || a.name.localeCompare(b.name, "ko"));
  return { error: null, targets };
}
