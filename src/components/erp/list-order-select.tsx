"use client";

import { listOrderOptions, type ListOrder } from "@/lib/list-order";

// 목록 도구줄의 [보기 순서] 선택 칸 — 매출·매입 같은 전표형 목록이 같이 쓴다. 고르면 바로 조회(주소에 order 가 실린다).
// 입력칸은 form={formId}로 조회 폼에 붙는다(도구줄이 폼 밖 자리에 그려질 수 있음 — list-filter-bar 와 같은 방식).
export function ListOrderSelect({ formId, value, partyLabel }: { formId: string; value: ListOrder; partyLabel: string }) {
  return (
    <span className="erp-fb-period">
      <span className="erp-fb-label">보기 순서</span>
      <select
        name="order"
        form={formId}
        className="erp-input"
        defaultValue={value}
        aria-label="보기 순서"
        onChange={() => (document.getElementById(formId) as HTMLFormElement | null)?.requestSubmit()}
      >
        {listOrderOptions(partyLabel).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}
