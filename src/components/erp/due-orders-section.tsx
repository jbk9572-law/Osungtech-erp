import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loadDueFutureOrders } from "@/lib/due-future-orders-query";
import { DueFutureOrders } from "@/components/erp/due-future-orders";
import { AttentionBar } from "@/components/erp/attention-bar";

// "미리 입력한 전표가 날짜가 됐습니다" 안내의 서버 입구 — 화면은 이 한 줄만 둔다.
//  · kind를 주면(매출·매입 목록): 그 종류의 목록 + [확인]/[모두 확인] 처리.
//  · kind 없이 summary(재고현황): 처리는 하지 않고 매출·매입 목록으로 안내만 한다(확인은 "전표가 맞는지 보는 일"이라 전표 쪽에서 한다).
export async function DueOrdersSection({ kind, summary = false }: { kind?: "sale" | "purchase"; summary?: boolean }) {
  const items = await loadDueFutureOrders(await createClient(), kind);
  if (!items || items.length === 0) return null;
  if (!summary) return <DueFutureOrders items={items} />;
  const sales = items.filter((i) => i.kind === "sale").length;
  const purchases = items.length - sales;
  return (
    <AttentionBar
      title={`확인할 예정 전표 ${items.length}건`}
      description="미리 입력해 둔 전표의 날짜가 됐습니다. 전표가 실제와 맞는지 매출·매입 목록에서 확인해 주세요."
      actions={
        <>
          {sales > 0 && (
            <Link href="/sales" className="erp-btn erp-btn-primary">
              매출 {sales}건 확인
            </Link>
          )}
          {purchases > 0 && (
            <Link href="/purchases" className="erp-btn erp-btn-primary">
              매입 {purchases}건 확인
            </Link>
          )}
        </>
      }
    />
  );
}
