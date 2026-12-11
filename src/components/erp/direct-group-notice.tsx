import Link from "next/link";
import { PageGuide } from "@/components/erp/page-guide";
import { UnlinkDirectButton } from "@/components/erp/direct-group-controls";

// 매입+매출 동시등록으로 만든 전표의 상세 화면 공용 안내 — 짝 전표 링크, [묶음 수정], [묶음 해제].
// 삭제는 헤더의 [삭제](DirectAwareDelete)가 짝을 알고 묻는다. 매출·매입 상세가 똑같이 쓴다.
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
        <span className="erp-u-inline-flex erp-u-items-center erp-u-gap-8 erp-u-wrap">
          <span>매입·매출을 같이 등록한 전표입니다. 짝이던 {mateKind} 전표는 이미 삭제됐습니다.</span>
          {/* 짝이 없어도 묶음 표시는 남아 있어 수정이 막힐 수 있다 — 해제하면 일반 전표로 자유롭게 수정·삭제된다. */}
          {allowManage && <UnlinkDirectButton groupId={groupId} />}
        </span>
      </PageGuide>
    );
  }
  return (
    <PageGuide tone="info">
      <span className="erp-u-inline-flex erp-u-items-center erp-u-gap-8 erp-u-wrap">
        <span>
          매입·매출 묶음 — 짝 전표: <Link href={mateHref} className="erp-u-underline">{mateKind} #{mate.docNo ?? "?"}</Link>. 한쪽만 삭제하면 다른 쪽은 남습니다.
        </span>
        {allowManage && (
          <>
            <Link href={`/purchases/new?replace_group=${groupId}`} className="erp-btn">묶음 수정</Link>
            <UnlinkDirectButton groupId={groupId} />
          </>
        )}
      </span>
    </PageGuide>
  );
}
