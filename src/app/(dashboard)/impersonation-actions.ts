"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { refreshLayout } from "@/lib/layout-cache";
import { recordServerError } from "@/lib/server-error-log";

// ErpShell의 "이 회사를 대신 보는 중" 배너(migration 225)에 있는 나가기
// 버튼이 호출한다. 플랫폼 운영자가 아닌 사람이 눌러도(배너 자체가 안
// 뜨므로 정상적으론 일어나지 않지만) stop_tenant_impersonation() RPC는
// "들어가 있는 게 없으면 조용히 아무 일도 안 함"이라 안전하다.
export async function stopTenantImpersonation() {
  const supabase = await createClient();
  const { error } = await supabase.rpc("stop_tenant_impersonation");
  // 배너엔 에러 메시지를 보여줄 자리가 없다 — 실패해도 일단 플랫폼
  // 관리자 화면으로는 보내고(멈춰 있지 않게), 원인은 서버 로그로 남긴다.
  if (error) {
    console.error("stop_tenant_impersonation 실패:", error.message);
    await recordServerError(new Error(`회사 전환 해제 실패: ${error.message}`), { path: "tenant_impersonation_stop", routePath: "tenant_impersonation_stop", routeType: "action" });
  }
  // 나간 뒤 다시 /dashboard로 돌아갈 때(로고 클릭 등) 라우터 캐시가
  // 방금 보고 있던(대신 보던 회사) 레이아웃을 재사용하지 않게, startTenant
  // Impersonation과 같은 이유로 먼저 무효화한다.
  refreshLayout();
  redirect("/platform-admin");
}
