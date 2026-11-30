"use client";

import Link from "next/link";
import { useState } from "react";
import { AttentionBar } from "@/components/erp/attention-bar";
import { ConfirmOrderDateDialog } from "@/components/erp/confirm-order-date-dialog";

// 전표 상세 맨 위 "예정 전표 확인 중" 막대 — 목록의 [보기]로 들어온 사람이 왜 이 전표를 보는지, 여기서 바로 처리할 수 있게 한다.
// [확인하기] = 실제 날짜가 맞는지 묻는 확인 창(목록의 [미확인]과 같은 창), [수정] = 전표 수정 화면.
export function OrderCheckBar({ kind, id, orderDate, editHref }: { kind: "sale" | "purchase"; id: string; orderDate: string; editHref: string }) {
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);
  if (done) {
    return <AttentionBar tone="info" title="확인했습니다" description="이 전표는 확인 목록에서 빠졌습니다." />;
  }
  return (
    <>
      <AttentionBar
        title="예정 전표 확인 중"
        description={`미리 입력해 둔 ${kind === "sale" ? "매출" : "매입"} 전표의 날짜가 됐습니다. 아래 내용을 보고 실제 날짜가 맞는지 [확인하기]로 알려 주세요. 전표 내용을 고치려면 [수정]을 누르세요.`}
        actions={
          <>
            <Link href={editHref} className="erp-btn">
              수정
            </Link>
            <button type="button" className="erp-btn erp-btn-primary" onClick={() => setOpen(true)}>
              확인하기
            </button>
          </>
        }
      />
      {open && <ConfirmOrderDateDialog kind={kind} id={id} orderDate={orderDate} onDone={() => setDone(true)} onClose={() => setOpen(false)} />}
    </>
  );
}
