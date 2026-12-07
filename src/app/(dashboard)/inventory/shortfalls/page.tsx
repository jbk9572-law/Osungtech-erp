import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { ShortfallListA, type LinkedRow, type ShortfallRow } from "@/components/grid/shortfall-list-a";
import { createClient } from "@/lib/supabase/server";
import { getCurrentActor } from "@/lib/current-actor";
import { daysSince } from "@/lib/ar-ap";
import { isoDaysAgo } from "@/lib/kst-date";

// 생성된 DB 타입에 아직 없는 새 함수·테이블(마이그레이션 311) — 이 파일에서만 타입 없이 부른다.
type Loose = {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
  from: (t: string) => {
    select: (c: string) => {
      is: (col: string, v: null) => { gte: (col: string, v: string) => { order: (col: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> } } };
    };
  };
};

type ShortfallDb = {
  sales_order_item_id: string;
  order_date: string;
  doc_no: number | null;
  customer_name: string | null;
  product_name: string | null;
  sku: string | null;
  quantity: number | string;
  shortfall: number | string;
  unit_cost: number | string;
  product_cost: number | string;
  candidate_count: number;
};
type LinkedDb = {
  id: string;
  quantity: number | string;
  old_unit_cost: number | string;
  new_unit_cost: number | string;
  created_at: string;
  sales_order_items: { products: { name: string | null } | null; sales_orders: { order_date: string; doc_no: number | null } | null } | null;
  purchase_order_items: { unit_cost: number | string; purchase_orders: { purchase_date: string } | null } | null;
};

// 입고 전 출고 — 매입보다 먼저 나가서 입고분과 연결되지 않은 출고 줄을 모아, 입고분을 골라 연결하고(원가만 갱신) 잘못 연결했으면 해제한다(마이그레이션 311).
// 판매 금액·세금계산서·재고 수량은 바뀌지 않는다. 연결·해제는 관리자·매니저만(DB 함수가 최종으로 막는다).
export default async function ShortfallsPage() {
  const supabase = await createClient();
  const loose = supabase as unknown as Loose;
  const { isManagerOrAdmin } = await getCurrentActor(supabase);

  const [shortRes, linkedRes] = await Promise.all([
    loose.rpc("list_unlinked_sale_shortfalls", { p_limit: 300, p_days: 180 }),
    loose
      .from("fifo_link_history")
      .select("id, quantity, old_unit_cost, new_unit_cost, created_at, sales_order_items(products(name), sales_orders(order_date, doc_no)), purchase_order_items(unit_cost, purchase_orders(purchase_date))")
      .is("undone_at", null)
      .gte("created_at", isoDaysAgo(30))
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const shortfalls: ShortfallRow[] = ((shortRes.error ? [] : shortRes.data ?? []) as ShortfallDb[]).map((r) => ({
    itemId: r.sales_order_item_id,
    orderDate: r.order_date,
    docNo: r.doc_no,
    customerName: r.customer_name,
    productName: r.product_name ?? "품목",
    sku: r.sku,
    quantity: Number(r.quantity),
    shortfall: Number(r.shortfall),
    unitCost: Number(r.unit_cost),
    productCost: Number(r.product_cost),
    candidateCount: r.candidate_count,
    daysOld: daysSince(r.order_date),
  }));
  const linked: LinkedRow[] = ((linkedRes.error ? [] : linkedRes.data ?? []) as LinkedDb[]).map((r) => ({
    historyId: r.id,
    quantity: Number(r.quantity),
    oldCost: Number(r.old_unit_cost),
    newCost: Number(r.new_unit_cost),
    linkedAt: r.created_at,
    productName: r.sales_order_items?.products?.name ?? "품목",
    orderDate: r.sales_order_items?.sales_orders?.order_date ?? "",
    docNo: r.sales_order_items?.sales_orders?.doc_no ?? null,
    purchaseDate: r.purchase_order_items?.purchase_orders?.purchase_date ?? "",
    purchaseCost: Number(r.purchase_order_items?.unit_cost ?? 0),
  }));
  const loadFailed = !!shortRes.error;

  return (
    <div>
      <ListPageHeader title="재고관리 > 입고 전 출고" />
      <InventorySubTabs />
      <PageGuide>
        매입보다 먼저 나간 출고를 찾아 입고분과 연결합니다. <b>연결해도 판매 금액·세금계산서·재고 수량은 바뀌지 않고</b> 그 출고의 원가(이익 계산)만 갱신됩니다. 잘못 연결했으면 [연결 해제]로 되돌릴 수 있습니다.
        그 출고일에 재고가 실제로 모자랐던 최근 6개월 출고만 보입니다. 매입일 앞뒤 14일 안의 출고는 매입을 등록할 때 자동으로 연결되므로, 여기에는 그 밖의 출고가 나옵니다.
      </PageGuide>
      {loadFailed && <p className="erp-u-danger">목록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>}
      <ShortfallListA shortfalls={shortfalls} linked={linked} canManage={isManagerOrAdmin} />
    </div>
  );
}
