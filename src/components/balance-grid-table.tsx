"use client";

import { GridFootBar } from "@/components/grid/grid-foot-bar";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ClickableRow } from "@/components/clickable-row";
import { formatNumber } from "@/lib/format-number";
import { GridBadge } from "@/components/grid/badge";
import { GridGroupHeaderRow } from "@/components/grid/group-header-row";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import type { ReactNode } from "react";
import { useSideSplit, useThemeFeatures } from "@/lib/erp-theme-features";
import { ListToolbar } from "@/components/erp/list-toolbar";
import { ListSummaryBar, type ListSummaryItem } from "@/components/grid/list-summary-bar";
import { BalanceSidePanel } from "@/components/grid/balance-side-panel";
import { MobileDetailSheet, SheetCard, useSheetCards } from "@/components/grid/mobile-detail-sheet";

export type BalanceRow = {
  id: string;
  name: string;
  total: number;
  paid: number;
  balance: number;
  // 가장 오래된 미결제 전표 기준 경과일수 — 서버(daysSince, KST 기준)에서
  // 미리 계산해 내려준다("use client" 컴포넌트는 서버 타임존 헬퍼를 쓰지
  // 않는다는 관례, kst-date.ts 참고). 이 필드를 안 주는 화면(지급현황/
  // 외주비정산 — 아직 거래처 데이터만 있음)은 연체 열/필터 자체가 안 보인다.
  daysOverdue?: number | null;
};

type Filter = "all" | "overdue" | "30" | "90";

type SortKey = "name" | "total" | "paid" | "balance";

function compareValues(a: BalanceRow, b: BalanceRow, key: SortKey): number {
  const av = a[key];
  const bv = b[key];
  if (typeof av === "number" && typeof bv === "number") return av - bv;
  return String(av ?? "").localeCompare(String(bv ?? ""), "ko");
}

const AGING_FILTER_OPTIONS: { key: Filter; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "overdue", label: "연체만" },
  { key: "30", label: "30일+" },
  { key: "90", label: "90일+" },
];

function agingBadge(days: number | null | undefined): { tone: "ok" | "warn" | "danger"; label: string } {
  if (!days || days <= 0) return { tone: "ok", label: "정상" };
  if (days < 90) return { tone: "warn", label: `D+${days} 연체` };
  return { tone: "danger", label: `D+${days} 연체` };
}

