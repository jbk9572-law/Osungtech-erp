"use client";

import { GridFootBar } from "@/components/grid/grid-foot-bar";
import { useState, type ComponentType, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ClickableRow } from "@/components/clickable-row";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { DetailSideShell, type SideContent } from "@/components/grid/detail-side-shell";
import { MobileDetailSheet, SheetCard } from "@/components/grid/mobile-detail-sheet";
import { SheetColumnMenu, SortableTh } from "@/components/grid/sheet-parts";
import { useBulkDelete } from "@/components/erp/use-bulk-delete";
import { SelectAllCheckbox } from "@/components/erp/select-all-checkbox";
import { BULK_DELETE_ANCHOR_ID, ListActionToolbar } from "@/components/erp/list-action-toolbar";
import type { FormState } from "@/components/form-message";
import { useSideSplit } from "@/lib/erp-theme-features";
import { startRouteProgress } from "@/lib/route-progress";
import { useRowKeyboard, useSheetTable, type CellValue } from "@/lib/use-sheet-table";

export type RecordColumn = { label: string; num?: boolean };
export type RecordRow = {
  id: string;
  /** 표 칸 — columns와 같은 순서. 서버 화면이 칸 내용(뱃지 등)을 미리 그려서 넘긴다. */
  cells: ReactNode[];
  /** 정렬·복사에 쓰는 칸 값(columns와 같은 순서). 주면 그 열이 정렬 가능해지고, 숫자는 숫자로 비교한다. */
  values?: CellValue[];
  /** 오른쪽 상세 패널 내용(목록이 이미 가진 값) — 수정·상세는 href(모달)로 연다. */
  panel: SideContent;
  /** 행 상세 주소(C형 모달 가로채기 경로). 패널이 없는 좁은 화면에서는 행 클릭이 이 주소로 이동한다. */
  href: string;
  /** 좁은 화면 카드. */
  card: { title: ReactNode; sub?: ReactNode; foot?: ReactNode };
};

