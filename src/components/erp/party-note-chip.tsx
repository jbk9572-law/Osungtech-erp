"use client";

import { useState } from "react";

/**
 * 거래처 "특이사항"을 입력칸 위 라벨 줄 오른쪽에 한 줄로 보여 주고, 누르면 입력칸 아래에 전체를 펼친다(자리를 차지하지 않는 떠 있는 상자).
 * 예전에는 메모 상자가 입력칸 "아래"에 끼어 들어 같은 줄 다른 칸보다 입력칸이 위로 밀렸다 — 칸 높이를 늘리지 않는 것이 이 부품의 목적이다.
 * 위치(라벨 줄 오른쪽·펼침 상자)는 erp-theme.css 의 .erp-party-note* 한 곳이 정한다. 부모는 position: relative 인 입력칸 래퍼여야 한다.
 */
export function PartyNoteChip({ note }: { note: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="erp-party-note-chip"
        aria-expanded={open}
        title="특이사항 — 누르면 전체 보기"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        <b>특이사항</b> {note}
      </button>
      {open && (
        <div className="erp-party-note-pop" role="note">
          {note}
        </div>
      )}
    </>
  );
}
