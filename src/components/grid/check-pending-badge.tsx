import { GridBadge } from "@/components/grid/badge";

// 미리 입력한 전표의 날짜가 됐는데 아직 확인하지 않은 줄의 딱지 — 매출·매입 목록(표·카드)이 같이 쓴다.
export function CheckPendingBadge() {
  return <GridBadge tone="warn">확인 대기</GridBadge>;
}
