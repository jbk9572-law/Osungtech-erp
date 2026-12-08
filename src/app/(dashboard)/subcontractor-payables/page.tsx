import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { canViewPage } from "@/lib/department-page-access";
import { AccessWall } from "@/components/erp/access-wall";

// 외주비정산은 /subcontractors 목록의 [미정산 있음] 필터로 합쳤다 — 옛 주소(즐겨찾기·대시보드 링크)는 그리로 보낸다. 권한이 없으면 예전처럼 접근 불가 안내.
export default async function SubcontractorPayablesPage() {
  const supabase = await createClient();
  if (!(await canViewPage(supabase, "/subcontractor-payables"))) {
    return <AccessWall title="생산관리 > 외주비정산" message="이 화면은 접근 권한이 있는 부서만 볼 수 있습니다. 필요하다면 관리자에게 요청하세요." backHref="/dashboard" />;
  }
  redirect("/subcontractors?filter=balance");
}
