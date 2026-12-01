"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClickableRow } from "@/components/clickable-row";
import { DetailSideShell, type SideContent } from "@/components/grid/detail-side-shell";
import { GridFootBar } from "@/components/grid/grid-foot-bar";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { MobileDetailSheet, SheetCard, useSheetCards } from "@/components/grid/mobile-detail-sheet";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { SortableTh } from "@/components/grid/sheet-parts";
import { formatNumber } from "@/lib/format-number";
import { startRouteProgress } from "@/lib/route-progress";
import { useSideSplit } from "@/lib/erp-theme-features";
import { useRowKeyboard, useSheetTable, type CellValue } from "@/lib/use-sheet-table";

export type TransferListRow = {
  id: string;
  date: string;
  fromName: string;
  toName: string;
  itemCount: number;
  qty: number;
  who: string | null;
  memo: string | null;
  items: { sku: string; name: string; qty: number }[];
};

const COLS = ["이동일", "출발 창고", "도착 창고", "품목 수", "총 이동수량", "처리자", "메모"] as const;
const NUM_COLS = new Set([3, 4]);

// 창고 이동 이력(A형 업무 목록, 모던) — 행 클릭 = 오른쪽 패널, 이동은 패널의 [상세 보기]. 새 이동은 도구 줄의 [창고 이동 등록].
export function TransferListA({ rows, backHref }: { rows: TransferListRow[]; backHref: string }) {
  const router = useRouter();
  const sideSplit = useSideSplit();
  const sheetCards = useSheetCards();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const hrefOf = (id: string) => `/inventory/transfers/${id}?back=${backHref}`;

  const valueOf = (r: TransferListRow, c: number): CellValue => [r.date, r.fromName, r.toName, r.itemCount, r.qty, r.who, r.memo][c] as CellValue;
  const { ordered, sort, toggleSort, widths, setWidth, ariaSort } = useSheetTable(rows, valueOf);
  const active = ordered.find((r) => r.id === activeId) ?? null;
  const sheetRow = ordered.find((r) => r.id === sheetId) ?? null;
  const onKeyDown = useRowKeyboard(
    ordered.map((r) => r.id),
    activeId,
    setActiveId,
    (id) => {
      startRouteProgress();
      router.push(hrefOf(id));
    },
    (id) => {
      const r = ordered.find((x) => x.id === id);
      return r ? COLS.map((_, c) => valueOf(r, c)).filter((v) => v !== null && v !== undefined).join("\t") : "";
    },
  );

  const contentOf = (t: TransferListRow | null): SideContent | null =>
    t
      ? {
          title: `${t.fromName} → ${t.toName}`,
          subtitle: t.date.replaceAll("-", "."),
          kv: [
            { label: "처리자", value: t.who ?? "-" },
            { label: "메모", value: t.memo ?? "-" },
          ],
          totals: [
            { label: "품목 수", value: `${formatNumber(t.itemCount)}개` },
            { label: "총 이동수량", value: formatNumber(t.qty), strong: true },
          ],
          sections: [
            {
              heading: `이동 품목${t.items.length < t.itemCount ? ` (상위 ${t.items.length}건)` : ""}`,
              rows: t.items.map((i) => ({ left: i.sku, mid: i.name, right: formatNumber(i.qty) })),
              moreText: t.items.length < t.itemCount ? `나머지 ${t.itemCount - t.items.length}건은 [상세 보기]에서 확인하세요.` : undefined,
            },
          ],
          actions: [{ label: "상세 보기", href: hrefOf(t.id) }],
        }
      : null;

  const totalQty = rows.reduce((s, r) => s + r.qty, 0);
  return (
    <>
      <ListSummaryBar items={[{ label: "이동", value: `${formatNumber(rows.length)}건` }, { label: "이동 수량", value: formatNumber(totalQty) }]} />
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet erp-range-copy" tabIndex={0} onKeyDown={onKeyDown} aria-label="창고 이동 이력 — 위아래 방향키로 행 이동, Enter로 열기, Ctrl+C로 행 복사">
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
                {ordered.map((t, i) => (
                  <ClickableRow key={t.id} href={hrefOf(t.id)} className={sideSplit && activeId === t.id ? "master-active" : undefined} onActivate={sideSplit ? () => setActiveId(t.id) : undefined}>
                    <RowNoCell n={i + 1} />
                    <td>{t.date.replaceAll("-", ".")}</td>
                    <td>{t.fromName}</td>
                    <td>{t.toName}</td>
                    <td className="num">{formatNumber(t.itemCount)}</td>
                    <td className="num">{formatNumber(t.qty)}</td>
                    <td>{t.who ?? "-"}</td>
                    <td className="erp-u-muted">{t.memo ?? "-"}</td>
                  </ClickableRow>
                ))}
                {ordered.length === 0 && (
                  <tr>
                    <td colSpan={8} className="erp-grid-empty">
                      이 기간에 등록된 창고 이동이 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {sideSplit && <GridFootBar count={ordered.length} selected={active ? 1 : 0} unit="건" />}
        </div>
        {sideSplit && <DetailSideShell ariaLabel="창고 이동 상세" emptyText="이동 건을 선택하면 요약이 여기에 보입니다." content={contentOf(active)} />}
      </div>

      <div className="erp-row-card-list">
        {ordered.map((t) => (
          <SheetCard key={t.id} href={hrefOf(t.id)} onOpen={sheetCards ? () => setSheetId(t.id) : null}>
            <div className="erp-row-card-head">
              <span className="erp-row-card-partner">
                {t.fromName} → {t.toName}
              </span>
              <span className="erp-row-card-date">{t.date.replaceAll("-", ".")}</span>
            </div>
            <div className="erp-row-card-foot">
              <span className="erp-row-card-qty">품목 {formatNumber(t.itemCount)}개</span>
              <span className="erp-row-card-amount">{formatNumber(t.qty)}</span>
            </div>
          </SheetCard>
        ))}
        {ordered.length === 0 && <p className="erp-grid-empty">이 기간에 등록된 창고 이동이 없습니다.</p>}
      </div>
      {sheetCards && sheetRow && (
        <MobileDetailSheet onClose={() => setSheetId(null)}>
          <DetailSideShell ariaLabel="창고 이동 상세" emptyText="" content={contentOf(sheetRow)} />
        </MobileDetailSheet>
      )}
    </>
  );
}
