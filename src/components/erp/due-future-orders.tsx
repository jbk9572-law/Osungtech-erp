"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { confirmFutureOrders } from "@/app/(dashboard)/inventory/future-order-actions";
import { AttentionBar } from "@/components/erp/attention-bar";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { ConfirmOrderDateDialog } from "@/components/erp/confirm-order-date-dialog";
import { GridBadge } from "@/components/grid/badge";

export type DueOrderView = { kind: "sale" | "purchase"; id: string; orderDate: string; partyName: string; docNo: string | null };

// 재고현황 위쪽 "확인할 예정 전표" — 미리 입력해 둔 전표의 날짜가 됐을 때 사람이 한 번 확인하게 한다(기록만 남김, 재고·원가는 그대로).
// 한 줄 안내 막대(AttentionBar) + 펼치면 표. [모두 확인]은 확인 창(ConfirmDialog)을 거친다.
export function DueFutureOrders({ items, defaultOpen = false }: { items: DueOrderView[]; defaultOpen?: boolean }) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [askAll, setAskAll] = useState(false);
  const [target, setTarget] = useState<DueOrderView | null>(null);
  const [pending, startTransition] = useTransition();
  const rows = items.filter((i) => !done.has(`${i.kind}:${i.id}`));
  if (rows.length === 0) return null;
  // 매출·매입 목록처럼 한 종류만 있으면 제목에 종류를 넣고 구분 칸은 뺀다.
  const single = rows.every((r) => r.kind === rows[0].kind) ? (rows[0].kind === "sale" ? "매출" : "매입") : null;

  const mark = (list: DueOrderView[]) => setDone((prev) => new Set([...prev, ...list.map((i) => `${i.kind}:${i.id}`)]));
  const confirmAll = async () => {
    const res = await confirmFutureOrders(rows.map((r) => ({ kind: r.kind, id: r.id })));
    if (res.error) throw new Error(res.error);
    mark(rows);
  };

  return (
    <>
      <AttentionBar
        title={`미리 입력한 ${single ?? ""} 전표 ${rows.length}건이 날짜가 됐습니다`}
        defaultOpen={defaultOpen}
        description={`${single === "매입" ? "입력해 둔 날짜에 물건이 실제로 들어왔는지" : single === "매출" ? "입력해 둔 날짜에 물건이 실제로 나갔는지" : "입력해 둔 날짜에 물건이 실제로 나가거나 들어왔는지"} 아래 표에서 전표를 보고, 맞으면 [확인], 다르면 [보기]에서 수정하세요. (재고·금액은 바뀌지 않습니다)`}
        error={error}
        actions={
          <button type="button" className="erp-btn erp-btn-primary" onClick={() => setAskAll(true)} disabled={pending}>
            모두 확인
          </button>
        }
      >
        <div className="erp-grid-wrap erp-attn-list">
          <table className="erp-grid">
            <thead>
              <tr>
                <th>전표 날짜</th>
                {!single && <th>구분</th>}
                <th>거래처</th>
                <th className="num">전표번호</th>
                <th aria-label="작업" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.kind}:${r.id}`}>
                  <td>{r.orderDate}</td>
                  {!single && (
                    <td>
                      <GridBadge tone={r.kind === "sale" ? "info" : "ok"}>{r.kind === "sale" ? "매출" : "매입"}</GridBadge>
                    </td>
                  )}
                  <td>{r.partyName}</td>
                  <td className="num">{r.docNo ?? "-"}</td>
                  <td>
                    <Link href={`/${r.kind === "sale" ? "sales" : "purchases"}/${r.id}`} className="erp-btn erp-btn-sm">
                      보기
                    </Link>{" "}
                    <button type="button" className="erp-btn erp-btn-sm erp-btn-primary" disabled={pending} onClick={() => setTarget(r)}>
                      확인
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AttentionBar>
      {target && (
        <ConfirmOrderDateDialog
          kind={target.kind}
          id={target.id}
          orderDate={target.orderDate}
          partyName={target.partyName}
          onDone={() => mark([target])}
          onClose={() => setTarget(null)}
        />
      )}
      {askAll && (
        <ConfirmDialog
          title={`${rows.length}건의 날짜가 모두 맞다고 확인할까요?`}
          body="모든 전표의 날짜가 실제와 맞다고 확인 처리합니다. 날짜가 다른 전표가 있다면 취소하고 그 줄의 [확인]에서 실제 날짜를 알려 주세요. 확인한 전표는 이 목록에서 사라집니다(재고·금액·날짜는 바뀌지 않습니다)."
          confirmLabel="모두 맞음"
          retryLabel="다시 시도"
          busyLabel="처리 중…"
          onConfirm={confirmAll}
          onClose={() => setAskAll(false)}
        />
      )}
    </>
  );
}
