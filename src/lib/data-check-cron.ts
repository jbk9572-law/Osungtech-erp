import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAllChannel } from "@/lib/messenger-all-channel";
import { fetchAllRows } from "@/lib/fetch-all-rows";

export type DataCheckCronResult = { checked: number; withProblems: number; alerted: number; skipped: number; failed: number; remaining: number };

// 매일 새벽 자동 데이터 점검 — 회사마다 DB 함수(run_data_checks_for_tenant, 마이그레이션 293)를 돌려 결과를 이력에 남기고,
// "문제가 새로 생겼거나 건수가 달라졌을 때만" 메신저 전체 채널에 시스템봇으로 한 줄 알린다(매일 같은 알림이 반복되면 무시하게 되므로).
// 문제가 없으면 아무 알림도 올리지 않는다. 한 번의 호출이 길어지지 않게 시간 예산을 두고, 못 한 회사는 remaining 으로 알려 다음 호출이 이어받는다.
export async function runDataChecksForAllTenants(budgetMs = 40_000): Promise<DataCheckCronResult> {
  const admin = createAdminClient();
  const started = Date.now();
  const result: DataCheckCronResult = { checked: 0, withProblems: 0, alerted: 0, skipped: 0, failed: 0, remaining: 0 };

  const tenants = await fetchAllRows<{ id: string }>((from, to) =>
    admin.from("tenants").select("id").is("disabled_at", null).order("id", { ascending: true }).range(from, to),
  );

  // 오늘(최근 20시간 안) 이미 자동 검사한 회사는 건너뛴다 — 같은 날 크론이 두 번 불려도 중복 실행하지 않는다.
  const since = new Date(Date.now() - 20 * 3600_000).toISOString();
  const recent = await fetchAllRows<{ id: string; tenant_id: string }>((from, to) =>
    admin.from("data_check_runs").select("id, tenant_id").eq("trigger_kind", "auto").gte("run_at", since).order("id", { ascending: true }).range(from, to),
  );
  const done = new Set(recent.map((r) => r.tenant_id));

  const todo = tenants.filter((t) => !done.has(t.id));
  result.skipped = tenants.length - todo.length;

  for (let i = 0; i < todo.length; i++) {
    if (Date.now() - started > budgetMs) {
      result.remaining = todo.length - i;
      break;
    }
    const tenantId = todo[i].id;
    const { data: runId, error: runError } = await admin.rpc("run_data_checks_for_tenant", { p_tenant: tenantId });
    if (runError) {
      console.error("자동 데이터 점검 실패:", tenantId, runError.message);
      result.failed += 1;
      continue;
    }
    if (!runId) {
      result.skipped += 1; // 관리자가 없는 회사 등 — 점검할 신분이 없다
      continue;
    }
    result.checked += 1;

    const { data: run } = await admin.from("data_check_runs").select("problem_count, is_demo, run_at").eq("id", runId).single();
    if (!run || run.problem_count <= 0) continue;
    result.withProblems += 1;

    const { data: prev } = await admin
      .from("data_check_runs")
      .select("problem_count")
      .eq("tenant_id", tenantId)
      .eq("is_demo", run.is_demo)
      .eq("trigger_kind", "auto")
      .lt("run_at", run.run_at)
      .order("run_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (prev && prev.problem_count === run.problem_count) continue; // 어제와 같은 문제 — 다시 알리지 않는다

    const channelId = await resolveAllChannel(admin, tenantId, run.is_demo);
    if (!channelId) continue;
    const { error: msgError } = await admin.from("messenger_messages").insert({
      channel_id: channelId,
      sender_id: null,
      content: `🔎 [데이터 점검] 문제 ${run.problem_count}건이 발견됐습니다 — 재고관리 > 데이터 점검에서 확인해주세요.`,
    });
    if (msgError) {
      console.error("데이터 점검 알림 전송 실패:", msgError.message);
      continue;
    }
    result.alerted += 1;
  }
  return result;
}