// A형(업무 목록)의 일반형 — 표 + 오른쪽 340px 패널. 행 클릭=패널, 수정·상세는 패널 버튼(모달). 견적서·구매요청·지급결의처럼
// 서버에서 행을 만들어 넘기는 화면이 같이 쓴다(개발헌법 12번). 스프레드시트 동작(열 정렬·열 설정·↑↓ 행 이동·Ctrl+C 복사)은 공용 훅.
export function RecordListA({
  columns,
  rows,
  panelAriaLabel,
  panelEmptyText,
  emptyMessage,
  bulkDelete,
  selectionAction,
  searchFormId,
  newHref,
  newLabel,
  excelHref,
  search,
  filters,
  partial,
}: {
  columns: RecordColumn[];
  rows: RecordRow[];
  panelAriaLabel: string;
  panelEmptyText: string;
  emptyMessage: string;
  /** 주면 맨 앞에 체크박스 칸이 생기고 선택 일괄삭제(확인 코드)가 켜진다. 서버 화면에서 넘기므로 함수는 담지 않는다(행 이름은 panel.title). */
  /** 검색 폼의 id — 도구 줄의 [조회]가 이 폼을 제출한다(없으면 [조회] 버튼 없음). */
  searchFormId?: string;
  /** [신규] 주소·이름(C형 모달 경로). */
  newHref: string;
  newLabel: string;
  /** 있으면 도구 줄에 [엑셀](전체 목록 내려받기)이 생긴다. */
  excelHref?: string;
  /** 한 칸짜리 검색 폼 — 도구 줄 오른쪽 끝에 그린다. */
  search?: ReactNode;
  /** 조회 조건 칸들(FilterControls) — 주면 도구줄 가운데에 그린다. */
  filters?: ReactNode;
  /** "더보기"로 일부만 불러온 목록인지 — 마감 줄이 "불러온 N건"으로 적는다 */
  partial?: boolean;
  bulkDelete?: { action: (state: FormState, formData: FormData) => Promise<FormState>; warningText: string };
  /** 체크한 행에 대해 하는 화면 고유 작업(도구 줄 [삭제] 뒤). 서버 화면은 "요소"가 아니라 클라이언트 컴포넌트 자체(Component)와 속성(props)을 따로 넘기고, 목록이 체크한 행 id 목록(selectedIds)을 더해 그린다.
   *  요소(<X/>)를 넘겨 목록이 복제(cloneElement)하는 방식은 서버→클라이언트 경계에서 "Element type is invalid"로 깨진다(품목관리 장애 — check:rsc-element-clone 이 막는다). 체크박스는 bulkDelete 가 있는 목록에 생긴다. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 화면마다 속성이 다른 클라이언트 컴포넌트를 받는다
  selectionAction?: { Component: ComponentType<any>; props?: Record<string, unknown> };
}) {
  const sideSplit = useSideSplit();
  const router = useRouter();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const sortable = rows.some((r) => r.values);
  const { ordered, sort, toggleSort, widths, setWidth, hidden, toggleHidden, isVisible, ariaSort } = useSheetTable(rows, (r, c) => r.values?.[c], `sheet:${newHref}`);
  const active = ordered.find((r) => r.id === activeId) ?? null;
  const sheetRow = ordered.find((r) => r.id === sheetId) ?? null;
  const noopAction = async () => undefined;
  const { selected, toggle, setMany, bar } = useBulkDelete(
    bulkDelete?.action ?? noopAction,
    rows.map((r) => ({ id: r.id, label: r.panel.title })),
    bulkDelete?.warningText ?? "",
  );
  const onKeyDown = useRowKeyboard(
    ordered.map((r) => r.id),
    activeId,
    setActiveId,
    (id) => {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      startRouteProgress();
      router.push(row.href);
    },
    (id) => (rows.find((r) => r.id === id)?.values ?? []).filter((v) => v !== null && v !== undefined).join("\t"),
  );
  const visibleCount = columns.filter((_, i) => isVisible(i)).length;

  return (
    <>
      <ListActionToolbar
        searchFormId={searchFormId}
        newHref={newHref}
        newLabel={newLabel}
        editHref={active?.href ?? null}
        showDelete={!!bulkDelete}
        deleteEnabled={selected.size > 0}
        excelHref={excelHref}
        columnMenu={<SheetColumnMenu labels={columns.map((c) => c.label)} hidden={hidden} onToggle={toggleHidden} />}
        countLabel="전체"
        unit="건"
        total={rows.length}
        selectedCount={selected.size}
        dataKey={rows}
        search={search}
        filters={filters}
        extraActions={selectionAction ? <selectionAction.Component {...selectionAction.props} selectedIds={[...selected]} /> : undefined}
      />
      {bulkDelete && bar && <div id={BULK_DELETE_ANCHOR_ID}>{bar}</div>}
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet erp-range-copy" tabIndex={0} onKeyDown={onKeyDown} aria-label="목록 — 위아래 방향키로 행 이동, Enter로 열기, Ctrl+C로 행 복사">
            <table className="erp-grid">
              <thead>
                <tr>
                  <RowNoHead checkbox={bulkDelete ? <SelectAllCheckbox ids={ordered.map((r) => r.id)} selected={selected} onChange={setMany} /> : undefined} />
                  {columns.map((c, i) =>
                    !isVisible(i) ? null : sortable ? (
                      <SortableTh key={c.label} label={c.label} col={i} sort={sort} ariaSort={ariaSort(i)} onSort={toggleSort} num={c.num} width={widths[i]} onResize={(px) => setWidth(i, px)} />
                    ) : (
                      <th key={c.label} className={c.num ? "num" : undefined}>
                        {c.label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {ordered.map((r, i) => (
                  <ClickableRow
                    key={r.id}
                    href={r.href}
                    className={activeId === r.id ? "master-active" : undefined}
                    onActivate={sideSplit ? () => setActiveId(r.id) : undefined}
                  >
                    <RowNoCell
                      n={i + 1}
                      checkbox={bulkDelete ? <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} aria-label={`${r.panel.title} 선택`} /> : undefined}
                    />
                    {r.cells.map((cell, ci) =>
                      isVisible(ci) ? (
                        <td key={ci} className={columns[ci]?.num ? "num" : undefined}>
                          {cell}
                        </td>
                      ) : null,
                    )}
                  </ClickableRow>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={visibleCount + 2} className="erp-grid-empty">
                      {emptyMessage}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {sideSplit && <GridFootBar count={rows.length} selected={selected.size} partial={partial} sorted={!!sort} />}
        </div>
        {sideSplit && <DetailSideShell ariaLabel={panelAriaLabel} emptyText={panelEmptyText} content={active?.panel ?? null} />}
      </div>

      <div className="erp-row-card-list">
        {ordered.map((r) => (
          <SheetCard key={r.id} href={r.href} onOpen={() => setSheetId(r.id)}>
            <div className="erp-row-card-head">{r.card.title}</div>
            {r.card.sub && <div className="erp-u-muted erp-u-text-compact">{r.card.sub}</div>}
            {r.card.foot && <div className="erp-row-card-foot">{r.card.foot}</div>}
          </SheetCard>
        ))}
        {!rows.length && <p className="erp-grid-empty">{emptyMessage}</p>}
      </div>
      {sheetRow && (
        <MobileDetailSheet onClose={() => setSheetId(null)}>
          <DetailSideShell ariaLabel={panelAriaLabel} emptyText={panelEmptyText} content={sheetRow.panel} />
        </MobileDetailSheet>
      )}
    </>
  );
}
