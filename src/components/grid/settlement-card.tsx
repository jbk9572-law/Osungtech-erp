"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { SettingsSection } from "@/components/erp/settings-section";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { FormMessage } from "@/components/form-message";
import { formatNumber } from "@/lib/format-number";
import { formatKstDateTime, todayKstStr } from "@/lib/kst-date";
import { applySettlement, previewSettlement, undoSettlement, type SettlementPreview } from "@/app/(dashboard)/inventory/reconcile/actions";

export type CurrentSettlement = {
  id: string;
  cutoffDate: string;
  productCount: number;
  reducedQuantity: number;
  shortfallLines: number;
  ackRows: number;
  createdAt: string;
};

// 정리 기준일 카드(관리자 전용) — "이 날짜 이전 기록은 확정, 현재 재고가 기준"을 선언한다. 미리보기 → 이해 체크 → 적용, 되돌리기는 가장 최근 선언만.
// 데이터는 지우지 않는다: 옛 입고분 정합 + 기준일 이전 입고 전 출고 목록 제외 + 데이터 점검 "참고" 항목 확인함(오류 항목은 그대로).
export function SettlementCard({ current, canManage }: { current: CurrentSettlement | null; canManage: boolean }) {
  const [cutoff, setCutoff] = useState(todayKstStr());
  const [preview, setPreview] = useState<SettlementPreview | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmApply, setConfirmApply] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();

  async function runPreview() {
    setBusy(true);
    setMessage(undefined);
    setPreview(null);
    setUnderstood(false);
    const res = await previewSettlement(cutoff);
    setBusy(false);
    if ("error" in res) setMessage({ error: res.error });
    else setPreview(res.preview);
  }

  return (
    <SettingsSection title="정리 기준일" hint="이 날짜 이전 기록을 확정하고 현재 재고를 기준으로 삼습니다 (관리자 전용 · 데이터는 지우지 않습니다)">
      <div className="erp-field erp-span-12">
        {current && (
          <p className="erp-detail-side-note">
            <b>{current.cutoffDate}</b> 이전 기록이 확정돼 있습니다 — 품목 {formatNumber(current.productCount)}개 정합({formatNumber(current.reducedQuantity)}), 입고 전 출고 {formatNumber(current.shortfallLines)}줄 제외, 점검 참고 {formatNumber(current.ackRows)}건 확인함 ·{" "}
            {formatKstDateTime(current.createdAt, { month: "2-digit", day: "2-digit" })} 적용
          </p>
        )}
        {canManage ? (
          <>
            <div className="erp-u-flex erp-u-items-center erp-u-gap-8 erp-u-wrap">
              <label htmlFor="settle-cutoff">{current ? "더 늦은 기준일" : "기준일"}</label>
              <input id="settle-cutoff" type="date" className="erp-input" value={cutoff} max={todayKstStr()} onChange={(e) => { setCutoff(e.target.value); setPreview(null); }} />
              <button type="button" className="erp-btn" disabled={busy || !cutoff} onClick={runPreview}>
                미리보기
              </button>
              {current && (
                <button type="button" className="erp-btn" onClick={() => setConfirmUndo(true)}>
                  기준일 되돌리기
                </button>
              )}
            </div>
            {preview && (
              <>
                <ListSummaryBar
                  items={[
                    { label: "정합할 품목", value: `${formatNumber(preview.productCount)}개 · 차감 ${formatNumber(preview.reducedQuantity)}` },
                    { label: "경고에서 빠지는 입고 전 출고", value: `${formatNumber(preview.shortfallLines)}줄` },
                    { label: "확인함 처리되는 점검 참고", value: `${formatNumber(preview.ackRows)}건` },
                  ]}
                />
                <p className="erp-detail-side-note">바뀌지 않는 것: 재고 수량 · 판매 금액 · 세금계산서 · 옛 출고의 원가(임시 원가 그대로). 점검의 오류 항목은 숨기지 않습니다.</p>
                <label className="erp-u-flex erp-u-items-center erp-u-gap-8 erp-u-wrap">
                  <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} /> 옛 원가는 고쳐지지 않고 확정만 된다는 것을 이해했습니다
                </label>
                <div className="erp-u-flex erp-u-mt-8">
                  <button type="button" className="erp-btn erp-btn-primary" disabled={!understood} onClick={() => setConfirmApply(true)}>
                    기준일 적용
                  </button>
                </div>
              </>
            )}
          </>
        ) : (
          <p className="erp-detail-side-note">정리 기준일은 관리자만 선언할 수 있습니다.</p>
        )}
        <FormMessage state={message} />
        {confirmApply && preview && (
          <ConfirmDialog
            title={`${cutoff} 이전 기록을 확정할까요?`}
            body={`품목 ${formatNumber(preview.productCount)}개의 옛 입고분을 정합하고, 입고 전 출고 ${formatNumber(preview.shortfallLines)}줄을 목록에서 빼고, 점검 참고 ${formatNumber(preview.ackRows)}건을 확인함 처리합니다. 재고 수량·판매 금액·세금계산서는 그대로이며 되돌릴 수 있습니다.`}
            confirmLabel="기준일 적용"
            onConfirm={async () => {
              const res = await applySettlement(cutoff, preview);
              if ("error" in res) throw new Error(res.error);
              setMessage({ success: res.success });
              setPreview(null);
              setUnderstood(false);
            }}
            onClose={() => setConfirmApply(false)}
          />
        )}
        {confirmUndo && current && (
          <ConfirmDialog
            title="정리 기준일을 되돌릴까요?"
            body={`${current.cutoffDate} 선언 때 정합한 입고분을 원래대로 돌리고, 제외했던 입고 전 출고와 확인함 처리한 점검 항목을 다시 보이게 합니다.`}
            confirmLabel="되돌리기"
            onConfirm={async () => {
              const res = await undoSettlement(current.id);
              if ("error" in res) throw new Error(res.error);
              setMessage({ success: res.success });
            }}
            onClose={() => setConfirmUndo(false)}
          />
        )}
      </div>
    </SettingsSection>
  );
}
