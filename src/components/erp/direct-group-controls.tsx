"use client";

import { useActionState, useRef, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { FormMessage, type FormState } from "@/components/form-message";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { deleteDirectGroup, unlinkDirectGroup } from "@/app/(dashboard)/sales/actions";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/**
 * 직납(매입+매출 동시등록) 전표의 [삭제] — 짝 전표를 알고 묻는다.
 *  · 짝이 없거나 묶음이 아닌 전표: 기존 [삭제]와 똑같이 동작한다.
 *  · 매입 쪽: 출고가 이미 나가 있어 매입만 지우는 길은 DB 가 막으므로 [둘 다 삭제]만 보여 준다.
 *  · 매출 쪽: [둘 다 삭제] 또는 [매출만 삭제](매입은 일반 재고 입고로 남는다).
 * 확인 코드 입력은 각 삭제 버튼(DeleteButton)이 그대로 맡는다 — 화면마다 확인 방식이 달라지지 않게.
 */
export function DirectAwareDelete({
  side,
  id,
  groupId,
  mate,
  plainAction,
  plainConfirmMessage,
}: {
  side: "sale" | "purchase";
  id: string;
  groupId: string | null;
  mate: { docNo: number | null } | null;
  plainAction: Action;
  plainConfirmMessage: string;
}) {
  const [open, setOpen] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  useKeyShortcut(groupId && mate ? "F6" : "__none__", openRef);

  if (!groupId || !mate) {
    return <DeleteButton action={plainAction} id={id} confirmMessage={plainConfirmMessage} />;
  }
  const mateKind = side === "sale" ? "매입" : "매출";
  if (!open) {
    return (
      <button ref={openRef} type="button" className="erp-btn erp-btn-danger erp-act-remove" onClick={() => setOpen(true)}>
        F6 삭제
      </button>
    );
  }
  return (
    <div className="erp-direct-delete-choices erp-act-remove" role="group" aria-label="묶음 전표 삭제 방법">
      <span className="erp-u-danger erp-u-text-compact">
        {mateKind} #{mate.docNo ?? "?"}과 매입·매출 묶음입니다. {mateKind}도 같이 삭제할까요?
      </span>
      <DeleteButton
        action={deleteDirectGroup}
        id={groupId}
        label="둘 다 삭제"
        shortcut={false}
        confirmMessage="매입·매출 두 전표를 모두 삭제합니다. 재고 수량이 자동으로 되돌아갑니다."
      />
      {side === "sale" && (
        <DeleteButton
          action={plainAction}
          id={id}
          label="매출만 삭제"
          shortcut={false}
          confirmMessage="이 매출만 삭제합니다. 짝 매입은 일반 재고 입고로 남고, 매입·매출 묶음은 끊어집니다."
        />
      )}
      {side === "purchase" && (
        <span className="erp-u-muted erp-u-text-xs">짝 매출이 이 입고분을 쓰고 있어 매입만 삭제할 수는 없습니다(매출을 먼저 삭제하거나 둘 다 삭제).</span>
      )}
      <button type="button" className="erp-btn" onClick={() => setOpen(false)}>
        취소
      </button>
    </div>
  );
}

/** 매입·매출 묶음 해제 — 두 전표는 그대로 두고 연결만 끊는다(삭제보다 안전한 탈출구). 한 번 더 확인한다. */
export function UnlinkDirectButton({ groupId }: { groupId: string }) {
  const [state, formAction, pending] = useActionState(unlinkDirectGroup, undefined);
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className="erp-btn" onClick={() => setConfirming(true)}>
        묶음 해제
      </button>
    );
  }
  return (
    <form action={formAction} className="erp-u-inline-flex erp-u-items-center erp-u-gap-8 erp-u-wrap">
      <input type="hidden" name="id" value={groupId} />
      <span>묶음만 해제합니다. 매입·매출 두 전표와 재고는 그대로 남습니다.</span>
      <button type="submit" disabled={pending} className="erp-btn erp-btn-primary">
        {pending ? "해제 중..." : "해제"}
      </button>
      <button type="button" className="erp-btn" onClick={() => setConfirming(false)}>
        취소
      </button>
      <FormMessage state={state} />
    </form>
  );
}
