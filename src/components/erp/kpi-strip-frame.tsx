import type { ReactNode } from "react";

// 요약(KPI 타일 + 분포 막대)을 담는 틀 — 얇은 한 줄 띠(.erp-kpi-band). 미수금/미지급금/외주비정산이 같이 쓴다.
export function KpiStripFrame({ children }: { children: ReactNode }) {
  return <div className="erp-kpi-band">{children}</div>;
}
