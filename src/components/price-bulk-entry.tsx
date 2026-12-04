"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { PriceManageModal } from "@/components/price-manage-modal";
import { formatNumber } from "@/lib/format-number";

// 품목 목록 도구 줄의 [단가 관리] — 단가에 관한 일(판매·매입 단가 바꾸기, 변경 이력·되돌리기)은 이 버튼 하나, 창 하나(PriceManageModal)에서 한다.
// RecordListA 가 체크한 행 id 를 selectedIds 로 넣어 준다(selectionAction). 체크한 품목이 있고 관리자·매니저면 판매단가 탭으로, 아니면 [변경 이력]만 있는 창이 열린다(이력은 누구나 볼 수 있다).
// 좁은 화면에서도 버튼은 보이지만 행 체크가 없으므로 이력만 열린다(모바일에서는 품목 상세 시트의 [단가 관리]를 쓴다).
export function PriceBulkEntry({ selectedIds = [], canEdit }: { selectedIds?: string[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const n = selectedIds.length;
  const editable = canEdit && n > 0;
  const hint = !canEdit ? "단가 변경은 관리자·매니저만 할 수 있습니다(변경 이력은 볼 수 있습니다)" : n === 0 ? "단가를 바꿀 품목은 행 앞의 체크박스로 먼저 고르세요(고르지 않으면 변경 이력만 열립니다)" : undefined;
  return (
    <>
      <button type="button" className={editable ? "erp-btn erp-btn-primary" : "erp-btn"} title={hint} onClick={() => setOpen(true)}>
        단가 관리{n ? ` (${formatNumber(n)})` : ""}
      </button>
      {open &&
        createPortal(
          <PriceManageModal
            target={{ type: "products", productIds: selectedIds, title: `품목 ${formatNumber(n)}개` }}
            kinds={["customer", "supplier"]}
            initialTab={editable ? "customer" : "history"}
            canEdit={canEdit}
            onClose={(changed) => {
              setOpen(false);
              if (changed) router.refresh(); // 기본 판매가 열 등 목록 값을 새로 받는다
            }}
          />,
          document.body,
        )}
    </>
  );
}
