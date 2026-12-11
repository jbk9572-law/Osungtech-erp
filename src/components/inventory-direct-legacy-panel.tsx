"use client";

import Link from "next/link";
import { formatKstDateTime } from "@/lib/kst-date";
import { FormSection } from "@/components/erp/page-header";
import { ActionButton } from "@/components/inventory-data-check-view";
import { applyLegacyDirectGroups } from "@/app/(dashboard)/inventory/data-check/actions";

export type LegacyDirectPair = {
  purchaseId: string;
  saleId: string;
  purchaseDocNo: number | null;
  saleDocNo: number | null;
  createdAt: string;
  sure: boolean;
};

// 옛 동시등록 정리 — 묶음 번호가 생기기 전에 만든 '매입+매출 동시등록'의 짝을 찾아 보여 주고, 확실한 것만 관리자가 눌러 묶는다(관리자 화면에서만 그린다).
export function InventoryDirectLegacyPanel({ pairs }: { pairs: LegacyDirectPair[] }) {
  if (pairs.length === 0) return null;
  const sure = pairs.filter((p) => p.sure).length;
  const unsure = pairs.length - sure;
  return (
    <FormSection
      tabLabel="옛 동시등록 정리"
      actions={
        sure > 0 ? (
          <ActionButton action={applyLegacyDirectGroups} label={`묶음 번호 붙이기 (${sure}쌍)`} pendingLabel="붙이는 중…" primary />
        ) : undefined
      }
    >
      <p className="erp-detail-side-note">
        예전에 &quot;매입+매출 동시등록&quot;으로 만든 전표는 짝이라는 표시가 없습니다. 같은 시각에 같은 사람이 같은 창고에서 만든 매입·매출 중 품목이 맞고 서로 1:1인 것만 &quot;확실&quot;로 보고,
        묶으면 전표 상세에서 짝 링크와 &quot;둘 다 삭제&quot;를 쓸 수 있습니다. 재고·금액·원가는 바뀌지 않고 이력에 남습니다.
        {unsure > 0 && ` 애매한 ${unsure}건은 자동으로 묶지 않으니 각 전표에서 직접 확인하세요.`}
      </p>
      <div className="erp-grid-wrap">
        <table className="erp-grid">
          <thead>
            <tr>
              <th>만든 시각</th>
              <th>매입</th>
              <th>매출</th>
              <th>판정</th>
            </tr>
          </thead>
          <tbody>
            {pairs.map((p) => (
              <tr key={`${p.purchaseId}-${p.saleId}`}>
                <td>{formatKstDateTime(p.createdAt)}</td>
                <td>
                  <Link href={`/purchases/${p.purchaseId}`} className="erp-u-underline">매입 #{p.purchaseDocNo ?? "?"}</Link>
                </td>
                <td>
                  <Link href={`/sales/${p.saleId}`} className="erp-u-underline">매출 #{p.saleDocNo ?? "?"}</Link>
                </td>
                <td>{p.sure ? "확실" : "애매(자동 제외)"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </FormSection>
  );
}
