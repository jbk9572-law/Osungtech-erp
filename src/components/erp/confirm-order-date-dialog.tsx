"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmFutureOrder } from "@/app/(dashboard)/inventory/future-order-actions";
import { ModalOverlay } from "@/components/erp/modal-overlay";
import { todayKstStr } from "@/lib/kst-date";

// "미리 입력한 전표가 날짜가 됐다" 확인 창 — 목록의 [미확인] 딱지·안내 막대의 [확인]·전표 상세의 [확인하기]가 모두 이 창 하나를 쓴다.
//  · "맞습니다" → 확인 기록만 남긴다(재고·금액·날짜 그대로).
//  · "실제 날짜가 다릅니다" → 날짜를 입력하면 전표 날짜와 수불부 날짜가 같이 바뀐다(수량·금액은 그대로).
// 가능한 조건(마감일·세금계산서·정산 순서·같은 달 등)은 전부 DB 함수(confirm_future_order)가 판단하고, 안 되면 이유를 창 안에 보여 준다.
export function ConfirmOrderDateDialog({
  kind,
  id,
  orderDate,
  partyName,
  onDone,
  onClose,
}: {
  kind: "sale" | "purchase";
  id: string;
  /** 지금 전표 날짜(YYYY-MM-DD) — 화면이 본 날짜. 그 사이 바뀌었으면 DB가 거절한다. */
  orderDate: string;
  partyName?: string | null;
  /** 확인 처리가 끝났을 때(창을 닫기 전) — 목록이 이 전표를 숨기는 데 쓴다. */
  onDone: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [change, setChange] = useState(false);
  const [date, setDate] = useState(orderDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ message: string; warnings: string[] } | null>(null);
  const moved = kind === "sale" ? "나갔나요" : "들어왔나요";
  const label = date.slice(5).replace("-", ".");

  async function submit() {
    setError(null);
    if (change && date === orderDate) {
      setError("실제 날짜가 다르다면 다른 날짜를 골라 주세요.");
      return;
    }
    setBusy(true);
    const res = await confirmFutureOrder({ kind, id, expectedDate: orderDate, actualDate: change ? date : null });
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    onDone();
    router.refresh();
    if (res.status === "already_checked") return setResult({ message: "이미 다른 분이 확인한 전표입니다.", warnings: [] });
    if (res.status === "changed") return setResult({ message: `확인했습니다. 전표 날짜와 수불부 날짜를 ${label}로 바꿨습니다.`, warnings: res.warnings ?? [] });
    onClose();
  }

  return (
    <ModalOverlay sheet onClose={() => (busy ? undefined : onClose())}>
      <div className="erp-confirm">
        <h3 className="erp-confirm-title">{`${partyName ? `${partyName} · ` : ""}${orderDate.slice(5).replace("-", ".")} 입력 전표`}</h3>
        {result ? (
          <>
            <p className="erp-confirm-body">{result.message}</p>
            {result.warnings.length > 0 && (
              <p className="erp-confirm-error" role="alert">
                주의: 바뀐 날짜 기준으로 {result.warnings.join(", ")} 재고가 마이너스입니다(직송이면 정상일 수 있습니다).
              </p>
            )}
            <div className="erp-confirm-actions">
              <button type="button" className="erp-btn erp-btn-primary" onClick={onClose} autoFocus>
                닫기
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="erp-confirm-body">입력해 둔 날짜 {orderDate.slice(5).replace("-", ".")}에 실제로 물건이 {moved}?</p>
            <label className={`erp-confirm-choice${change ? "" : " on"}`}>
              <input type="radio" name="confirm-kind" checked={!change} onChange={() => setChange(false)} />
              <span>
                <b>네, 그 날짜가 맞습니다</b>
                <span className="erp-confirm-choice-sub">기록만 남기고 아무것도 바뀌지 않습니다.</span>
              </span>
            </label>
            <label className={`erp-confirm-choice${change ? " on" : ""}`}>
              <input type="radio" name="confirm-kind" checked={change} onChange={() => setChange(true)} />
              <span>
                <b>아니요, 실제 날짜가 다릅니다</b>
                {change && (
                  <span className="erp-confirm-choice-sub">
                    실제 날짜{" "}
                    <input type="date" className="erp-confirm-date" value={date} max={todayKstStr()} onChange={(e) => setDate(e.target.value)} aria-label="실제 날짜" />
                    <br />
                    전표 날짜와 수불부 날짜가 바뀝니다. 수량·금액은 그대로입니다.
                  </span>
                )}
              </span>
            </label>
            {error && (
              <p className="erp-confirm-error" role="alert">
                {error}
              </p>
            )}
            <div className="erp-confirm-actions">
              <button type="button" className="erp-btn" onClick={onClose} disabled={busy}>
                취소
              </button>
              <button type="button" className="erp-btn erp-btn-primary" onClick={submit} disabled={busy} autoFocus>
                {busy ? "처리 중…" : change ? "날짜 바꾸고 확인" : "확인"}
              </button>
            </div>
          </>
        )}
      </div>
    </ModalOverlay>
  );
}
