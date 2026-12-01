"use client";

import { useState } from "react";
import { ClickableRow } from "@/components/clickable-row";
import { StockLoanActions } from "@/components/stock-loan-actions";
import { GridBadge, type BadgeTone } from "@/components/grid/badge";
import { DetailSideShell, type SideContent } from "@/components/grid/detail-side-shell";
import { GridFootBar } from "@/components/grid/grid-foot-bar";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { MobileDetailSheet, SheetCard, useSheetCards } from "@/components/grid/mobile-detail-sheet";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { SortableTh } from "@/components/grid/sheet-parts";
import { formatNumber } from "@/lib/format-number";
import { useSideSplit } from "@/lib/erp-theme-features";
import { useRowKeyboard, useSheetTable, type CellValue } from "@/lib/use-sheet-table";

export type LoanStatus = "open" | "returned" | "cancelled";
export type LoanListRow = {
  id: string;
  loanDate: string;
  dueDate: string | null;
  status: LoanStatus;
  overdue: boolean;
  customerName: string | null;
  memo: string | null;
  outstanding: number;
  itemsText: string;
  items: { id: string; name: string; unit: string; quantity: number; returned: number }[];
};

const STATUS_BADGE: Record<LoanStatus, { tone: BadgeTone; label: string }> = {
  open: { tone: "info", label: "반출 중" },
  returned: { tone: "ok", label: "반납 완료" },
  cancelled: { tone: "muted", label: "취소" },
};
const COLS = ["반출일", "반출처", "품목", "미반납 수량", "반납 예정일", "상태"] as const;
const NUM_COLS = new Set([3]);

