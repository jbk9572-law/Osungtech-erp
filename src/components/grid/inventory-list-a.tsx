"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClickableRow } from "@/components/clickable-row";
import { QtyWithBoxes } from "@/components/qty-with-boxes";
import { GridBadge } from "@/components/grid/badge";
import { GridFootBar } from "@/components/grid/grid-foot-bar";
import { InventorySidePanel } from "@/components/grid/inventory-side-panel";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { MobileDetailSheet, SheetCard, useSheetCards } from "@/components/grid/mobile-detail-sheet";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { SheetColumnMenu, SortableTh } from "@/components/grid/sheet-parts";
import { StockLevelBar, type ProductGridRow } from "@/components/product-grid-table";
import { packageUnitLabel } from "@/lib/package-qty";
import { formatNumber } from "@/lib/format-number";
import { formatNumOrDash } from "@/lib/format-num-or-dash";
import { useSideSplit, useThemeFeatures } from "@/lib/erp-theme-features";
import { startRouteProgress } from "@/lib/route-progress";
import { stockBreakdown } from "@/lib/pending-stock";
import { STOCK_STATUS_BADGE, isLowStock, stockStatus, type StockStatus } from "@/lib/stock-status";
import { useRowKeyboard, useSheetTable, type CellValue } from "@/lib/use-sheet-table";

// 재고현황(A형 업무 목록, 모던) — 열 정렬·열 설정·↑↓ 행 이동·Enter 열기·Ctrl+C 행 복사는 공용 훅(useSheetTable/useRowKeyboard)이 맡는다(개발헌법 14번).
// 예전 구형 표(ProductGridTable)는 모든 열을 한꺼번에 보여 줘서 옆으로 길어지고, "재고수량"에 예정 입출고가 섞여 판매 가능이 −로 보이는 등 읽기 어려웠다.
// 여기서는 ① 자주 보는 열만 기본으로 두고 나머지(포장·카테고리·공급처·매입가·판매가)는 [열 설정]에서 꺼내 쓰게 하고
// ② 실재고·예정 입고·예정 출고·판매 가능은 예정분이 있을 때만 나타나며 ③ 상세 패널에도 같은 숫자를 보여 준다.
// 클래식 테마는 동결이라 ProductGridTable 을 그대로 쓴다(화면 입구가 테마를 보고 고른다).
const COLS = ["SKU", "품목명", "규격", "단위", "재고수량", "실재고", "예정 입고", "예정 출고", "판매 가능", "상태", "재고금액", "포장수량", "카테고리", "공급처", "매입가", "판매가"] as const;
const NUM_COLS = new Set([4, 5, 6, 7, 8, 10, 14, 15]);
const PENDING_COLS = new Set([5, 6, 7, 8]);
/** 처음에는 접어 두는 열 — 포장수량·카테고리·공급처·매입가·판매가(상세 패널에도 있다) */
const DEFAULT_HIDDEN = [11, 12, 13, 14, 15];

