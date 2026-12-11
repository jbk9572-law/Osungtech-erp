"use client";

import { useActionState, useRef, useState } from "react";
import type { FormState } from "@/components/form-message";
import { FormMessage } from "@/components/form-message";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { useConfirmCode } from "@/lib/use-confirm-code";

// 단순 confirm() 팝업은 Enter 한 번으로 그냥 넘어갈 수 있어, 되돌릴 수
// 없는 삭제 앞에서는 직접 입력해야 버튼이 눌리는 단계를 둔다. 매번 새로
// 뽑는 임의 4자리 코드를 입력하는 방식 — 일괄삭제 확인 바(BulkDeleteBar)
// 와 동일해서, 화면마다 확인 방식이 달라 헷갈리는 일이 없다. F6은 이제
// 즉시 삭제가 아니라 이 확인 입력창을 여는 동작으로 바뀐다.
export function DeleteButton({
  action,
  id,
  confirmMessage = "정말 삭제하시겠습니까?",
  label = "삭제",
  shortcut = true,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  id: string;
  confirmMessage?: string;
  label?: string;
  // 같은 화면에 삭제 버튼이 둘일 때(매입·매출 묶음 삭제) 하나만 F6을 받게 한다.
  shortcut?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [confirming, setConfirming] = useState(false);
  const { code, confirmText, setConfirmText, confirmMatches, regenerate, reset } = useConfirmCode();
  const openRef = useRef<HTMLButtonElement>(null);
  useKeyShortcut(shortcut ? "F6" : "__none__", openRef);

  if (!confirming) {
    return (
      <button
        ref={openRef}
        type="button"
        onClick={() => {
          regenerate();
          setConfirming(true);
        }}
        className="erp-btn erp-btn-danger erp-act-remove"
      >
        {shortcut ? `F6 ${label}` : label}
      </button>
    );
  }

  return (
    <form
      action={formAction}
      className="flex flex-wrap items-center gap-2 rounded-sm border p-2 text-sm erp-u-bc-border erp-u-bg-selected erp-act-remove"
    >
      <input type="hidden" name="id" value={id} />
      <span className="erp-u-danger">{confirmMessage}</span>
      <label className="erp-u-items-center erp-u-gap-6 erp-u-inline-flex">
        확인 코드 <strong>{code}</strong> 입력
        <input
          type="text"
          inputMode="numeric"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          className="erp-input erp-u-h-24 erp-u-pad-0-6 erp-u-text-sm"
          style={{ width: 56 }}
          aria-label={`삭제를 확인하려면 ${code}를 입력하세요`}
          autoFocus
        />
      </label>
      <button
        type="submit"
        disabled={pending || !confirmMatches}
        className="erp-btn erp-btn-danger erp-u-minw-0"
      >
        {pending ? (
          <>
            <span className="erp-spinner" aria-hidden /> 삭제 중...
          </>
        ) : (
          "삭제"
        )}
      </button>
      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          reset();
        }}
        className="erp-btn erp-u-minw-0"
      >
        취소
      </button>
      <FormMessage state={state} />
    </form>
  );
}
