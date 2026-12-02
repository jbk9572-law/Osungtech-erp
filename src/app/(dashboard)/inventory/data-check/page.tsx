import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import {
  InventoryDataCheckView,
  type CheckDetail,
  type CheckHistoryRow,
  type CheckRun,
  type CheckSummary,
} from "@/components/inventory-data-check-view";
import { StockTimelinePanel, type StockTimelineStats } from "@/components/stock-timeline-panel";
import { InventoryDirectLegacyPanel, type LegacyDirectPair } from "@/components/inventory-direct-legacy-panel";
import { createClient } from "@/lib/supabase/server";
import { getCurrentActor } from "@/lib/current-actor";
import { isoDaysAgo } from "@/lib/kst-date";

const KIND_LABEL = { auto: "자동", manual: "수동", fix: "바로잡기" } as const;

// 데이터 점검 — 재고·전표·원가·세금계산서·수금/지급 기록이 서로 맞는지 20가지를 보는 화면(마이그레이션 293). 열면 가장 최근 결과(오늘 새벽 자동 검사 또는 마지막 수동 검사)를 바로 보여주고,
// 새로 검사는 [지금 검사]를 눌렀을 때만 한다(전체 기록을 훑는 무거운 검사라 화면을 열 때마다 돌리지 않는다).
export default async function InventoryDataCheckPage() {
  const supabase = await createClient();
  const { isAdmin } = await getCurrentActor(supabase);

  // 검사 결과 한 줄(요약+상세)과 이력 10줄은 서로 독립이라 같이 기다린다.
  const [latestRes, historyRes] = await Promise.all([
    supabase
      .from("data_check_runs")
      .select("id, run_at, trigger_kind, run_by, duration_ms, check_count, problem_count, info_count, summary, details, profiles:run_by(full_name)")
      .neq("trigger_kind", "fix")
      .order("run_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("data_check_runs")
      .select("id, run_at, trigger_kind, check_count, problem_count, info_count, note")
      .order("run_at", { ascending: false })
      .limit(10),
  ]);

  // 옛 직납 짝 후보(관리자만 볼 수 있는 DB 함수) — 없거나 관리자가 아니면 섹션 자체를 그리지 않는다.
  let legacyPairs: LegacyDirectPair[] = [];
  if (isAdmin) {
    const { data: cands, error: candsError } = await supabase.rpc("direct_group_legacy_candidates");
    // 후보를 못 읽어도 점검 화면 자체는 떠야 하므로 섹션만 비운다.
    legacyPairs = (candsError ? [] : cands ?? []).map((c) => ({
      purchaseId: c.c_purchase_id,
      saleId: c.c_sale_id,
      purchaseDocNo: c.c_purchase_doc_no,
      saleDocNo: c.c_sale_doc_no,
      createdAt: c.c_created_at,
      sure: c.c_status === "match",
    }));
  }

  const stockTimeline = await loadStockTimelineStats(supabase);

  const r = latestRes.data as
    | (NonNullable<typeof latestRes.data> & { profiles: { full_name: string | null } | null })
    | null;
  const run: CheckRun | null = r
    ? {
        id: r.id,
        runAt: r.run_at,
        triggerKind: r.trigger_kind,
        runByName: r.profiles?.full_name ?? null,
        durationMs: r.duration_ms,
        checkCount: r.check_count,
        problemCount: r.problem_count,
        infoCount: r.info_count,
        summary: (r.summary ?? []) as unknown as CheckSummary[],
        details: (r.details ?? []) as unknown as CheckDetail[],
      }
    : null;
  const history: CheckHistoryRow[] = (historyRes.data ?? []).map((h) => ({
    id: h.id,
    runAt: h.run_at,
    kindLabel: KIND_LABEL[h.trigger_kind],
    checkCount: h.check_count,
    problemCount: h.problem_count,
    infoCount: h.info_count,
    note: h.note,
  }));

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/inventory" } }} />
      <ListPageHeader title="재고관리 > 데이터 점검" />
      <InventorySubTabs />
      <PageGuide>
        재고·전표·원가·세금계산서·수금/지급 기록이 서로 맞는지 20가지를 검사합니다. 검사는 데이터를 바꾸지 않고(읽기만), 매일 새벽에도 자동으로 돌아 문제가 있을 때만 알려 드립니다.
        &quot;참고&quot;는 오류가 아니라 알아두면 좋은 것입니다. 이 화면의 &quot;정상&quot;은 표에 있는 20가지에 대해서만입니다. 미수금·미지급 잔액은 저장된 값이 없고 전표와 수금·지급에서 매번 계산하므로 어긋날 수 없습니다. 생산 전표·하청 정산·지급결의서는 아직 검사하지 않습니다.
      </PageGuide>
      <InventoryDataCheckView run={run} history={history} isAdmin={isAdmin} />
      {stockTimeline && <StockTimelinePanel stats={stockTimeline} isAdmin={isAdmin} />}
      <InventoryDirectLegacyPanel pairs={legacyPairs} />
    </div>
  );
}

// 재고 날짜 규칙 현황 — 정책(회사 설정)과 최근 30일 경고·예외 승인 건수, 지금 유효한 예외 승인. 읽지 못하면 패널만 숨긴다(점검 화면은 계속 뜬다).
async function loadStockTimelineStats(supabase: Awaited<ReturnType<typeof createClient>>): Promise<StockTimelineStats | null> {
  const since = isoDaysAgo(30);
  const [tenantRes, warnRes, overrideRes, activeRes] = await Promise.all([
    supabase.from("tenants").select("stock_timeline_policy").maybeSingle(),
    supabase.from("stock_timeline_events").select("id", { count: "exact", head: true }).eq("policy", "warn").gte("created_at", since),
    supabase.from("stock_timeline_events").select("id", { count: "exact", head: true }).eq("policy", "override").gte("created_at", since),
    supabase.from("stock_timeline_overrides").select("reason, expires_at").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const policy = tenantRes.data?.stock_timeline_policy;
  if (tenantRes.error || (policy !== "off" && policy !== "warn" && policy !== "block")) return null;
  return {
    policy,
    warnCount: warnRes.count ?? 0,
    overrideCount: overrideRes.count ?? 0,
    activeOverride: activeRes.data ? { reason: activeRes.data.reason, expiresAt: activeRes.data.expires_at } : null,
  };
}
