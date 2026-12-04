"use client";

import { useCallback, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { ListPageHeader } from "@/components/erp/page-header";
import { ModalOverlay } from "@/components/erp/modal-overlay";
import { PriceBatchHistoryPanel } from "@/components/price-batch-history-panel";
import { PriceEditPane, type PriceEditTarget } from "@/components/price-edit-pane";
import { PRICE_KIND, type PriceKind } from "@/lib/party-price-kind";

export type PriceTab = PriceKind | "history";

// [단가 관리] — 단가에 관한 모든 일(판매단가·매입단가 바꾸기, 변경 이력·되돌리기)을 이 창 하나에서 한다(진입점이 여러 개라 헷갈린다는 지적).
// 품목 쪽(목록 도구줄·품목 패널)은 판매단가·매입단가 탭 둘 다, 거래처(공급처) 상세는 그 한 가지 탭만 보인다. 단가를 바꿀 수 없는 사람(직원)·고른 품목이 없을 때는 [변경 이력]만 보인다.
// 탭을 옮기면 저장하지 않은 입력은 사라지므로 바꾼 줄이 있으면 먼저 한 번 확인한다. 이력에서 되돌리면 다른 탭의 단가가 달라지므로 그 탭들은 새로 불러온다.
export function PriceManageModal({ target, kinds, initialTab, canEdit, onClose }: { target: PriceEditTarget; kinds: PriceKind[]; initialTab: PriceTab; canEdit: boolean; onClose: (changed: boolean) => void }) {
  const editable = canEdit && (target.type === "party" || target.productIds.length > 0);
  const tabs: PriceTab[] = [...(editable ? kinds : []), "history"];
  const [tab, setTab] = useState<PriceTab>(tabs.includes(initialTab) ? initialTab : tabs[0]);
  const [heading, setHeading] = useState("");
  const [epoch, setEpoch] = useState(0);
  const [pendingTab, setPendingTab] = useState<{ tab: PriceTab; rows: number } | null>(null);
  const dirtyRef = useRef(0);
  const changedRef = useRef(false);
  const onDirty = useCallback((n: number) => {
    dirtyRef.current = n;
  }, []);
  const onHeading = useCallback((h: string) => setHeading(h), []);

  const go = (next: PriceTab) => {
    if (next === tab) return;
    if (dirtyRef.current > 0) return setPendingTab({ tab: next, rows: dirtyRef.current });
    dirtyRef.current = 0;
    setTab(next);
  };
  const close = () => onClose(changedRef.current);
  const title = target.type === "party" ? target.partyName : heading || target.title;
  const subtitle = target.type === "party" ? `${kinds[0] === "supplier" ? "공급처" : "거래처"} 단가 관리` : "단가 관리";

  return (
    <ModalOverlay onClose={close} size="lg">
      {/* 수정·상세 등 등록 모달과 같은 틀 — 파란 제목줄 대신 위 브랜드색 테두리 + 떠 있는 ✕ + 본문 맨 위 제목(공용 ListPageHeader) */}
      <button type="button" className="erp-modal-window-close" onClick={close} aria-label="닫기">
        ✕
      </button>
      <div className="erp-price-edit-head">
        <ListPageHeader title={title} description={subtitle} />
      </div>
      <div className="erp-subtabs" role="tablist" aria-label="단가 관리 종류">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`erp-subtab${tab === t ? " active" : ""}`} onClick={() => go(t)}>
            {t === "history" ? "변경 이력" : PRICE_KIND[t].priceLabel}
          </button>
        ))}
      </div>
      {tab === "history" ? (
        <PriceBatchHistoryPanel
          kinds={kinds}
          canEdit={canEdit}
          onChanged={() => {
            changedRef.current = true;
            setEpoch((n) => n + 1);
          }}
        />
      ) : (
        <PriceEditPane
          key={`${tab}-${epoch}`}
          kind={tab}
          target={target}
          onHeading={onHeading}
          onDirty={onDirty}
          onDone={(changed) => {
            if (changed) changedRef.current = true;
            close();
          }}
        />
      )}
      {pendingTab && (
        <ConfirmDialog
          title="저장하지 않은 변경이 있습니다"
          body={`바꾼 ${pendingTab.rows}줄이 아직 저장되지 않았습니다. 탭을 옮기면 입력한 내용이 사라집니다.`}
          confirmLabel="옮기기"
          onConfirm={async () => {
            dirtyRef.current = 0;
            setTab(pendingTab.tab);
          }}
          onClose={() => setPendingTab(null)}
        />
      )}
    </ModalOverlay>
  );
}
