import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { SettlementCard, type CurrentSettlement } from "@/components/grid/settlement-card";
import { ReconcileListA, type ReconcileBatchRow, type ReconcileProductRow } from "@/components/grid/reconcile-list-a";
import { createClient } from "@/lib/supabase/server";
import { getCurrentActor } from "@/lib/current-actor";
import { isoDaysAgo } from "@/lib/kst-date";

// 생성된 DB 타입에 아직 없는 새 함수·테이블(마이그레이션 317) — 이 파일에서만 타입 없이 부른다.
type Loose = {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
  from: (t: string) => {
    select: (c: string) => {
      is: (col: string, v: null) => { gte: (col: string, v: string) => { order: (col: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> } } };
    };
  };
};

type ProductDb = {
  product_id: string;
  product_name: string | null;
  sku: string | null;
  stock: number | string;
  remaining_total: number | string;
  real_shortfall: number | string;
  excess: number | string;
  lot_count: number;
  oldest_date: string | null;
};
type BatchDb = {
  id: string;
  reduced_quantity: number | string;
  lot_count: number;
  created_at: string;
  products: { name: string | null; sku: string | null } | null;
};

// 옛 입고분 정합 — 선입선출 도입 전에 팔린 수량은 입고분 "남은 수량"에서 빠지지 않아, 남은 합계가 실제 재고보다 많다(마이그레이션 317).
// 정합하면 오래된 입고분부터 그만큼을 차감(재구성)한다. 재고 수량·판매 금액·세금계산서는 바뀌지 않고 되돌릴 수 있다. 적용·되돌리기는 관리자만(DB 함수가 최종으로 막는다).
export default async function ReconcilePage() {
  const supabase = await createClient();
  const loose = supabase as unknown as Loose;
  const { isAdmin } = await getCurrentActor(supabase);

  const [prodRes, batchRes, settleRes] = await Promise.all([
    loose.rpc("list_fifo_reconcile_products", { p_limit: 200 }),
    loose
      .from("fifo_reconcile_batches")
      .select("id, reduced_quantity, lot_count, created_at, products(name, sku)")
      .is("undone_at", null)
      .gte("created_at", isoDaysAgo(90))
      .order("created_at", { ascending: false })
      .limit(100),
    // 지금 유효한 정리 기준일(되돌리지 않은 선언 중 가장 늦은 것)
    (supabase as unknown as { from: (t: string) => { select: (c: string) => { is: (c: string, v: null) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> } } } } })
      .from("inventory_settlements")
      .select("id, cutoff_date, product_count, reduced_quantity, shortfall_lines, ack_rows, created_at")
      .is("undone_at", null)
      .order("cutoff_date", { ascending: false })
      .limit(1),
  ]);

  const products: ReconcileProductRow[] = ((prodRes.error ? [] : prodRes.data ?? []) as ProductDb[]).map((r) => ({
    productId: r.product_id,
    name: r.product_name ?? "품목",
    sku: r.sku,
    stock: Number(r.stock),
    remainingTotal: Number(r.remaining_total),
    realShortfall: Number(r.real_shortfall),
    excess: Number(r.excess),
    lotCount: r.lot_count,
    oldestDate: r.oldest_date,
  }));
  const batches: ReconcileBatchRow[] = ((batchRes.error ? [] : batchRes.data ?? []) as BatchDb[]).map((r) => ({
    batchId: r.id,
    name: r.products?.name ?? "품목",
    sku: r.products?.sku ?? null,
    reduced: Number(r.reduced_quantity),
    lotCount: r.lot_count,
    createdAt: r.created_at,
  }));
  const sRow = ((settleRes.error ? [] : settleRes.data ?? []) as { id: string; cutoff_date: string; product_count: number; reduced_quantity: number | string; shortfall_lines: number; ack_rows: number; created_at: string }[])[0];
  const current: CurrentSettlement | null = sRow
    ? { id: sRow.id, cutoffDate: sRow.cutoff_date, productCount: sRow.product_count, reducedQuantity: Number(sRow.reduced_quantity), shortfallLines: sRow.shortfall_lines, ackRows: sRow.ack_rows, createdAt: sRow.created_at }
    : null;
  const loadFailed = !!prodRes.error;

  return (
    <div>
      <ListPageHeader title="재고관리 > 입고분 정합" />
      <InventorySubTabs />
      <PageGuide>
        예전(선입선출 도입 전)에 판 수량은 입고분 남은 수량에서 빠지지 않아, <b>입고분 남은 합계가 실제 재고보다 많은 품목</b>이 있습니다. 그대로 두면 앞으로의 판매가 오래된(0원일 수 있는) 입고분부터 원가를 가져갑니다.
        [정합]하면 그 차이만큼을 <b>오래된 입고분부터</b> 차감합니다. 재고 수량·판매 금액·세금계산서는 바뀌지 않고, 정합은 [되돌리기]로 취소할 수 있습니다. 최근 6개월의 입고 전 출고는 따로 연결해야 하므로 제외됩니다.
      </PageGuide>
      {loadFailed && <p className="erp-u-danger">목록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>}
      <SettlementCard current={current} canManage={isAdmin} />
      <ReconcileListA products={products} batches={batches} canManage={isAdmin} />
    </div>
  );
}
