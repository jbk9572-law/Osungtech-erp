import type { createClient } from "@/lib/supabase/server";

// 품목 없이 직접 입력한 매출 줄의 "구분"(서비스·용역, 운송·기타 …) — 마이그레이션 313. 생성된 DB 타입에 아직 없어 이 파일에서만 타입 없이 부른다.
export type ItemKind = { id: string; name: string };
export type CustomLineExtra = { lineNo: number; kindId: string | null; customCost: number | null };

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Loose = {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
  from: (t: string) => { select: (c: string) => { order: (col: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> } } };
};

/** 화면이 열릴 때 구분 목록을 읽는다(비어 있으면 기본 둘을 만든다). 실패하면 빈 목록 — 화면은 구분 없이도 쓸 수 있다. */
export async function loadItemKinds(supabase: Supabase): Promise<ItemKind[]> {
  const loose = supabase as unknown as Loose;
  try {
    const { error: ensureError } = await loose.rpc("ensure_item_kinds");
    if (ensureError) console.error("구분 기본 목록 준비 실패:", ensureError.message);
    const { data, error } = await loose.from("item_kinds").select("id, name").order("sort_order", { ascending: true }).limit(200);
    if (error) return [];
    return (data ?? []) as ItemKind[];
  } catch {
    return [];
  }
}

/** 저장 직후: 입력 순서(line_no = 배열 위치 + 1)에 맞춰 품목 없는 줄에 구분·원가를 붙인다. 보조 정보라 실패해도 전표 저장은 성공으로 두고, 그 줄은 "미분류·원가 미입력"으로 남는다. */
export async function applyCustomLineExtras(
  supabase: Supabase,
  orderId: string,
  items: { productId?: string | null; kindId?: string | null; customCost?: number | null }[],
): Promise<void> {
  const extras: CustomLineExtra[] = [];
  items.forEach((item, i) => {
    if (item.productId) return; // 품목이 있는 줄은 구분·원가를 붙이지 않는다
    extras.push({ lineNo: i + 1, kindId: item.kindId || null, customCost: typeof item.customCost === "number" && item.customCost >= 0 ? item.customCost : null });
  });
  if (extras.length === 0) return;
  const { error } = await (supabase as unknown as Loose).rpc("apply_sale_item_extras", { p_order_id: orderId, p_extras: extras });
  if (error) console.error(`직접입력 줄 구분·원가 저장 실패(${orderId}):`, error.message);
}
