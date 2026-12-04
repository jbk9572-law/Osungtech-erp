"use client";

import type { ReactNode } from "react";

// 둘 이상 중 하나를 고르는 선택 카드(라디오) — 예정 전표 확인 창·단가 관리 창의 "무엇을 하시겠어요?"가 같이 쓴다. 화면마다 .erp-confirm-choice 마크업을 따로 조립하지 않는다(개발헌법 3번).
// 선택된 카드는 테두리·배경이 바뀐다. sub 는 제목 아래 보조 설명(없으면 생략).
export function ChoiceCard({ name, checked, onChange, title, sub }: { name: string; checked: boolean; onChange: () => void; title: ReactNode; sub?: ReactNode }) {
  return (
    <label className={`erp-confirm-choice${checked ? " on" : ""}`}>
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      <span>
        <b>{title}</b>
        {sub ? <span className="erp-confirm-choice-sub">{sub}</span> : null}
      </span>
    </label>
  );
}