export function InventoryListA({ rows, keyword, asofMode }: { rows: ProductGridRow[]; keyword?: string; /** 기준일 조회(읽기 전용)면 예정 입출고 칸을 그리지 않는다 */ asofMode?: boolean }) {
  const router = useRouter();
  const { stockNear } = useThemeFeatures();
  const sideSplit = useSideSplit();
  const sheetCards = useSheetCards();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);

  const statusOf = (r: ProductGridRow): StockStatus => {
    const s = stockStatus(r.quantity, r.reorderPoint);
    return s === "near" && !stockNear ? "ok" : s;
  };
  const hasPending = !asofMode && rows.some((r) => r.pending && (r.pending.pendingIn || r.pending.pendingOut));
  const breakdownOf = (r: ProductGridRow) => stockBreakdown(r.quantity, r.pending);

  const valueOf = (r: ProductGridRow, col: number): CellValue => {
    const b = breakdownOf(r);
    switch (col) {
      case 0: return r.sku;
      case 1: return r.name;
      case 2: return r.spec;
      case 3: return r.unit;
      case 4: return r.quantity;
      case 5: return b.onHand;
      case 6: return b.pendingIn;
      case 7: return b.pendingOut;
      case 8: return b.available;
      case 9: return STOCK_STATUS_BADGE[statusOf(r)].label;
      case 10: return r.cost == null ? null : Math.max(0, r.quantity) * r.cost;
      case 11: return r.basePackageQty ? `1${packageUnitLabel(r.unit, r.packageType)} = ${formatNumber(Number(r.basePackageQty))}${r.unit ?? ""}` : null;
      case 12: return r.categoryName;
      case 13: return r.supplierName;
      case 14: return r.cost;
      default: return r.price;
    }
  };

  const { ordered, sort, toggleSort, widths, setWidth, hidden, toggleHidden, ariaSort } = useSheetTable(rows, valueOf, "sheet:/inventory", DEFAULT_HIDDEN);
  // 예정분이 없으면 실재고·예정 입고·예정 출고·판매 가능 칸은 그리지 않는다(칸을 늘리지 않는다).
  const visible = (col: number) => !hidden.has(col) && (hasPending || !PENDING_COLS.has(col));
  const visibleCols = COLS.map((_, i) => i).filter(visible);
  // [열 설정] 메뉴에는 지금 쓸 수 있는 열만 보인다(예정분이 없으면 예정 관련 4칸은 메뉴에도 없다) — 메뉴 줄 번호 ↔ 실제 열 번호.
  const menuCols = COLS.map((_, i) => i).filter((i) => hasPending || !PENDING_COLS.has(i));
  const active = ordered.find((r) => r.id === activeId) ?? null;
  const sheetRow = ordered.find((r) => r.id === sheetId) ?? null;

  const lowCount = ordered.filter((r) => isLowStock(r.quantity, r.reorderPoint)).length;
  const stockValue = ordered.reduce((sum, r) => sum + Math.max(0, r.quantity) * (r.cost ?? 0), 0);
  const shortCount = hasPending ? ordered.filter((r) => breakdownOf(r).available < 0).length : 0;

  const onKeyDown = useRowKeyboard(
    ordered.map((r) => r.id),
    activeId,
    setActiveId,
    (id) => {
      startRouteProgress();
      router.push(`/inventory/item/${id}`);
    },
    (id) => {
      const r = ordered.find((x) => x.id === id);
      return r ? visibleCols.map((c) => valueOf(r, c)).filter((v) => v !== null && v !== undefined).join("\t") : "";
    },
  );

  const renderCell = (r: ProductGridRow, col: number) => {
    const b = breakdownOf(r);
    switch (col) {
      case 0: return r.sku;
      case 1: return r.name;
      case 4:
        return (
          <>
            <QtyWithBoxes quantity={r.quantity} basePackageQty={r.basePackageQty} packUnit={r.unit} packageType={r.packageType} />
            <StockLevelBar quantity={r.quantity} reorderPoint={r.reorderPoint} low={statusOf(r) === "low"} />
          </>
        );
      case 5: return formatNumber(b.onHand);
      case 6: return b.pendingIn ? `+${formatNumber(b.pendingIn)}` : "-";
      case 7: return b.pendingOut ? `−${formatNumber(b.pendingOut)}` : "-";
      case 8: return <span className={b.available < 0 ? "erp-u-danger erp-u-bold" : undefined}>{formatNumber(b.available)}</span>;
      case 9: return <GridBadge tone={STOCK_STATUS_BADGE[statusOf(r)].tone}>{STOCK_STATUS_BADGE[statusOf(r)].label}</GridBadge>;
      case 10: return formatNumOrDash(r.cost == null ? null : Math.max(0, r.quantity) * r.cost);
      case 14: return formatNumOrDash(r.cost);
      case 15: return formatNumOrDash(r.price);
      default: {
        const v = valueOf(r, col);
        return v === null || v === undefined || v === "" ? "-" : v;
      }
    }
  };
  const MUTED = new Set([2, 3, 11, 12, 13, 14, 15, 10, 6, 7]);

  return (
    <>
      <ListSummaryBar
        items={[
          { label: "품목", value: `${formatNumber(ordered.length)}개` },
          { label: "재주문 필요", value: `${formatNumber(lowCount)}개` },
          ...(hasPending ? [{ label: "판매 가능 부족", value: `${formatNumber(shortCount)}개` }] : []),
          { label: "재고 총액", value: formatNumber(stockValue) },
        ]}
        trailing={<SheetColumnMenu labels={menuCols.map((c) => COLS[c])} hidden={new Set(menuCols.flatMap((c, j) => (hidden.has(c) ? [j] : [])))} onToggle={(j) => toggleHidden(menuCols[j])} />}
      />
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet erp-range-copy" tabIndex={0} onKeyDown={onKeyDown} aria-label="재고 목록 — 위아래 방향키로 행 이동, Enter로 열기, Ctrl+C로 행 복사">
            <table className="erp-grid">
              <thead>
                <tr>
                  <RowNoHead />
                  {visibleCols.map((c) => (
                    <SortableTh key={COLS[c]} label={COLS[c]} col={c} sort={sort} ariaSort={ariaSort(c)} onSort={toggleSort} num={NUM_COLS.has(c)} width={widths[c]} onResize={(px) => setWidth(c, px)} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {ordered.map((r, i) => (
                  <ClickableRow
                    key={r.id}
                    href={`/inventory/item/${r.id}`}
                    className={[statusOf(r) === "low" ? "erp-row-low" : "", sideSplit && activeId === r.id ? "master-active" : ""].filter(Boolean).join(" ") || undefined}
                    onActivate={sideSplit ? () => setActiveId(r.id) : undefined}
                  >
                    <RowNoCell n={i + 1} />
                    {visibleCols.map((c) => (
                      <td key={c} className={[NUM_COLS.has(c) ? "num" : "", MUTED.has(c) ? "erp-u-muted" : ""].filter(Boolean).join(" ") || undefined}>
                        {renderCell(r, c)}
                      </td>
                    ))}
                  </ClickableRow>
                ))}
                {!ordered.length && (
                  <tr>
                    <td colSpan={visibleCols.length + 1} className="erp-grid-empty">
                      {keyword ? "검색 결과가 없습니다." : "등록된 상품이 없습니다."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {sideSplit && <GridFootBar count={ordered.length} selected={active ? 1 : 0} unit="개" />}
        </div>
        {sideSplit && <InventorySidePanel row={active} status={active ? statusOf(active) : "ok"} />}
      </div>

      <div className="erp-row-card-list">
        {ordered.map((r) => {
          const b = breakdownOf(r);
          const pendingText = hasPending && (b.pendingIn || b.pendingOut) ? `실재고 ${formatNumber(b.onHand)}${b.pendingIn ? ` · 예정 입고 +${formatNumber(b.pendingIn)}` : ""}${b.pendingOut ? ` · 예정 출고 −${formatNumber(b.pendingOut)}` : ""} · 판매 가능 ${formatNumber(b.available)}` : null;
          return (
            <SheetCard key={r.id} href={`/inventory/item/${r.id}`} onOpen={sheetCards ? () => setSheetId(r.id) : null}>
              <div className="erp-row-card-head">
                <span className="erp-row-card-partner">{r.name}</span>
                <span className="erp-row-card-date">{r.sku}</span>
              </div>
              <div className="erp-u-muted erp-u-text-compact">
                {r.spec ?? "규격 미지정"}
                {r.unit ? ` · ${r.unit}` : ""}
              </div>
              <div className="erp-row-card-foot">
                <span className="erp-row-card-qty">
                  <QtyWithBoxes quantity={r.quantity} basePackageQty={r.basePackageQty} packUnit={r.unit} packageType={r.packageType} />
                </span>
                <GridBadge tone={STOCK_STATUS_BADGE[statusOf(r)].tone}>{STOCK_STATUS_BADGE[statusOf(r)].label}</GridBadge>
              </div>
              {pendingText && <div className={`erp-u-text-compact${b.available < 0 ? " erp-u-danger" : " erp-u-muted"}`}>{pendingText}</div>}
            </SheetCard>
          );
        })}
        {!ordered.length && <p className="erp-grid-empty">{keyword ? "검색 결과가 없습니다." : "등록된 상품이 없습니다."}</p>}
      </div>
      {sheetCards && sheetRow && (
        <MobileDetailSheet onClose={() => setSheetId(null)}>
          <InventorySidePanel row={sheetRow} status={statusOf(sheetRow)} />
        </MobileDetailSheet>
      )}
    </>
  );
}