export function BalanceGridTable({
  rows,
  hrefBase,
  hrefQueryParam,
  partyLabel,
  totalLabel,
  paidLabel,
  emptyLabel,
  detailKind,
  summaryItems,
  toolsSlot,
}: {
  rows: BalanceRow[];
  hrefBase: string;
  // 대부분 화면은 상세가 `${hrefBase}/${id}` 경로 형태라 생략하면 되지만,
  // 하청업체 상세는 별도 라우트가 아니라 /subcontractors?id= 쿼리
  // 파라미터라 이 값을 주면 `${hrefBase}?${hrefQueryParam}=${id}`로 만든다.
  // (함수 prop으로 뒀던 적이 있는데, 이 컴포넌트가 "use client"라 서버
  // 컴포넌트에서 함수를 그대로 내려줄 수 없어 런타임 에러가 났다 —
  // 직렬화 가능한 문자열 두 개로 되돌렸다.)
  hrefQueryParam?: string;
  partyLabel: string;
  totalLabel: string;
  paidLabel: string;
  emptyLabel: string;
  // 거래처(customer)/공급처(supplier) 현황이면 지정 — 테마 기능이 켜진 넓은 화면에서 행을 누르면 이동하지 않고 오른쪽 패널에 보여준다.
  // 외주비정산처럼 패널 데이터가 없는 화면은 생략(기존처럼 이동).
  detailKind?: "customer" | "supplier";
  /** 새 목록 틀(listFrameV2)에서 검색 박스 아래에 그릴 요약 박스 항목 — 없으면 요약을 그리지 않는다. */
  summaryItems?: ListSummaryItem[];
  /** 새 틀의 도구 줄 오른쪽에 둘 버튼(예: 엑셀 링크). */
  toolsSlot?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>({ key: "balance", dir: -1 });
  const [agingFilter, setAgingFilter] = useState<Filter>("all");
  const { rowNumbers, listFrameV2 } = useThemeFeatures();
  const sideSplit = useSideSplit() && !!detailKind;
  const [activeId, setActiveId] = useState<string | null>(null);
  const sheetCards = useSheetCards() && !!detailKind;
  const [sheetId, setSheetId] = useState<string | null>(null);

  // daysOverdue를 넘겨주는 화면(미수금현황)에서만 연체 열/필터를 보여준다.
  const showAging = rows.some((r) => r.daysOverdue !== undefined);

  const agingFilteredRows = useMemo(() => {
    if (!showAging || agingFilter === "all") return rows;
    return rows.filter((r) => {
      const d = r.daysOverdue ?? 0;
      if (agingFilter === "overdue") return d > 0;
      if (agingFilter === "30") return d >= 30;
      return d >= 90;
    });
  }, [rows, showAging, agingFilter]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? agingFilteredRows.filter((r) => r.name.toLowerCase().includes(q)) : agingFilteredRows;
  }, [agingFilteredRows, query]);

  const sortedRows = useMemo(() => {
    if (!sort) return filteredRows;
    return [...filteredRows].sort((a, b) => compareValues(a, b, sort.key) * sort.dir);
  }, [filteredRows, sort]);

  const activeRow = sortedRows.find((r) => r.id === activeId) ?? null;

  function toggleSort(key: SortKey) {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 1 };
      if (prev.dir === 1) return { key, dir: -1 };
      return null;
    });
  }

  function sortIndicator(key: SortKey) {
    if (!sort || sort.key !== key) return "";
    return sort.dir === 1 ? " ▲" : " ▼";
  }

  function rowHref(id: string): string {
    return hrefQueryParam ? `${hrefBase}?${hrefQueryParam}=${id}` : `${hrefBase}/${id}`;
  }

  function sortableHeader(label: string, key: SortKey, className?: string) {
    const isSorted = sort?.key === key;
    return (
      <th className={className} aria-sort={isSorted ? (sort!.dir === 1 ? "ascending" : "descending") : "none"}>
        <button type="button" onClick={() => toggleSort(key)} className="erp-th-btn">
          {label}
          {sortIndicator(key)}
        </button>
      </th>
    );
  }

  return (
    <>
      {!listFrameV2 && <div className="erp-field-grid erp-u-mb-s4">
        <div className="erp-field erp-span-6">
          <label htmlFor="balance-search-q">{partyLabel} 검색</label>
          <input
            id="balance-search-q"
            type="text"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`${partyLabel}으로 검색`}
            className="erp-input erp-u-w-full"
          />
        </div>
        {!listFrameV2 && (
          <div
            className="erp-field erp-span-6 erp-u-items-end erp-u-justify-end"
            style={{ flexDirection: "row" }}
          >
            <span className="erp-u-muted erp-u-flex erp-u-items-center erp-u-text-compact erp-u-h-30">
              총 {sortedRows.length}건
              {query.trim() && rows.length !== sortedRows.length ? ` (전체 ${rows.length}건 중 검색됨)` : ""}
            </span>
          </div>
        )}
      </div>}

      {showAging && (
        <div className="erp-date-presets erp-u-mb-8">
          {AGING_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setAgingFilter(opt.key)}
              className={`erp-date-preset-btn${agingFilter === opt.key ? " active" : ""}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {listFrameV2 && (
        <>
          {summaryItems && summaryItems.length > 0 && <ListSummaryBar items={summaryItems} />}
          <ListToolbar
            tools={toolsSlot}
            search={
              <div className="erp-party-search">
                <input
                  id="balance-search-q"
                  type="text"
                  autoComplete="off"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`${partyLabel}으로 검색`}
                  aria-label={`${partyLabel} 검색`}
                  className="erp-input"
                />
              </div>
            }
            status={
              <>
                총 <b>{sortedRows.length}건</b>
                {query.trim() && rows.length !== sortedRows.length ? ` (전체 ${rows.length}건 중 검색됨)` : ""}
              </>
            }
          />
        </>
      )}

      <div className={sideSplit ? "erp-master-detail" : undefined}>
      <div className={sideSplit ? "erp-master-detail-main" : undefined}>
      <div className="erp-grid-wrap has-card-view" data-sticky-list>
        <table className="erp-grid">
          <thead>
            {/* 묶음 머리글(테마 기능) — 매출/수금/잔액 세 칸을 "금액(원)"으로 묶는다. 앞: [No]+이름, 뒤: [연체]+상세 */}
            <GridGroupHeaderRow before={(rowNumbers ? 1 : 0) + 1} span={3} after={showAging ? 1 : 0} label="금액(원)" />
            <tr>
              <RowNoHead />
              {sortableHeader(partyLabel, "name")}
              {sortableHeader(totalLabel, "total", "num")}
              {sortableHeader(paidLabel, "paid", "num")}
              {sortableHeader("잔액", "balance", "num")}
              {showAging && <th>연체</th>}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((b, i) => (
              <ClickableRow
                key={b.id}
                href={rowHref(b.id)}
                className={sideSplit && activeId === b.id ? "master-active" : undefined}
                onActivate={sideSplit ? () => setActiveId(b.id) : undefined}
              >
                <RowNoCell n={i + 1} />
                <td>{b.name}</td>
                <td className="num">{formatNumber(b.total)}</td>
                <td className="num">{formatNumber(b.paid)}</td>
                <td
                  className="num erp-u-bold"
                  style={{ color: b.balance > 0 ? "var(--erp-danger)" : "var(--erp-text)" }}
                >
                  {formatNumber(b.balance)}
                </td>
                {showAging && (
                  <td>
                    {(() => {
                      const { tone, label } = agingBadge(b.daysOverdue);
                      return <GridBadge tone={tone}>{label}</GridBadge>;
                    })()}
                  </td>
                )}
              </ClickableRow>
            ))}
            {!sortedRows.length && (
              <tr>
                <td colSpan={(showAging ? 5 : 4) + (rowNumbers ? 1 : 0)} className="erp-grid-empty">
                  {query.trim() ? "검색 결과가 없습니다." : emptyLabel}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {sideSplit && <GridFootBar count={sortedRows.length} selected={activeRow ? 1 : 0} unit="곳" />}
      </div>
      {sideSplit && detailKind && (
        <BalanceSidePanel
          kind={detailKind}
          row={activeRow}
          hrefBase={hrefBase}
          badge={agingBadge(activeRow?.daysOverdue)}
          totalLabel={totalLabel}
          paidLabel={paidLabel}
        />
      )}
      </div>

      <div className="erp-row-card-list">
        {sortedRows.map((b) => {
          const { tone, label } = agingBadge(b.daysOverdue);
          return (
            <SheetCard key={b.id} href={rowHref(b.id)} onOpen={sheetCards ? () => setSheetId(b.id) : null}>
              <div className="erp-row-card-head">
                <span className="erp-row-card-partner">{b.name}</span>
                {showAging && <GridBadge tone={tone}>{label}</GridBadge>}
              </div>
              <dl className="erp-order-item-fields">
                <div>
                  <dt>{totalLabel}</dt>
                  <dd>{formatNumber(b.total)}</dd>
                </div>
                <div>
                  <dt>{paidLabel}</dt>
                  <dd>{formatNumber(b.paid)}</dd>
                </div>
              </dl>
              <div className="erp-row-card-foot">
                <span className="erp-u-muted">잔액</span>
                <span
                  className="erp-row-card-amount"
                  style={{ color: b.balance > 0 ? "var(--erp-danger)" : "var(--erp-text)" }}
                >
                  {formatNumber(b.balance)}
                </span>
              </div>
            </SheetCard>
          );
        })}
        {!sortedRows.length && (
          <p className="erp-grid-empty">{query.trim() ? "검색 결과가 없습니다." : emptyLabel}</p>
        )}
      </div>
      {sheetCards && detailKind && sheetId && (
        <MobileDetailSheet onClose={() => setSheetId(null)}>
          <BalanceSidePanel
            kind={detailKind}
            row={sortedRows.find((r) => r.id === sheetId) ?? null}
            hrefBase={hrefBase}
            badge={agingBadge(sortedRows.find((r) => r.id === sheetId)?.daysOverdue)}
            totalLabel={totalLabel}
            paidLabel={paidLabel}
          />
        </MobileDetailSheet>
      )}
    </>
  );
}
