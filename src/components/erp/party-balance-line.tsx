"use client";

import { useEffect, useState } from "react";
import { fetchPartyBalanceSummary, type PartyBalanceSummary } from "@/app/(dashboard)/party-balance-actions";
import { formatNumber } from "@/lib/format-number";

/**
 * 거래처 입력칸 바로 아래 한 줄 요약 "미수금 476,520 · 연체 34일".
 * 전표 입력 화면(매입·매출·동시등록)이 같은 부품 하나를 쓴다. 줄 높이는 항상 확보해 거래처를 골라도 아래 칸이 밀리지 않는다.
 * 거래처를 안 골랐거나 조회에 실패하면 빈 줄로 둔다(입력을 막지 않는다).
 */
export function PartyBalanceLine({ kind, partyId }: { kind: "supplier" | "customer"; partyId: string }) {
  const [loaded, setLoaded] = useState<{ id: string; data: PartyBalanceSummary | null } | null>(null);
  useEffect(() => {
    if (!partyId) return;
    let stale = false;
    fetchPartyBalanceSummary(kind, partyId)
      .then((data) => {
        if (!stale) setLoaded({ id: partyId, data });
      })
      .catch(() => {
        if (!stale) setLoaded({ id: partyId, data: null });
      });
    return () => {
      stale = true;
    };
  }, [kind, partyId]);

  const data = partyId && loaded?.id === partyId ? loaded.data : null;
  const label = kind === "supplier" ? "미지급" : "미수금";
  return (
    <div className="erp-party-balance" aria-live="polite">
      {data &&
        (data.balance === 0 && data.unpaidCount === 0 ? (
          <span>{label} 없음</span>
        ) : (
          <>
            {label} <b>{formatNumber(data.balance)}</b>
            {data.overdueDays > 0 && data.balance > 0 && <> · <b className="erp-party-balance-overdue">연체 {data.overdueDays}일</b></>}
          </>
        ))}
    </div>
  );
}
