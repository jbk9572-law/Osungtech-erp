// 입력칸 상태 표시 — 필수인데 비어 있으면 "필수" 꼬리표(erp-field-req-empty), 채워졌으면 작은 ✓(erp-field-ok). 선택 칸은 아무 표시도 없다.
// 색만으로 구분하지 않도록 꼬리표 글자를 함께 쓴다. 규칙은 erp-theme.css 의 ".erp-field-req-empty / .erp-field-ok" 한 곳에 있다.
export function fieldStateClass(required: boolean, filled: boolean): string {
  if (!required) return "";
  return filled ? "erp-field-ok" : "erp-field-req-empty";
}
