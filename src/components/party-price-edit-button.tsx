"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { PriceManageModal } from "@/components/price-manage-modal";
import type { PriceKind } from "@/lib/party-price-kind";

// 거래처/공급처 상세의 [단가 관리] — 이 거래처(공급처)의 등록 품목 전체를 한 표에서 편집하고 변경 이력도 같은 창에서 본다. 품목 쪽과 같은 창·같은 저장 함수.
export function PartyPriceEditButton({ kind, partyId, partyName, canEdit = true }: { kind: PriceKind; partyId: string; partyName: string; canEdit?: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" className="erp-btn" onClick={() => setOpen(true)}>
        단가 관리
      </button>
      {open && createPortal(
        <PriceManageModal
          target={{ type: "party", partyId, partyName }}
          kinds={[kind]}
          initialTab={canEdit ? kind : "history"}
          canEdit={canEdit}
          onClose={(changed) => {
            setOpen(false);
            if (changed) router.refresh();
          }}
        />,
        document.body,
      )}
    </>
  );
}
