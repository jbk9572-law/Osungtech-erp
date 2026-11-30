"use client";

import { useMemo, useState } from "react";
import { ShareImagePreview } from "@/components/erp/share-image-preview";
import { buildTodoShareModel, type TodoShareRow } from "@/lib/todo-share";

// 할일 목록 위 [공유] — 거래처 발주 등을 할일에 적어 두고, 열린 미리보기 창에서 공유할 할일·품목을 체크로 골라 이미지·글로 복사한다.
export function TodoShareButton({ rows, today }: { rows: TodoShareRow[]; today: string }) {
  const [open, setOpen] = useState(false);
  const model = useMemo(() => buildTodoShareModel(rows, today), [rows, today]);
  if (model.entries.length === 0) return null;
  return (
    <>
      <button type="button" className="erp-btn erp-btn-sm" onClick={() => setOpen(true)} title="할일 여러 건을 체크해서 공유 이미지·글로 복사">
        공유
      </button>
      {open && <ShareImagePreview model={model} onClose={() => setOpen(false)} />}
    </>
  );
}
