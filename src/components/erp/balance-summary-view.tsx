"use client";

import { formatNumber } from "@/lib/format-number";
import type { AgingSummary } from "@/lib/aging-summary";
import { AgingDistributionBar } from "@/components/erp/aging-distribution-bar";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";

// 미수금/미지급금 요약의 화면 부분 — 서버 컴포넌트(BalanceAgingSummary)가 집계만 하고, 화면 부분은 이 클라이언트 부품이 그린다.
// 요약 줄 한 줄(칸 구분) + 얇은 분포 막대 — 다른 목록의 요약 줄과 같은 모양.
export function BalanceSummaryView({ summary, totalLabel, partyCountLabel }: { summary: AgingSummary; totalLabel: string; partyCountLabel: string }) {
  return (
    <>
      <ListSummaryBar
        items={[
          { label: totalLabel, value: `${formatNumber(summary.totalBalance)}원` },
          { label: partyCountLabel, value: `${summary.partyCount}개사` },
          { label: "거래처당 평균", value: `${formatNumber(Math.round(summary.avgBalance))}원` },
          { label: "최장 연체", value: summary.maxDaysOverdue > 0 ? `D+${summary.maxDaysOverdue}` : "-" },
        ]}
      />
      <AgingDistributionBar buckets={summary.buckets} />
    </>
  );

}
