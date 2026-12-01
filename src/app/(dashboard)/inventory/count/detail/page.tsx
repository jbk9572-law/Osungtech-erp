import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ListPageHeader } from "@/components/erp/page-header";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { formatKstDateTime } from "@/lib/kst-date";
import { formatNumber } from "@/lib/format-number";
import { loadCountSessionDetail, loadCountSessions } from "@/lib/inventory-count-data";

// 실사 한 회차의 상세 — 품목별 이전 수량 → 조정 후 수량(목록 오른쪽 패널의 [상세 보기]).
export default async function InventoryCountDetailPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const supabase = await createClient();
  const { sessionsByRef } = await loadCountSessions(supabase);
  const session = ref ? sessionsByRef.get(ref) : undefined;
  const rows = session ? await loadCountSessionDetail(supabase, session) : [];
  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/inventory/count" } }} />
      <ListPageHeader title="재고관리 > 재고 실사 > 실사 상세" />
      <InventorySubTabs />
      {!session ? (
        <p className="erp-grid-empty">해당 실사 기록을 찾을 수 없습니다. <Link href="/inventory/count" className="underline">이력으로 돌아가기</Link></p>
      ) : (
        <>
          <p className="erp-u-mb-8">
            <b>{formatKstDateTime(session.createdAt)}</b> · 작성자 {session.authorName ?? "-"} · {session.note ? `사유: ${session.note}` : "사유 기록 없음"} · {formatNumber(rows.length)}개 품목 조정{" "}
            <Link href="/inventory/count" className="erp-btn erp-btn-sm">이력으로</Link>
          </p>
          <div className="erp-grid-wrap has-card-view erp-sheet">
            <table className="erp-grid">
              <thead>
                <tr><th>SKU</th><th>품목명</th><th>규격</th><th className="num">이전 수량</th><th className="num">조정 후</th><th className="num">차이</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.productId}>
                    <td>{r.sku}</td><td>{r.name}</td><td className="erp-u-muted">{r.spec || "-"}</td>
                    <td className="num">{formatNumber(r.before)} {r.unit}</td><td className="num">{formatNumber(r.after)} {r.unit}</td>
                    <td className={`num erp-u-bold ${r.delta < 0 ? "erp-u-danger" : "erp-u-color-success"}`}>{r.delta > 0 ? "+" : ""}{formatNumber(r.delta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="erp-row-card-list">
            {rows.map((r) => (
              <div className="erp-row-card" key={r.productId}>
                <div className="erp-row-card-head"><span className="erp-row-card-partner">{r.name}</span><span className="erp-row-card-date">{r.sku}</span></div>
                <div className="erp-row-card-foot">
                  <span className="erp-row-card-qty">{formatNumber(r.before)} → {formatNumber(r.after)} {r.unit}</span>
                  <span className={`erp-row-card-amount ${r.delta < 0 ? "erp-u-danger" : "erp-u-color-success"}`}>{r.delta > 0 ? "+" : ""}{formatNumber(r.delta)}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
