"use client";

import { useEffect, useRef } from "react";

// 표 머리글의 "전체 선택" 체크박스 — 지금 화면에 보이는(검색·필터가 끝난) 줄 전체를 한 번에 켜고 끈다. 일부만 선택돼 있으면 가운데 표시(indeterminate).
// 체크박스가 있는 표 목록(PartyListA·RecordListA)이 같이 쓴다 — 화면마다 따로 만들지 않는다.
export function SelectAllCheckbox({ ids, selected, onChange }: { ids: string[]; selected: Set<string>; onChange: (ids: string[], on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const count = ids.filter((id) => selected.has(id)).length;
  const all = ids.length > 0 && count === ids.length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && !all;
  }, [count, all]);
  return <input ref={ref} type="checkbox" checked={all} disabled={ids.length === 0} onChange={(e) => onChange(ids, e.target.checked)} onClick={(e) => e.stopPropagation()} aria-label={`화면의 ${ids.length}건 전체 선택`} title={`화면의 ${ids.length}건 전체 선택`} />;
}
