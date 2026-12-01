"use client";

import { useMemo, useState } from "react";
import { ClickableRow } from "@/components/clickable-row";
import { DetailSideShell, type SideContent } from "@/components/grid/detail-side-shell";
import { GridFootBar } from "@/components/grid/grid-foot-bar";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { MobileDetailSheet, SheetCard, useSheetCards } from "@/components/grid/mobile-detail-sheet";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { GuardedLink } from "@/components/erp/guarded-link";
import { ListToolbar, NewButton } from "@/components/erp/list-toolbar";
import { formatKstDate, formatKstDateTime } from "@/lib/kst-date";
import { formatNumber } from "@/lib/format-number";
import { useSideSplit } from "@/lib/erp-theme-features";

export type CountListSession = {
  reference: string;
  createdAt: string;
  authorName: string | null;
  note: string | null;
  itemCount: number;
  /** 조정 수량 합(순 증감) */
  net: number;
  /** 차이가 큰 상위 품목 */
  top: { sku: string; name: string; delta: number }[];
};

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatNumber(Math.abs(n))}`;
const detailHref = (s: CountListSession) => `/inventory/count/detail?ref=${encodeURIComponent(s.reference)}`;

// 재고 실사 이력(A형 업무 목록, 모던) — 표 + 오른쪽 상세 패널, 이동은 패널의 [상세 보기]. 새 실사는 [실사 시작] → 큰 C형 모달(/inventory/count/new).
// 이력은 실사에서 "조정된 품목"만 남는다(차이 없이 맞은 품목은 기록되지 않는다) — 요약의 "조정 이력 없는 품목"은 그 기준이다.
export function InventoryCountListA({
  sessions,
  neverAdjusted,
  staleAdjusted,
  lastDaysAgo,
}: {
  sessions: CountListSession[];
  neverAdjusted: number;
  staleAdjusted: number;
  /** 마지막 실사가 며칠 전인지(서버에서 계산 — 화면을 열 때마다 달라지는 값이라 하이드레이션 어긋남을 피한다) */
  lastDaysAgo: number | null;
}) {
  const sideSplit = useSideSplit();
  const sheetCards = useSheetCards();
  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [sheetRef, setSheetRef] = useState<string | null>(null);
  const active = sessions.find((s) => s.reference === activeRef) ?? null;
  const sheet = sessions.find((s) => s.reference === sheetRef) ?? null;

  const contentOf = (s: CountListSession | null): SideContent | null =>
    s
      ? {
          title: `${formatKstDateTime(s.createdAt)} 실사`,
          subtitle: `작성자 ${s.authorName ?? "-"}`,
          kv: [{ label: "사유", value: s.note ?? "사유 기록 없음" }],
          totals: [
            { label: "조정 품목", value: `${formatNumber(s.itemCount)}건` },
            { label: "순 증감", value: signed(s.net), strong: true, tone: s.net < 0 ? "danger" : s.net > 0 ? "success" : undefined },
          ],
          sections: [
            {
              heading: `차이 큰 품목 (상위 ${Math.min(4, s.top.length)}건)`,
              rows: s.top.map((t) => ({ left: t.sku, mid: t.name, right: signed(t.delta), tone: t.delta < 0 ? ("danger" as const) : undefined })),
              moreText: s.itemCount > s.top.length ? `나머지 ${s.itemCount - s.top.length}건은 [상세 보기]에서 확인하세요.` : undefined,
            },
          ],
          actions: [{ label: "상세 보기", href: detailHref(s) }],
        }
      : null;

  const totalItems = useMemo(() => sessions.reduce((n, s) => n + s.itemCount, 0), [sessions]);

  return (
    <>
      <ListToolbar
        actions={
          <NewButton href="/inventory/count/new" keyHint>
            실사 시작
          </NewButton>
        }
        tools={
          <GuardedLink href="/inventory/count/scan" className="erp-btn">
            QR 자동실사
          </GuardedLink>
        }
        status={
          <>
            실사 <b>{formatNumber(sessions.length)}회</b> | 선택 <b>{active ? 1 : 0}회</b>
          </>
        }
      />
      <ListSummaryBar
        items={[
          { label: "총 실사", value: `${formatNumber(sessions.length)}회` },
          { label: "마지막 실사", value: sessions[0] ? `${formatKstDate(sessions[0].createdAt)}${lastDaysAgo !== null ? ` (${lastDaysAgo === 0 ? "오늘" : `${formatNumber(lastDaysAgo)}일 전`})` : ""}` : "-" },
          { label: "누적 조정", value: `${formatNumber(totalItems)}건` },
          { label: "조정 이력 없는 품목", value: `${formatNumber(neverAdjusted)}개` },
          { label: "최근 3개월 조정 없음", value: `${formatNumber(staleAdjusted)}개` },
        ]}
      />
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet">
            <table className="erp-grid">
              <thead>
                <tr>
                  <RowNoHead />
                  <th>실사 일시</th>
                  <th>작성자</th>
                  <th className="num">조정 품목</th>
                  <th className="num">순 증감</th>
                  <th>사유</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s, i) => (
                  <ClickableRow key={s.reference} href={detailHref(s)} className={sideSplit && activeRef === s.reference ? "master-active" : undefined} onActivate={sideSplit ? () => setActiveRef(s.reference) : undefined}>
                    <RowNoCell n={i + 1} />
                    <td>{formatKstDateTime(s.createdAt)}</td>
                    <td>{s.authorName ?? "-"}</td>
                    <td className="num">{formatNumber(s.itemCount)}</td>
                    <td className={`num${s.net < 0 ? " erp-u-danger" : ""}`}>{signed(s.net)}</td>
                    <td className="erp-u-muted">{s.note ?? "사유 기록 없음"}</td>
                  </ClickableRow>
                ))}
                {sessions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="erp-grid-empty">
                      진행한 재고 실사가 없습니다. [실사 시작]으로 첫 실사를 해 보세요.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {sideSplit && <GridFootBar count={sessions.length} selected={active ? 1 : 0} unit="회" />}
        </div>
        {sideSplit && <DetailSideShell ariaLabel="실사 상세" emptyText="이력을 선택하면 요약이 여기에 보입니다." content={contentOf(active)} />}
      </div>

      <div className="erp-row-card-list">
        {sessions.map((s) => (
          <SheetCard key={s.reference} href={detailHref(s)} onOpen={sheetCards ? () => setSheetRef(s.reference) : null}>
            <div className="erp-row-card-head">
              <span className="erp-row-card-partner">{formatKstDateTime(s.createdAt)}</span>
              <span className="erp-row-card-date">{s.authorName ?? "-"}</span>
            </div>
            <div className="erp-u-muted erp-u-text-compact">{s.note ?? "사유 기록 없음"}</div>
            <div className="erp-row-card-foot">
              <span className="erp-row-card-qty">조정 {formatNumber(s.itemCount)}건</span>
              <span className={`erp-row-card-amount${s.net < 0 ? " erp-u-danger" : ""}`}>{signed(s.net)}</span>
            </div>
          </SheetCard>
        ))}
        {sessions.length === 0 && <p className="erp-grid-empty">진행한 재고 실사가 없습니다.</p>}
      </div>
      {sheetCards && sheet && (
        <MobileDetailSheet onClose={() => setSheetRef(null)}>
          <DetailSideShell ariaLabel="실사 상세" emptyText="" content={contentOf(sheet)} />
        </MobileDetailSheet>
      )}
    </>
  );
}
