"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ModalOverlay } from "@/components/erp/modal-overlay";
import { useThemeFeatures } from "@/lib/erp-theme-features";

// 좁은 화면(카드 목록)에서 카드를 누르면 "읽기 전용 상세"가 아래에서 올라오는 공용 시트 — PC의 오른쪽 상세 패널과 같은 내용(DetailSideShell)을 그대로 쓴다.
// 예전에는 카드가 곧바로 상세·수정 겸용 페이지로 이동해서, 보려던 건데 입력칸이 열려 수정 화면처럼 보였다(수정은 시트의 [수정] 버튼으로만 간다).
// 거래처·공급처(PartyListA)와 견적·품목·하청 등(RecordListA)의 카드가 모두 이 부품을 쓴다. 클래식 테마는 동결이라 기존 이동 방식 그대로 둔다.

/** 카드를 시트로 여는 화면인지 — 모던 테마만. */
export function useSheetCards(): boolean {
  return useThemeFeatures().listSidePanel;
}

/** 카드 한 장 — 시트 모드면 누름 버튼, 아니면 기존처럼 이동 링크. 안쪽 내용은 화면이 넘긴다. */
export function SheetCard({ href, onOpen, className, children }: { href: string; onOpen: (() => void) | null; className?: string; children: ReactNode }) {
  const cls = `erp-row-card${className ? ` ${className}` : ""}`;
  if (!onOpen) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className={`${cls} erp-row-card-btn`} onClick={onOpen}>
      {children}
    </button>
  );
}

/** children = 패널 내용(DetailSideShell 또는 그것을 그리는 BalanceSidePanel) — 화면이 PC 패널에 넘기던 것을 그대로 넘긴다. */
export function MobileDetailSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <ModalOverlay sheet onClose={onClose}>
      <div className="erp-sheet-grab" aria-hidden />
      <button type="button" className="erp-sheet-close" aria-label="닫기" onClick={onClose}>
        ✕
      </button>
      {children}
    </ModalOverlay>
  );
}
