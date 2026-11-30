"use client";

import { useState } from "react";
import { ConfirmOrderDateDialog } from "@/components/erp/confirm-order-date-dialog";
import { GridBadgeButton } from "@/components/grid/badge-button";

// 미리 입력한 전표의 날짜가 됐는데 아직 확인하지 않은 줄의 "미확인" 딱지 — 이월 딱지처럼 거래일자 옆에 붙고, 누르면 그 자리에서 확인 창이 뜬다.
// 매출·매입 목록(표·카드)이 같이 쓰는 공용 부품이다. 확인 창은 안내 막대·전표 상세와 같은 ConfirmOrderDateDialog 하나.
export function CheckPendingBadge({ kind, id, partyName, date }: { kind: "sale" | "purchase"; id: string; partyName?: string | null; date: string }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault(); // 모바일 카드는 <Link> 안이라 링크 이동도 막는다
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="erp-u-ml-4"
    >
      <GridBadgeButton tone="pending" title="누르면 실제 날짜가 맞는지 확인합니다" onClick={() => setOpen(true)}>
        미확인
      </GridBadgeButton>
      {open && <ConfirmOrderDateDialog kind={kind} id={id} orderDate={date.slice(0, 10)} partyName={partyName} onDone={() => setDone(true)} onClose={() => setOpen(false)} />}
    </span>
  );
}
