"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import { canViewPage } from "@/lib/department-page-access";
import { todayKstStr } from "@/lib/kst-date";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { PRICE_KIND, isPriceKind, type PartyPriceChange, type ProductPartyPrices } from "@/lib/party-price-kind";
import { fetchProductPartyPrices, savePartyPriceChanges, validatePriceChanges, type SavePricesResult } from "@/lib/party-price-db";

// 품목 패널 [거래처별 단가]의 서버 쪽 — 읽기(한 품목 분량)·편집 창 저장·거래처 추가용 이름 목록.
// 화면(품목관리)을 볼 수 있는 사람만 쓸 수 있고(주소로 직접 호출해도 같은 확인), 테넌트 격리는 DB(RLS)가 맡는다.
async function guard(kind: unknown) {
  if (!isPriceKind(kind) || !(await getUser())) return null;
  const supabase = await createClient();
  if (!(await canViewPage(supabase, "/products"))) return null;
  return { kind, supabase };
}

export async function loadProductPartyPrices(kind: string, productId: string): Promise<ProductPartyPrices | null> {
  if (!(await getUser())) return null;
  const g = await guard(kind);
  if (!g || !productId) return null;
  try {
    return await fetchProductPartyPrices(g.supabase, g.kind, productId);
  } catch {
    return null;
  }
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

export async function saveProductPartyPrices(kind: string, productId: string, changes: PartyPriceChange[]): Promise<{ error: string } | ({ error?: undefined } & SavePricesResult)> {
  const g = await guard(kind);
  if (!g || !productId) return { error: "권한이 없거나 잘못된 요청입니다." };
  const invalid = validatePriceChanges(changes);
  if (invalid) return { error: invalid };
  const user = await getUser();
  const result = await savePartyPriceChanges(g.supabase, g.kind, productId, changes, todayKstStr(), user?.id ?? null);
  revalidatePath("/products");
  revalidatePath(PRICE_KIND[g.kind].pagePath);
  return result;
}
