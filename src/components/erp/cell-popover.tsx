"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEscapeToClose } from "@/lib/use-escape-to-close";

// 표 칸에서 열리는 작은 입력창(비고 ✎, 행 옵션 ⚙, 계산식 fx) 공용 틀 — 칸을 가리지 않고 버튼 바로 아래에 뜨고, 표의 스크롤 영역에 잘리지 않게 body에 띄운다.
// 바깥을 누르거나 Esc를 누르면 닫힌다(Esc는 캡처 단계에서 먼저 소비돼 전표 저장·모달 닫기로 번지지 않는다).
// 바깥을 누를 때 화면을 덮는 투명 막을 쓰지 않는다 — 막이 있으면 첫 번째 줄의 창을 연 채 두 번째 줄의 [⚙]를 눌러도 그 누름이 막에 먹혀 창이 안 뜨고(두 번 눌러야 함), 막 대신 누름이 일어난 자리를 보고 닫기만 하고 누름은 그대로 아래 버튼에 전달한다.
// 창을 연 버튼 자신을 누른 경우(rect 안)는 닫지 않는다 — 버튼의 onClick 이 열고 닫기를 맡는다.
export function CellPopover({
  rect,
  onClose,
  label,
  width = 260,
  children,
}: {
  /** 눌린 버튼의 화면 위치 — 이 아래에 띄운다 */
  rect: DOMRect;
  onClose: () => void;
  /** 접근성 이름(화면 낭독용) */
  label: string;
  width?: number;
  children: ReactNode;
}) {
  useEscapeToClose(true, onClose);
  const popRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onDown(e: PointerEvent) {
      const t = e.target as Node | null;
      if (t && popRef.current?.contains(t)) return;
      if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) return;
      onClose();
    }
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [rect, onClose]);
  const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
  const top = rect.bottom + 4;
  return createPortal(
    <>
      <div ref={popRef} role="dialog" aria-label={label} className="erp-cell-pop" style={{ top, left, width }}>
        {children}
      </div>
    </>,
    document.body,
  );
}
