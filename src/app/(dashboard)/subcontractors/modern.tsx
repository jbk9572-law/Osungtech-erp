import { createClient } from "@/lib/supabase/server";
import { canViewPage } from "@/lib/department-page-access";
import { AccessWall } from "@/components/erp/access-wall";
import { PartyListScreen } from "@/components/grid/party-list-screen";

// 하청업체관리(모던 A형) — 거래처·공급처관리와 같은 목록 틀(PartyListScreen)이다. 외주비 미정산 잔액은 이 목록의 [미정산 있음] 필터와 잔액 열로 합쳤다(예전 외주비정산 화면).
// 본청으로부터 받은 작업 중 일부 공정(예: PCB)을 다시 맡기는 외부 업체이며, 상세에서 포털 계정을 발급하면 업체가 직접 로그인해 배정된 공정을 처리한다.
// 잔액은 "잔액 보기 권한"(/subcontractor-payables)이 있는 계정에만 서버가 계산해 내려보낸다.
export default async function SubcontractorsPage({ searchParams }: { searchParams: Promise<{ q?: string; limit?: string; filter?: string }> }) {
  const supabase = await createClient();
  if (!(await canViewPage(supabase, "/subcontractors"))) {
    return <AccessWall title="생산관리 > 하청업체관리" message="이 화면은 접근 권한이 있는 부서만 볼 수 있습니다. 필요하다면 관리자에게 요청하세요." backHref="/dashboard" />;
  }
  return <PartyListScreen kind="subcontractor" searchParams={searchParams} />;
}
