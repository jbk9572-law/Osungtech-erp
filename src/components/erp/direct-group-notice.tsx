import Link from "next/link";
import { PageGuide } from "@/components/erp/page-guide";
import { DeleteButton } from "@/components/delete-button";
import { deleteDirectGroup } from "@/app/(dashboard)/sales/actions";

// 직납(매입+매출 동시등록)으로 만든 전표의 상세 화면 공용 안내 — 짝 전표 링크와 "둘 다 삭제".
// 매출·매입 상세가 똑같이 쓴다(한쪽만 지우는 일반 [삭제]는 그대로 남는다).
export type DirectMate = { id: string; docNo: number | null };

export function DirectGroupNotice({
  side,
  groupId,
  mate,
  allowManage,
}: {
  side: "sale" | "purchase";
  groupId: string | null;
  mate: DirectMate | null;
  allowManage: boolean;
}) {
  if (!groupId) return null;
  const mateKind = side === "sale" ? "매입" : "매출";
  const mateHref = side === "sale" ? `/purchases/${mate?.id}` : `/sales/${mate?.id}`;
  if (!mate) {
    return (
      <PageGuide tone="info">
        직납으로 만든 전표입니다. 짝이던 {mateKind} 전표는 이미 삭제됐습니다.
      </PageGuide>
    );
  }
  return (
    <PageGuide tone="info">
      <span className="erp-u-inline-flex erp-u-items-center erp-u-gap-8 erp-u-wrap">
        <span>
          직납 묶음 — 짝 전표: <Link href={mateHref} className="erp-u-underline">{mateKind} #{mate.docNo ?? "?"}</Link>. 한쪽만 삭제하면 다른 쪽은 남습니다.
        </span>
        {allowManage && (
          <DeleteButton
            action={deleteDirectGroup}
            id={groupId}
            label="직납 묶음 삭제(둘 다)"
            shortcut={false}
            confirmMessage="매입·매출 두 전표를 모두 삭제하시겠습니까? 재고 수량이 자동으로 되돌아갑니다."
          />
        )}
      </span>
    </PageGuide>
  );
}
