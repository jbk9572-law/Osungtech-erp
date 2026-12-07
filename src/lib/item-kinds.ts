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

/** 저장 직후: 입력 순서(line_no = 배열 위치 + 1)에 맞춰 품목 없는 줄에 구분·원가를 붙인다. 두 번 시도하고, 그래도 실패하면 전표는 저장된 채 경고 문구를 돌려준다(그 줄은 "미분류·원가 미입력"). */
type ExtraItem = { productId?: string | null; kindId?: string | null; customCost?: number | null };

/** 입력 순서(line_no = 배열 위치 + 1)에 맞춘 구분·원가 목록 — 품목이 있는 줄은 넣지 않는다. 구분도 원가도 없는 줄은 붙일 것이 없으므로 뺀다. */
export function buildCustomLineExtras(items: ExtraItem[]): CustomLineExtra[] {
  const extras: CustomLineExtra[] = [];
  items.forEach((item, i) => {
    if (item.productId) return;
    const customCost = typeof item.customCost === "number" && item.customCost >= 0 ? item.customCost : null;
    if (!item.kindId && customCost === null) return;
    extras.push({ lineNo: i + 1, kindId: item.kindId || null, customCost });
  });
  return extras;
}

type SaveResult = { data: string | null; error: { message: string; code?: string } | null };

/**
 * 저장 + 구분·원가를 한 트랜잭션으로(DB 함수 sale_with_extras) — 중간에 실패하면 전표도 저장되지 않는다.
 * 붙일 것이 없으면 기존 저장 함수를 그대로 부른다. DB 변경(313)이 코드보다 늦게 반영되는 짧은 사이에는 함수가 없다는 오류가 나므로, 그때만 예전 방식(저장 후 붙이기)으로 넘어간다.
 */
export async function saveSaleWithExtras(
  supabase: Supabase,
  mode: "create" | "update",
  args: Record<string, unknown>,
  items: ExtraItem[],
  plainSave: () => PromiseLike<SaveResult>,
): Promise<{ data: string | null; error: SaveResult["error"]; extrasWarning: string | null }> {
  return saveWithExtras(supabase, "sale", mode, args, items, plainSave);
}

/** 매입 전표용 — 같은 규칙(저장 + 구분을 한 트랜잭션, 붙일 것이 없으면 기존 함수 그대로). 매입은 원가 열이 없어 구분만 붙는다. */
export async function savePurchaseWithExtras(
  supabase: Supabase,
  mode: "create" | "update",
  args: Record<string, unknown>,
  items: ExtraItem[],
  plainSave: () => PromiseLike<SaveResult>,
): Promise<{ data: string | null; error: SaveResult["error"]; extrasWarning: string | null }> {
  return saveWithExtras(supabase, "purchase", mode, args, items, plainSave);
}

async function saveWithExtras(
  supabase: Supabase,
  doc: "sale" | "purchase",
  mode: "create" | "update",
  args: Record<string, unknown>,
  items: ExtraItem[],
  plainSave: () => PromiseLike<SaveResult>,
): Promise<{ data: string | null; error: SaveResult["error"]; extrasWarning: string | null }> {
  const extras = buildCustomLineExtras(items);
  if (extras.length === 0) return { ...(await plainSave()), extrasWarning: null };
  const fn = doc === "sale" ? "sale_with_extras" : "purchase_with_extras";
  const res = (await (supabase as unknown as Loose).rpc(fn, { p_mode: mode, p_args: args, p_extras: extras })) as SaveResult;
  const missing = res.error && (res.error.code === "42883" || res.error.code === "PGRST202" || (res.error.message.includes(fn) && /does not exist|find the function/i.test(res.error.message)));
  if (!missing) return { ...res, extrasWarning: null };
  const plain = await plainSave();
  if (plain.error || !plain.data) return { ...plain, extrasWarning: null };
  return { ...plain, extrasWarning: await applyCustomLineExtras(supabase, plain.data, items, doc) };
}

export async function applyCustomLineExtras(
  supabase: Supabase,
  orderId: string,
  items: ExtraItem[],
  doc: "sale" | "purchase" = "sale",
): Promise<string | null> {
  const extras = buildCustomLineExtras(items);
  if (extras.length === 0) return null;
  // 한 번 실패하면 한 번 더 시도한다(순간적인 연결 문제를 넘긴다). 그래도 실패하면 조용히 두지 않고 화면에 알린다.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { error } = await (supabase as unknown as Loose).rpc(doc === "sale" ? "apply_sale_item_extras" : "apply_purchase_item_extras", { p_order_id: orderId, p_extras: extras });
    if (!error) return null;
    console.error(`직접입력 줄 구분·원가 저장 실패(${orderId}, ${attempt}번째):`, error.message);
  }
  return "직접입력 줄의 구분·원가를 저장하지 못했습니다. 전표는 저장됐으니 수정 화면에서 다시 지정해 주세요.";
}
