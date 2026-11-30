"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { confirmFutureOrders } from "@/app/(dashboard)/inventory/future-order-actions";
import { AttentionBar } from "@/components/erp/attention-bar";

// 전표 상세 맨 위 "예정 전표 확인 중" 막대 — 목록의 [보기]로 들어온 사람이 왜 이 전표를 보는지, 여기서 바로 처리할 수 있게 한다.
// [이대로 확인] = 확인 기록만 남김(재고·금액은 그대로), [수정] = 전표 수정 화면.
export function OrderCheckBar({ kind, id, editHref }: { kind: "sale" | "purchase"; id: string; editHref: string }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (done) {
    return <AttentionBar tone="info" title="확인했습니다" description="이 전표는 확인 목록에서 빠졌습니다." />;
  }
  return (
    <AttentionBar
      title="예정 전표 확인 중"
      description={`미리 입력해 둔 ${kind === "sale" ? "매출" : "매입"} 전표의 날짜가 됐습니다. 아래 내용이 실제로 나가거나 들어온 것과 맞으면 [이대로 확인]을, 다르면 [수정]을 누르세요.`}
      error={error}
      actions={
        <>
          <Link href={editHref} className="erp-btn">
            수정
          </Link>
          <button
            type="button"
            className="erp-btn erp-btn-primary"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                const res = await confirmFutureOrders([{ kind, id }]);
                if (res.error) setError(res.error);
                else setDone(true);
              })
            }
          >
            이대로 확인
          </button>
        </>
      }
    />
  );
}
