"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmFutureOrders } from "@/app/(dashboard)/inventory/future-order-actions";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { GridBadgeButton } from "@/components/grid/badge-button";

// 미리 입력한 전표의 날짜가 됐는데 아직 확인하지 않은 줄의 "확인 필요" 딱지 — 이월 딱지처럼 거래일자 옆에 붙고, 누르면 그 자리에서 확인 처리한다.
// 매출·매입 목록(표·카드)이 같이 쓰는 공용 부품이다. 확인은 기록만 남기고 재고·금액은 바꾸지 않는다.
export function CheckPendingBadge({ kind, id, partyName }: { kind: "sale" | "purchase"; id: string; partyName?: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return null;
  const moved = kind === "sale" ? "나갔는지" : "들어왔는지";
  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault(); // 모바일 카드는 <Link> 안이라 링크 이동도 막는다
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className="erp-u-ml-4"
    >
      <GridBadgeButton tone="pending" title="누르면 이 전표를 확인 처리합니다" onClick={() => setOpen(true)}>
        미확인
      </GridBadgeButton>
      {open && (
        <ConfirmDialog
          title="이 전표를 확인할까요?"
          body={`${partyName ? `${partyName} 전표 — ` : ""}미리 입력해 둔 날짜에 물건이 실제로 ${moved} 보셨다면 [확인]을 눌러 주세요. 다르면 취소하고 전표를 열어 수정하세요. (재고·금액은 바뀌지 않습니다)`}
          confirmLabel="확인"
          retryLabel="다시 시도"
          onConfirm={async () => {
            const res = await confirmFutureOrders([{ kind, id }]);
            if (res.error) throw new Error(res.error);
            setDone(true);
            router.refresh();
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