// 일시반출 현황(A형 업무 목록, 모던) — 행 클릭 = 오른쪽 패널. 반납·취소는 패널의 [처리]에서 한다(예전에는 표 끝 "처리" 칸).
// 등록은 매출 전표 등록의 "일시반출" 탭 — 이 화면은 장부를 보고 반납·취소를 처리하는 곳이다.
export function LoanListA({ rows, history }: { rows: LoanListRow[]; history: boolean }) {
  const sideSplit = useSideSplit();
  const sheetCards = useSheetCards();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);

  const valueOf = (r: LoanListRow, c: number): CellValue => [r.loanDate, r.customerName, r.itemsText, r.status === "open" ? r.outstanding : null, r.dueDate, STATUS_BADGE[r.status].label][c] as CellValue;
  const { ordered, sort, toggleSort, widths, setWidth, ariaSort } = useSheetTable(rows, valueOf);
  const active = ordered.find((r) => r.id === activeId) ?? null;
  const sheetRow = ordered.find((r) => r.id === sheetId) ?? null;
  const onKeyDown = useRowKeyboard(
    ordered.map((r) => r.id),
    activeId,
    setActiveId,
    () => {},
    (id) => {
      const r = ordered.find((x) => x.id === id);
      return r ? COLS.map((_, c) => valueOf(r, c)).filter((v) => v !== null && v !== undefined).join("\t") : "";
    },
  );

  const contentOf = (l: LoanListRow | null): SideContent | null =>
    l
      ? {
          title: l.customerName ?? "반출처 없음",
          subtitle: `반출일 ${l.loanDate}`,
          badge: { tone: l.status === "open" ? (l.overdue ? "danger" : "warn") : "ok", label: l.overdue ? "연체" : STATUS_BADGE[l.status].label },
          kv: [
            { label: "반납 예정일", value: l.dueDate ?? "-" },
            { label: "메모", value: l.memo ?? "-" },
            ...(l.status === "open"
              ? [{ label: "처리", value: <StockLoanActions loanId={l.id} items={l.items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, outstanding: i.quantity - i.returned, returned: i.returned }))} /> }]
              : []),
          ],
          totals: l.status === "open" ? [{ label: "미반납 수량", value: formatNumber(l.outstanding), strong: true, tone: l.overdue ? ("danger" as const) : undefined }] : undefined,
          sections: [
            {
              heading: "반출 품목",
              rows: l.items.map((i) => ({ left: i.name, mid: `반납 ${formatNumber(i.returned)}`, right: `${formatNumber(i.quantity)}${i.unit}` })),
            },
          ],
        }
      : null;

  const openRows = rows.filter((r) => r.status === "open");
  const overdueCount = openRows.filter((r) => r.overdue).length;
  const outstandingTotal = openRows.reduce((s, r) => s + r.outstanding, 0);

  return (
    <>
      <ListSummaryBar
        items={[
          { label: history ? "조회 건수" : "반출 중", value: `${formatNumber(rows.length)}건` },
          { label: "연체", value: `${formatNumber(overdueCount)}건` },
          { label: "미반납 수량", value: formatNumber(outstandingTotal) },
        ]}
      />
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet erp-range-copy" tabIndex={0} onKeyDown={onKeyDown} aria-label="일시반출 목록 — 위아래 방향키로 행 이동, Ctrl+C로 행 복사">
            <table className="erp-grid">
              <thead>
                <tr>
                  <RowNoHead />
                  {COLS.map((label, c) => (
                    <SortableTh key={label} label={label} col={c} sort={sort} ariaSort={ariaSort(c)} onSort={toggleSort} num={NUM_COLS.has(c)} width={widths[c]} onResize={(px) => setWidth(c, px)} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordered.map((l, i) => (
                  <ClickableRow key={l.id} href="/inventory/loans" className={[l.overdue ? "erp-row-low" : "", sideSplit && activeId === l.id ? "master-active" : ""].filter(Boolean).join(" ") || undefined} onActivate={() => setActiveId(l.id)}>
                    <RowNoCell n={i + 1} />
                    <td>{l.loanDate}</td>
                    <td>{l.customerName ?? "-"}</td>
                    <td className="erp-u-wrap">{l.itemsText}</td>
                    <td className="num">{l.status === "open" ? formatNumber(l.outstanding) : "-"}</td>
                    <td>
                      {l.dueDate ?? "-"} {l.overdue && <GridBadge tone="danger">연체</GridBadge>}
                    </td>
                    <td>
                      <GridBadge tone={STATUS_BADGE[l.status].tone}>{STATUS_BADGE[l.status].label}</GridBadge>
                    </td>
                  </ClickableRow>
                ))}
                {ordered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="erp-grid-empty">
                      {history ? "이 기간에 일시반출이 없습니다." : "반출 중인 물건이 없습니다."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {sideSplit && <GridFootBar count={ordered.length} selected={active ? 1 : 0} unit="건" />}
        </div>
        {sideSplit && <DetailSideShell ariaLabel="일시반출 상세" emptyText="반출 건을 선택하면 요약과 반납·취소 처리가 여기에 보입니다." content={contentOf(active)} />}
      </div>

      <div className="erp-row-card-list">
        {ordered.map((l) => (
          <SheetCard key={l.id} href="/inventory/loans" onOpen={sheetCards ? () => setSheetId(l.id) : null}>
            <div className="erp-row-card-head">
              <span className="erp-row-card-partner">{l.customerName ?? "반출처 없음"}</span>
              <span className="erp-row-card-date">{l.loanDate}</span>
            </div>
            <div className="erp-u-muted erp-u-text-compact">{l.itemsText}</div>
            <div className="erp-row-card-foot">
              <span className="erp-row-card-qty">{l.status === "open" ? `미반납 ${formatNumber(l.outstanding)}` : STATUS_BADGE[l.status].label}</span>
              {l.overdue ? <GridBadge tone="danger">연체</GridBadge> : <span className="erp-u-muted">{l.dueDate ? `예정 ${l.dueDate}` : ""}</span>}
            </div>
          </SheetCard>
        ))}
        {ordered.length === 0 && <p className="erp-grid-empty">{history ? "이 기간에 일시반출이 없습니다." : "반출 중인 물건이 없습니다."}</p>}
      </div>
      {sheetCards && sheetRow && (
        <MobileDetailSheet onClose={() => setSheetId(null)}>
          <DetailSideShell ariaLabel="일시반출 상세" emptyText="" content={contentOf(sheetRow)} />
        </MobileDetailSheet>
      )}
    </>
  );
}
