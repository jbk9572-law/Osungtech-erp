"use client";

import { useState } from "react";
import { ClickableRow } from "@/components/clickable-row";
import { InlineConfirmDelete } from "@/components/inline-confirm-delete";
import { DetailSideShell, type SideContent } from "@/components/grid/detail-side-shell";
import { GridFootBar } from "@/components/grid/grid-foot-bar";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { MobileDetailSheet, SheetCard, useSheetCards } from "@/components/grid/mobile-detail-sheet";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { SortableTh } from "@/components/grid/sheet-parts";
import type { FormState } from "@/components/form-message";
import { formatNumber } from "@/lib/format-number";
import { useSideSplit } from "@/lib/erp-theme-features";
import { useRowKeyboard, useSheetTable, type CellValue } from "@/lib/use-sheet-table";

export type WarehouseListRow = {
  id: string;
  name: string;
  location: string | null;
  items: number;
  qty: number;
  recent: { id: string; date: string; fromName: string; toName: string; qty: number }[];
};

const COLS = ["창고명", "위치", "보유 품목", "총 수량"] as const;
const NUM_COLS = new Set([2, 3]);

// 창고 목록(A형 업무 목록, 모던) — 표 + 오른쪽 상세 패널. 삭제는 패널에서(확인 코드 입력), 새 창고·창고 이동 등록은 도구 줄이 맡는다.
export function WarehouseListA({
  rows,
  distinctItems,
  totalQty,
  deleteAction,
}: {
  rows: WarehouseListRow[];
  distinctItems: number;
  totalQty: number;
  deleteAction: (state: FormState, formData: FormData) => Promise<FormState>;
}) {
  const sideSplit = useSideSplit();
  const sheetCards = useSheetCards();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);

  const valueOf = (r: WarehouseListRow, col: number): CellValue => (col === 0 ? r.name : col === 1 ? r.location : col === 2 ? r.items : r.qty);
  const { ordered, sort, toggleSort, widths, setWidth, ariaSort } = useSheetTable(rows, valueOf);
  const active = ordered.find((r) => r.id === activeId) ?? null;
  const sheetRow = ordered.find((r) => r.id === sheetId) ?? null;
  // ↑↓ 행 이동 · Ctrl+C 행 복사(공용 훅) — 창고는 따로 상세 화면이 없어 Enter 는 쓰지 않는다(상세는 오른쪽 패널).
  const onKeyDown = useRowKeyboard(
    ordered.map((r) => r.id),
    activeId,
    setActiveId,
    () => {},
    (id) => {
      const r = ordered.find((x) => x.id === id);
      return r ? [0, 1, 2, 3].map((c) => valueOf(r, c)).filter((v) => v !== null && v !== undefined).join("\t") : "";
    },
  );

  const contentOf = (w: WarehouseListRow | null): SideContent | null =>
    w
      ? {
          title: w.name,
          subtitle: w.location ?? "위치 미입력",
          totals: [
            { label: "보유 품목", value: `${formatNumber(w.items)}개` },
            { label: "총 수량", value: formatNumber(w.qty), strong: true },
          ],
          sections: [
            {
              heading: "최근 창고 이동",
              rows: w.recent.map((t) => ({ left: t.date.slice(5).replace("-", "."), mid: `${t.fromName} → ${t.toName}`, right: formatNumber(t.qty) })),
              emptyText: "이동 기록이 없습니다.",
            },
            {
              heading: "관리",
              rows: [
                {
                  left: "창고 삭제",
                  right: (
                    <InlineConfirmDelete
                      action={deleteAction}
                      hiddenFields={{ id: w.id }}
                      warningText="이 창고를 삭제하시겠습니까? 재고/전표에서 쓰이고 있으면 삭제가 거부됩니다."
                      triggerClassName="erp-btn erp-btn-danger erp-btn-xs"
                    />
                  ),
                },
              ],
            },
          ],
          actions: [
            { label: "재고 보기", href: "/inventory" },
            { label: "창고 이동 등록", href: "/inventory/transfers/new" },
          ],
        }
      : null;

  return (
    <>
      <ListSummaryBar
        items={[
          { label: "창고", value: `${formatNumber(rows.length)}곳` },
          { label: "재고 보유 품목", value: `${formatNumber(distinctItems)}개` },
          { label: "총 수량", value: formatNumber(totalQty) },
        ]}
      />
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet erp-range-copy" tabIndex={0} onKeyDown={onKeyDown} aria-label="창고 목록 — 위아래 방향키로 행 이동, Ctrl+C로 행 복사">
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
                {ordered.map((w, i) => (
                  <ClickableRow key={w.id} href="/inventory/warehouses" className={sideSplit && activeId === w.id ? "master-active" : undefined} onActivate={() => setActiveId(w.id)}>
                    <RowNoCell n={i + 1} />
                    <td>{w.name}</td>
                    <td className="erp-u-muted">{w.location || "-"}</td>
                    <td className="num">{formatNumber(w.items)}</td>
                    <td className="num">{formatNumber(w.qty)}</td>
                  </ClickableRow>
                ))}
                {ordered.length === 0 && (
                  <tr>
                    <td colSpan={5} className="erp-grid-empty">
                      등록된 창고가 없습니다. [새 창고]로 첫 창고를 등록하세요.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {sideSplit && <GridFootBar count={ordered.length} selected={active ? 1 : 0} unit="곳" />}
        </div>
        {sideSplit && <DetailSideShell ariaLabel="창고 상세" emptyText="창고를 선택하면 요약이 여기에 보입니다." content={contentOf(active)} />}
      </div>

      <div className="erp-row-card-list">
        {ordered.map((w) => (
          <SheetCard key={w.id} href="/inventory/warehouses" onOpen={sheetCards ? () => setSheetId(w.id) : null}>
            <div className="erp-row-card-head">
              <span className="erp-row-card-partner">{w.name}</span>
            </div>
            <div className="erp-u-muted erp-u-text-compact">{w.location || "위치 미입력"}</div>
            <div className="erp-row-card-foot">
              <span className="erp-row-card-qty">보유 {formatNumber(w.items)}개</span>
              <span className="erp-row-card-amount">{formatNumber(w.qty)}</span>
            </div>
          </SheetCard>
        ))}
        {ordered.length === 0 && <p className="erp-grid-empty">등록된 창고가 없습니다.</p>}
      </div>
      {sheetCards && sheetRow && (
        <MobileDetailSheet onClose={() => setSheetId(null)}>
          <DetailSideShell ariaLabel="창고 상세" emptyText="" content={contentOf(sheetRow)} />
        </MobileDetailSheet>
      )}
    </>
  );
}
