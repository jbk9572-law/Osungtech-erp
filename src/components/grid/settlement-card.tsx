"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { SettingsSection } from "@/components/erp/settings-section";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { FormMessage } from "@/components/form-message";
import { formatNumber } from "@/lib/format-number";
import { formatKstDateTime, todayKstStr } from "@/lib/kst-date";
import { beginSettlement, finishSettlement, previewSettlement, resumeSettlementTargets, settleChunk, undoSettlement, type SettleTarget, type SettlementPreview } from "@/app/(dashboard)/inventory/reconcile/actions";

export type CurrentSettlement = {
  id: string;
  cutoffDate: string;
  productCount: number;
  reducedQuantity: number;
  shortfallLines: number;
  ackRows: number;
  createdAt: string;
  /** 시작만 하고 마무리하지 못한 선언(중간에 멈춤) — [이어서 적용]·[되돌리기]를 보여 준다. */
  running: boolean;
};

const CHUNK = 5; // 한 번의 요청이 시간 제한에 걸리지 않게 품목을 이만큼씩 나눠 정합한다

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
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  // 품목을 CHUNK 개씩 정합하고 마무리까지 한다. 중간에 실패하면 거기서 멈추고 "진행 중"으로 남는다(새로고침 후 [이어서 적용]).
  async function runSettlement(id: string, targets: SettleTarget[], cutoffDate: string) {
    setProgress({ done: 0, total: targets.length });
    for (let i = 0; i < targets.length; i += CHUNK) {
      const res = await settleChunk(id, targets.slice(i, i + CHUNK));
      if ("error" in res) throw new Error(`${res.error} (${formatNumber(i)}/${formatNumber(targets.length)}개 정합 후 멈춤 — 새로고침하고 [이어서 적용]을 눌러 주세요)`);
      setProgress({ done: Math.min(i + CHUNK, targets.length), total: targets.length });
    }
    const fin = await finishSettlement(id, cutoffDate);
    setProgress(null);
    if ("error" in fin) throw new Error(fin.error);
    setMessage({ success: fin.success });
  }

  async function runResume() {
    if (!current) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const res = await resumeSettlementTargets();
      if ("error" in res) throw new Error(res.error);
      await runSettlement(current.id, res.targets, current.cutoffDate);
    } catch (e) {
      setProgress(null);
      setMessage({ error: e instanceof Error ? e.message : "이어서 적용하지 못했습니다." });
    }
    setBusy(false);
  }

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
        {current?.running && (
          <p className="erp-detail-side-note erp-u-danger">
            <b>{current.cutoffDate}</b> 기준일을 적용하다 멈췄습니다 — 일부 품목만 정합된 상태입니다. [이어서 적용]으로 마무리하거나 [기준일 되돌리기]로 취소하세요.
          </p>
        )}
        {current && !current.running && (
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
              {!current?.running && (
                <button type="button" className="erp-btn" disabled={busy || !cutoff} onClick={runPreview}>
                  미리보기
                </button>
              )}
              {current?.running && (
                <button type="button" className="erp-btn erp-btn-primary" disabled={busy} onClick={runResume}>
                  이어서 적용
                </button>
              )}
              {current && (
                <button type="button" className="erp-btn" onClick={() => setConfirmUndo(true)}>
                  기준일 되돌리기
                </button>
              )}
            </div>
            {progress && (
              <p className="erp-detail-side-note" role="status">
                정합 중… {formatNumber(progress.done)} / {formatNumber(progress.total)}개 (창을 닫지 마세요)
              </p>
            )}
            {preview && !current?.running && (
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
              setMessage(undefined);
              const begun = await beginSettlement(cutoff, preview);
              if ("error" in begun) throw new Error(begun.error);
              setPreview(null);
              setUnderstood(false);
              try {
                await runSettlement(begun.id, begun.targets, cutoff);
              } catch (e) {
                setProgress(null);
                throw e;
              }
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
