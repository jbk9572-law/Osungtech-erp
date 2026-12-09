import { LoadFailedNotice } from "@/components/erp/load-failed-notice";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { CustomLineCleanupList, type CleanupRow } from "@/components/grid/custom-line-cleanup-list";
import { createClient } from "@/lib/supabase/server";
import { getCurrentActor } from "@/lib/current-actor";
import { loadItemKinds } from "@/lib/item-kinds";

type CleanupDb = {
  item_id: string;
  order_date: string;
  doc_no: number | null;
  customer_name: string | null;
  custom_name: string | null;
  quantity: number | string;
  unit_price: number | string;
  item_kind_id: string | null;
  custom_cost: number | string | null;
};

// 직접입력 줄 정리 — 품목 없이 이름만 적은 매출 줄 중 구분이 없거나 원가가 비어 있는 줄을 모아 한꺼번에 구분·원가를 지정한다(마이그레이션 313).
// 판매 금액·세금계산서·재고는 바뀌지 않고, 월별 리포트의 구분별 묶음과 이익 계산에만 반영된다. 지정은 관리자·매니저만(DB 함수가 최종으로 막는다).
export default async function CustomLineCleanupPage() {
  const supabase = await createClient();
  const { isManagerOrAdmin } = await getCurrentActor(supabase);
  const [kinds, res] = await Promise.all([
    loadItemKinds(supabase),
    (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> }).rpc("list_custom_line_cleanup", { p_limit: 300 }),
  ]);
  const rows: CleanupRow[] = ((res.error ? [] : res.data ?? []) as CleanupDb[]).map((r) => ({
    itemId: r.item_id,
    orderDate: r.order_date,
    docNo: r.doc_no,
    customerName: r.customer_name,
    name: r.custom_name ?? "-",
    quantity: Number(r.quantity),
    unitPrice: Number(r.unit_price),
    kindId: r.item_kind_id,
    cost: r.custom_cost === null ? null : Number(r.custom_cost),
  }));
  return (
    <div>
      <ListPageHeader title="매출관리 > 직접입력 줄 정리" />
      <PageGuide>
        품목 없이 이름만 적은 매출 줄 중 <b>구분이 없거나 원가가 비어 있는 줄</b>입니다. 줄을 골라 구분(서비스·용역 등)과 원가를 한꺼번에 지정하세요. 판매 금액·세금계산서·재고는 바뀌지 않고, 월별 리포트와 이익 계산에만 반영됩니다. 최근 전표부터 300줄까지 보입니다.
      </PageGuide>
      {res.error && <LoadFailedNotice detail={res.error.message} />}
      <CustomLineCleanupList rows={rows} kinds={kinds} canManage={isManagerOrAdmin} />
    </div>
  );
}
