"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { canViewPage } from "@/lib/department-page-access";
import { getCurrentActor } from "@/lib/current-actor";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { MATRIX_MAX_PRODUCTS, PRICE_KIND, isPriceKind, type BatchItem, type BatchRecord, type BatchResult, type PriceChange, type PriceHistoryFilter, type PriceHistoryResult, type PriceKind, type PriceMatrix, type ProductPartyPrices, type UndoResult } from "@/lib/party-price-kind";
import { fetchPriceMatrix } from "@/lib/party-price-db";
import { normalizeHistoryFilter, searchPriceHistory } from "@/lib/party-price-history";
import { applyPriceBatch, listPriceBatchItems, listPriceBatches, undoPriceBatch } from "@/lib/party-price-batch";

// 단가 화면(품목 패널·편집/일괄 변경 창·이력)의 서버 쪽. 읽기는 품목관리를 볼 수 있는 사람, 저장·되돌리기는 관리자·매니저만(DB 함수도 같은 규칙으로 한 번 더 막는다).
// 테넌트 격리는 DB(RLS·함수 안의 회사 확인)가 맡는다.
async function guard(kind: unknown) {
  if (!isPriceKind(kind) || !(await getUser())) return null;
  const supabase = await createClient();
  if (!(await canViewPage(supabase, "/products"))) return null;
  const actor = await getCurrentActor(supabase);
  return { kind: kind as PriceKind, supabase, canEdit: actor.isManagerOrAdmin };
}

export async function loadPriceMatrix(kind: string, scope: { productIds?: string[]; partyId?: string }): Promise<PriceMatrix | null> {
  if (!(await getUser())) return null;
  const g = await guard(kind);
  if (!g || (!scope?.partyId && !(scope?.productIds?.length ?? 0))) return null;
  if ((scope.productIds?.length ?? 0) > MATRIX_MAX_PRODUCTS) return null;
  try {
    return { ...(await fetchPriceMatrix(g.supabase, g.kind, scope)), canEdit: g.canEdit };
  } catch {
    return null;
  }
}

export async function loadProductPartyPrices(kind: string, productId: string): Promise<ProductPartyPrices | null> {
  if (!(await getUser())) return null;
  if (!productId) return null;
  const m = await loadPriceMatrix(kind, { productIds: [productId] });
  if (!m) return null;
  return { basePrice: m.products.find((p) => p.id === productId)?.basePrice ?? null, rows: m.rows.filter((r) => r.productId === productId), canEdit: m.canEdit };
}

export async function loadPartyNames(kind: string): Promise<{ id: string; name: string }[] | null> {
  if (!(await getUser())) return null;
  const g = await guard(kind);
  if (!g) return null;
  try {
    return await fetchAllRows<{ id: string; name: string }>((from, to) =>
      g.supabase.from(PRICE_KIND[g.kind].partyTable).select("id, name").range(from, to).order("name", { ascending: true }).order("id", { ascending: true }),
    );
  } catch {
    return null;
  }
}

export async function loadProductNames(kind: string): Promise<{ id: string; name: string; sku: string | null }[] | null> {
  if (!(await getUser())) return null;
  const g = await guard(kind);
  if (!g) return null;
  try {
    return await fetchAllRows<{ id: string; name: string; sku: string | null }>((from, to) => g.supabase.from("products").select("id, name, sku").range(from, to).order("name", { ascending: true }).order("id", { ascending: true }));
  } catch {
    return null;
  }
}

export async function applyPriceChanges(kind: string, changes: PriceChange[], memo: string | null): Promise<{ error: string } | BatchResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  const g = await guard(kind);
  if (!g) return { error: "권한이 없거나 잘못된 요청입니다." };
  if (!g.canEdit) return { error: "단가 변경은 관리자·매니저만 할 수 있습니다." };
  const result = await applyPriceBatch(g.supabase, g.kind, changes, memo);
  if (!("error" in result)) {
    revalidatePath("/products");
    revalidatePath(PRICE_KIND[g.kind].pagePath);
  }
  return result;
}

export async function loadPriceBatches(kind: string): Promise<BatchRecord[] | null> {
  if (!(await getUser())) return null;
  const g = await guard(kind);
  if (!g) return null;
  try {
    return await listPriceBatches(g.supabase, g.kind);
  } catch {
    return null;
  }
}

export async function loadPriceBatchItems(kind: string, batchId: string): Promise<{ items: BatchItem[]; total: number } | null> {
  if (!(await getUser())) return null;
  const g = await guard(kind);
  if (!g || typeof batchId !== "string" || !batchId) return null;
  try {
    return await listPriceBatchItems(g.supabase, g.kind, batchId);
  } catch {
    return null;
  }
}

// 변경 이력(줄별) 검색 — 묶음에 상관없이 기간·인상/인하·거래처/품목/사유 글자로 찾는다. 읽기는 묶음 이력과 같은 권한(품목관리를 볼 수 있는 사람).
export async function loadPriceHistory(kind: string, filter: PriceHistoryFilter): Promise<PriceHistoryResult | null> {
  if (!(await getUser())) return null;
  const g = await guard(kind);
  const f = normalizeHistoryFilter(filter);
  if (!g || !f) return null;
  try {
    return await searchPriceHistory(g.supabase, g.kind, f);
  } catch {
    return null;
  }
}

export async function undoPriceChanges(kind: string, batchId: string): Promise<{ error: string } | UndoResult> {
  if (!(await getUser())) return { error: "로그인이 필요합니다." };
  const g = await guard(kind);
  if (!g) return { error: "권한이 없거나 잘못된 요청입니다." };
  if (!g.canEdit) return { error: "단가 되돌리기는 관리자·매니저만 할 수 있습니다." };
  const result = await undoPriceBatch(g.supabase, batchId);
  if (!("error" in result)) {
    revalidatePath("/products");
    revalidatePath(PRICE_KIND[g.kind].pagePath);
  }
  return result;
}
