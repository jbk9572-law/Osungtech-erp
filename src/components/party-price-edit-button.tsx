"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { PriceEditModal } from "@/components/price-edit-modal";
import type { PriceKind } from "@/lib/party-price-kind";

// 거래처/공급처 상세의 [품목 전체 단가 일괄 변경] — 이 거래처(공급처)의 등록 품목 전체를 한 표에서 편집한다. 품목 쪽 편집 창과 같은 부품·같은 저장 함수.
export function PartyPriceEditButton({ kind, partyId, partyName }: { kind: PriceKind; partyId: string; partyName: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" className="erp-btn" onClick={() => setOpen(true)}>
        품목 전체 단가 일괄 변경
      </button>
      {open && createPortal(
        <PriceEditModal
          kind={kind}
          target={{ type: "party", partyId, partyName }}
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
