"use client";

import { isStaleDeployError, STALE_DEPLOY_MESSAGE } from "@/lib/stale-deploy";
import { useState, type ReactNode } from "react";
import { ModalOverlay } from "@/components/erp/modal-overlay";

// "~할까요?" 확인 창 — 엑셀 받기·모두 확인 같은 예/아니오 용도의 공용 부품(개발헌법 3번). 화면마다 .erp-confirm 마크업을 따로 쓰지 않는다.
// onConfirm이 던지면(Error) 그 메시지를 창 안에 보여 주고 [다시 …]로 바뀐다. 끝나면 스스로 닫는다.
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  retryLabel,
  busyLabel = "처리 중…",
  onConfirm,
  onClose,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  /** 실패한 뒤 확인 버튼에 쓰는 글(없으면 confirmLabel) */
  retryLabel?: string;
  busyLabel?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError(isStaleDeployError(e) ? STALE_DEPLOY_MESSAGE : e instanceof Error ? e.message : "처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalOverlay onClose={() => (busy ? undefined : onClose())} sheet>
      <div className="erp-confirm">
        <h3 className="erp-confirm-title">{title}</h3>
        <p className="erp-confirm-body">{body}</p>
        {error && (
          <p className="erp-confirm-error" role="alert">
            {error}
          </p>
        )}
        <div className="erp-confirm-actions">
          <button type="button" className="erp-btn" onClick={onClose} disabled={busy}>
            취소
          </button>
          <button type="button" className="erp-btn erp-btn-primary" onClick={run} disabled={busy} autoFocus>
            {busy ? busyLabel : error ? (retryLabel ?? confirmLabel) : confirmLabel}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
}
