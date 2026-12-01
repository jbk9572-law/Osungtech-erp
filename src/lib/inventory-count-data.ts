// 재고 실사 화면들(이력·새 실사 작업·클래식)이 같이 쓰는 데이터 불러오기 — 화면마다 똑같은 조회를 따로 쓰지 않는다(개발헌법 3번).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { CountRow } from "@/components/inventory-count-form";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { findWarehouseQuantity, sumInventoryQuantity } from "@/lib/inventory-quantity";
import { loadWarehousePending, onHandFor } from "@/lib/inventory-on-hand";

export type CountTxRow = {
  id: string;
  product_id: string;
  quantity: number;
  reference: string | null;
  note: string | null;
  created_at: string;
  products: { sku: string; name: string; spec: string | null; unit: string } | null;
  profiles: { full_name: string | null } | null;
};

export type CountSession = {
  reference: string;
  createdAt: string;
  authorName: string | null;
  note: string | null;
  items: { id: string; productId: string; sku: string; name: string; spec: string | null; unit: string; delta: number }[];
};

export type CountProduct = {
  id: string;
  sku: string;
  name: string;
  spec: string | null;
  unit: string;
  reorder_point: number | null;
  base_package_qty: number | null;
  package_type: string | null;
  parent_product_id: string | null;
  categories: { name: string } | null;
  inventory: { quantity: number; warehouse_id: string }[];
};

// submitStockCount 가 사용자가 입력한 사유를 "재고실사: <사유>" 형태로 note 에 남긴다 — 앞의 고정 문구를 떼고 사유만 보여준다.
export function extractCountNote(note: string | null): string | null {
  if (!note) return null;
  const prefix = "재고실사: ";
  return note.startsWith(prefix) ? note.slice(prefix.length) : null;
}

export async function loadCountProductsAndWarehouses(supabase: SupabaseClient<Database>) {
  const [products, warehouses] = await Promise.all([
    fetchAllRows<CountProduct>((from, to) =>
      supabase
        .from("products")
        .select("id, sku, name, spec, unit, reorder_point, base_package_qty, package_type, parent_product_id, categories(name), inventory(quantity, warehouse_id)")
        .order("name")
        .range(from, to),
    ),
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from("warehouses").select("id, name").order("created_at", { ascending: true }).range(from, to),
    ),
  ]);
  return { products, warehouses };
}

/** 실사 대상 창고의 "전산 재고"(오늘까지의 실재고) 행 — 저장 쪽 계산 기준과 같다. */
export async function buildCountRows(supabase: SupabaseClient<Database>, products: CountProduct[], warehouseId: string): Promise<CountRow[]> {
  const pendingByProduct = await loadWarehousePending(supabase, warehouseId);
  return products.map((p) => {
    const h = onHandFor(findWarehouseQuantity(p.inventory, warehouseId), pendingByProduct.get(p.id));
    return {
      productId: p.id,
      sku: p.sku,
      name: p.name,
      spec: p.spec,
      unit: p.unit,
      systemQuantity: h.onHand,
      pendingIn: h.pendingIn,
      pendingOut: h.pendingOut,
      basePackageQty: p.base_package_qty,
      packageType: p.package_type,
      categoryName: p.categories?.name ?? null,
    };
  });
}

/** 재고실사(submitStockCount)가 남긴 조정만 — reference 의 "stock_count:" 접두어가 표식이다. 회차별로 묶어 최근순으로 돌려준다. */
export async function loadCountSessions(supabase: SupabaseClient<Database>) {
  const countTx = await fetchAllRows<CountTxRow>((from, to) =>
    supabase
      .from("inventory_transactions")
      .select("id, product_id, quantity, reference, note, created_at, products(sku, name, spec, unit), profiles!created_by(full_name)")
      .like("reference", "stock_count:%")
      .order("created_at", { ascending: true })
      .range(from, to),
  );
  const byRef = new Map<string, CountSession>();
  for (const t of countTx) {
    const ref = t.reference ?? "";
    let s = byRef.get(ref);
    if (!s) {
      s = { reference: ref, createdAt: t.created_at, authorName: t.profiles?.full_name ?? null, note: extractCountNote(t.note), items: [] };
      byRef.set(ref, s);
    }
    s.items.push({ id: t.id, productId: t.product_id, sku: t.products?.sku ?? "-", name: t.products?.name ?? "(삭제된 품목)", spec: t.products?.spec ?? null, unit: t.products?.unit ?? "", delta: t.quantity });
  }
  const sessions = Array.from(byRef.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { countTx, sessions, sessionsByRef: byRef };
}

export type CountDetailRow = { productId: string; sku: string; name: string; spec: string | null; unit: string; before: number; after: number; delta: number };

/**
 * 한 회차에서 조정된 품목들의 "이전/이후" 수량 — 그 회차의 조정분(delta)만으로는 알 수 없다(그 사이 다른 매출/매입으로도 재고가 바뀐다).
 * get_product_ledger_rows 가 품목별 전체 입출고 이력을 거래일자 오름차순 + 재고실사 앵커까지 반영해 정확한 잔량을 돌려준다(/inventory/item 과 같은 계산).
 */
export async function loadCountSessionDetail(supabase: SupabaseClient<Database>, session: CountSession): Promise<CountDetailRow[]> {
  const productIds = Array.from(new Set(session.items.map((i) => i.productId)));
  const balanceAfterById = new Map<string, number>();
  await Promise.all(
    productIds.map(async (pid) => {
      const { data } = await supabase.rpc("get_product_ledger_rows", { p_product_id: pid });
      for (const t of data ?? []) balanceAfterById.set(t.id, t.balance_after);
    }),
  );
  return session.items.map((item) => {
    const after = balanceAfterById.get(item.id) ?? 0;
    return { productId: item.productId, sku: item.sku, name: item.name, spec: item.spec, unit: item.unit, before: after - item.delta, after, delta: item.delta };
  });
}

const DAY_MS = 24 * 3600 * 1000;
/** 실사 이력 요약(목록 머리) — "마지막 실사가 며칠 전인지"와 조정 이력이 없는/오래된 품목 수. 현재 시각을 쓰므로 화면 본문이 아니라 여기서 계산한다. */
export function summarizeCountCoverage(products: CountProduct[], sessions: CountSession[]) {
  const now = Date.now();
  const lastAdjustedAt = new Map<string, string>();
  for (const s of sessions) for (const it of s.items) if (!lastAdjustedAt.has(it.productId)) lastAdjustedAt.set(it.productId, s.createdAt);
  // 재고가 있는 기본 품목만 대상 — 파생 SKU(모품목과 재고 공유)·재고 0 품목은 제외한다.
  const base = products.filter((p) => !p.parent_product_id && sumInventoryQuantity(p.inventory) !== 0);
  const neverAdjusted = base.filter((p) => !lastAdjustedAt.has(p.id)).length;
  const staleAdjusted = base.filter((p) => {
    const at = lastAdjustedAt.get(p.id);
    return !at || now - new Date(at).getTime() > 92 * DAY_MS;
  }).length;
  const lastDaysAgo = sessions[0] ? Math.max(0, Math.floor((now - new Date(sessions[0].createdAt).getTime()) / DAY_MS)) : null;
  return { neverAdjusted, staleAdjusted, lastDaysAgo };
}
