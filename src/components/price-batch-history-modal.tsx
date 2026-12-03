"use client";

import { useEffect, useState } from "react";
import { ModalOverlay } from "@/components/erp/modal-overlay";
import { FormMessage } from "@/components/form-message";
import { loadPriceBatches, undoPriceChanges } from "@/lib/party-price-actions";
import { PRICE_KIND, type BatchRecord, type PriceKind } from "@/lib/party-price-kind";
import { formatKstDateTime } from "@/lib/kst-date";
import { formatNumber } from "@/lib/format-number";

// [단가 일괄 변경 이력] — 번호별로 되돌린다. 되돌리기는 "그 뒤 다른 변경이 없는 줄"만 원래 단가로 복구하고, 그 뒤 바뀐 줄은 건드리지 않고 알려 준다(DB 함수 undo_price_batch).
export function PriceBatchHistoryModal({ kind, canEdit, onClose }: { kind: PriceKind; canEdit: boolean; onClose: (changed: boolean) => void }) {
  const k = PRICE_KIND[kind];
  const [rows, setRows] = useState<BatchRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();

  const load = () =>
    loadPriceBatches(kind).then((r) => {
      if (!r) return setError(true);
      setRows(r);
    });
  useEffect(() => {
    let alive = true;
    loadPriceBatches(kind).then((r) => {
      if (!alive) return;
      if (!r) return setError(true);
      setRows(r);
    });
    return () => {
      alive = false;
    };
  }, [kind]);

  async function undo(id: string) {
    setBusy(true);
    const r = await undoPriceChanges(kind, id).catch(() => ({ error: "되돌리지 못했습니다." }) as { error: string });
    setBusy(false);
    setConfirmId(null);
    if ("error" in r) return setMessage({ error: r.error });
    setChanged(true);
    setMessage({ success: `${formatNumber(r.restored)}줄을 되돌렸습니다.${r.skipped ? ` ${formatNumber(r.skipped)}줄은 그 뒤 바뀌었거나 이미 반영돼 그대로 둡니다.` : ""}` });
    void load();
  }

  return (
    <ModalOverlay onClose={() => (busy ? undefined : onClose(changed))} size="lg">
      <div className="erp-modal-title">
        {k.priceLabel} 일괄 변경 이력
        <button type="button" className="erp-modal-close" onClick={() => onClose(changed)} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="erp-modal-body">
        {error ? (
          <p className="erp-u-danger">이력을 불러오지 못했습니다.</p>
        ) : !rows ? (
          <p className="erp-u-muted">불러오는 중…</p>
        ) : (
          <>
            <div className="erp-grid-wrap">
              <table className="erp-grid erp-price-edit-grid">
                <thead>
                  <tr>
                    <th>번호</th>
                    <th>일시</th>
                    <th>작업자</th>
                    <th>내용</th>
                    <th>메모</th>
                    <th>상태</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.id}>
                      <td>#{b.batchNo}</td>
                      <td>{formatKstDateTime(b.createdAt, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</td>
                      <td>{b.createdByName ?? "-"}</td>
                      <td>
                        {[b.appliedCount ? `즉시 ${formatNumber(b.appliedCount)}` : "", b.scheduledCount ? `예약 ${formatNumber(b.scheduledCount)}` : "", b.baseCount ? `기본가 ${formatNumber(b.baseCount)}` : ""].filter(Boolean).join(" · ")}
                      </td>
                      <td>{b.memo ?? ""}</td>
                      <td>{b.undoneAt ? <span className="erp-badge">되돌림{b.undoSkipped ? ` (${formatNumber(b.undoSkipped)}줄은 그 뒤 바뀌어 유지)` : ""}</span> : <span className="erp-badge">적용됨</span>}</td>
                      <td>
                        {canEdit && !b.undoneAt &&
                          (confirmId === b.id ? (
                            <button type="button" className="erp-btn erp-btn-sm erp-btn-primary" disabled={busy} onClick={() => void undo(b.id)}>
                              {busy ? "되돌리는 중…" : "정말 되돌리기"}
                            </button>
                          ) : (
                            <button type="button" className="erp-btn erp-btn-sm" disabled={busy} onClick={() => setConfirmId(b.id)}>
                              되돌리기
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={7} className="erp-grid-empty">
                        아직 일괄 변경 기록이 없습니다.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="erp-u-muted erp-u-mt-8">되돌리기는 그 뒤 다른 변경이 없는 줄만 원래 단가로 복구하고, 그 뒤에 바뀐 줄은 건드리지 않고 알려 줍니다. 한 번만 할 수 있으며 관리자·매니저만 사용할 수 있습니다.</p>
            <FormMessage state={message} />
          </>
        )}
      </div>
    </ModalOverlay>
  );
}
