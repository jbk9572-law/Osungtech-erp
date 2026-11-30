"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { confirmFutureOrder } from "@/app/(dashboard)/inventory/future-order-actions";

export type DueOrderView = { kind: "sale" | "purchase"; id: string; orderDate: string; partyName: string; docNo: string | null };

// 재고현황 위쪽 "확인할 예정 전표" — 미리 입력한 전표가 날짜가 됐을 때 사람이 한 번 확인하게 한다(기록만 남김, 재고·원가는 그대로).
export function DueFutureOrders({ items }: { items: DueOrderView[] }) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const rows = items.filter((i) => !done.has(`${i.kind}:${i.id}`));
  if (rows.length === 0) return null;
  return (
    <div className="erp-detail erp-u-mb-12">
      <div className="erp-u-text-base erp-u-mb-8">
        <strong>확인할 예정 전표 {rows.length}건</strong> — 미리 입력해 둔 전표의 날짜가 됐습니다. 맞게 처리됐는지 보고 [확인]을 눌러 주세요.
      </div>
      {error && <div className="erp-u-danger erp-u-mb-8">{error}</div>}
      <div>
        {rows.map((r) => (
          <div key={`${r.kind}:${r.id}`} className="erp-u-flex erp-u-gap-8 erp-u-mb-4">
            <span className="erp-u-flex-1">
              {r.orderDate} · {r.kind === "sale" ? "매출" : "매입"} · {r.partyName}
              {r.docNo ? ` · 전표 ${r.docNo}` : ""}
            </span>
            <Link href={`/${r.kind === "sale" ? "sales" : "purchases"}/${r.id}`} className="erp-btn erp-btn-sm">
              보기
            </Link>
            <button
              type="button"
              className="erp-btn erp-btn-sm erp-btn-primary"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const res = await confirmFutureOrder(r.kind, r.id);
                  if (res.error) setError(res.error);
                  else setDone((prev) => new Set(prev).add(`${r.kind}:${r.id}`));
                })
              }
            >
              확인
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
