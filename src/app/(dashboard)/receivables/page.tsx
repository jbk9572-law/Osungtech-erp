import { createClient } from "@/lib/supabase/server";
import { PartyListScreen } from "@/components/grid/party-list-screen";
import { canViewPage } from "@/lib/department-page-access";
import { AccessWall } from "@/components/erp/access-wall";

// 거래처·공급처 목록과 같은 표·패널을 "잔액이 있는 곳만" 보여 준다(중복 화면 통합).
export default async function ReceivablesPage({ searchParams }: { searchParams: Promise<{ q?: string; limit?: string }> }) {
  const supabase = await createClient();

  if (!(await canViewPage(supabase, "/receivables"))) {
    return (
      <AccessWall
        title="거래처관리 > 미수금현황"
        message="이 화면은 접근 권한이 있는 부서만 볼 수 있습니다. 필요하다면 관리자에게 요청하세요."
        backHref="/dashboard"
      />
    );
  }

  return <PartyListScreen kind="customer" mode="balance" searchParams={searchParams} />;
}
