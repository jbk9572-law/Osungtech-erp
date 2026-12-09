import { selectInChunks } from "@/lib/fetch-all-rows";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
// 생성된 DB 타입에 아직 없는 새 함수(마이그레이션 324) — 이 파일에서만 타입 없이 부른다.
type RpcCall = { rpc: (fn: string) => Promise<{ data: unknown; error: { message: string } | null }> };

/** 삭제된 전표에 기록이 남은 (품목·창고) 한 줄 — 화면에서 "실제 수량"을 입력받는 단위 */
export type RemnantRow = {
  productId: string;
  sku: string;
  name: string;
  warehouseId: string;
  warehouseName: string;
  /** 삭제된 전표에 남은 기록 합 */
  remnant: number;
  /** 지금 장부 잔량 */
  balance: number;
  lastDate: string;
  /** 그 뒤에 재고실사가 이미 있음(점검에서 자동으로 빠진 줄) */
  covered: boolean;
  refIds: string[];
};

type RawRemnant = { product_id: string; warehouse_id: string; remnant: number; balance: number; last_date: string; covered: boolean; ref_ids: string[] };

export async function loadDeletedOrderRemnants(supabase: Supabase): Promise<{ rows: RemnantRow[]; failed: boolean }> {
  const { data, error } = await (supabase as unknown as RpcCall).rpc("list_deleted_order_remnants");
  if (error) return { rows: [], failed: true };
  const raw = (data ?? []) as RawRemnant[];
  if (raw.length === 0) return { rows: [], failed: false };
  const productIds = [...new Set(raw.map((r) => r.product_id))];
  const [{ data: products }, { data: warehouses }] = await Promise.all([
    selectInChunks(productIds, (chunk) => supabase.from("products").select("id, sku, name").in("id", chunk)),
    supabase.from("warehouses").select("id, name"),
  ]);
  const productById = new Map((products ?? []).map((p) => [p.id, p]));
  const warehouseById = new Map((warehouses ?? []).map((w) => [w.id, w.name]));
  return {
    failed: false,
    rows: raw.map((r) => ({
      productId: r.product_id,
      sku: productById.get(r.product_id)?.sku ?? "",
      name: productById.get(r.product_id)?.name ?? "(삭제된 품목)",
      warehouseId: r.warehouse_id,
      warehouseName: warehouseById.get(r.warehouse_id) ?? "",
      remnant: Number(r.remnant),
      balance: Number(r.balance),
      lastDate: r.last_date,
      covered: r.covered,
      refIds: r.ref_ids ?? [],
    })),
  };
}
