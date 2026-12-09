import { redirect } from "next/navigation";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { InventoryCountListA, type CountListSession } from "@/components/grid/inventory-count-list-a";
import { RemnantCountCard } from "@/components/grid/remnant-count-card";
import { getCurrentActor } from "@/lib/current-actor";
import { loadDeletedOrderRemnants } from "@/lib/remnant-data";
import { createClient } from "@/lib/supabase/server";
import { loadCountProductsAndWarehouses, loadCountSessions, summarizeCountCoverage } from "@/lib/inventory-count-data";

// 재고 실사 — 클래식 테마는 정리 대상이라 따로 두지 않고 이 화면 하나를 쓴다(사용자 결정). 이력은 A형 업무 목록(표 + 오른쪽 상세 패널), 새 실사는 큰 C형 모달(/inventory/count/new).
export default async function InventoryCountPage({ searchParams }: { searchParams: Promise<{ verify?: string }> }) {
  const { verify } = await searchParams;
  if (verify === "1") redirect("/inventory/data-check");
  const supabase = await createClient();
  const [{ products }, { sessions }, remnants, { isAdmin }] = await Promise.all([
    loadCountProductsAndWarehouses(supabase),
    loadCountSessions(supabase),
    loadDeletedOrderRemnants(supabase),
    getCurrentActor(supabase),
  ]);

  // 조정 이력 없는/3개월 넘은 품목 수, 마지막 실사 경과일 — 이력에는 실사에서 조정된 품목만 남는다(차이 없이 맞은 품목은 기록되지 않는다).
  const { neverAdjusted, staleAdjusted, lastDaysAgo } = summarizeCountCoverage(products, sessions);

  const list: CountListSession[] = sessions.map((s) => {
    const net = s.items.reduce((sum, i) => sum + i.delta, 0);
    const top = [...s.items].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 4).map((i) => ({ sku: i.sku, name: i.name, delta: i.delta }));
    return { reference: s.reference, createdAt: s.createdAt, authorName: s.authorName, note: s.note, itemCount: s.items.length, net, top };
  });

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/inventory" } }} />
      <ListPageHeader title="재고관리 > 재고 실사" />
      <PageGuide>
        전산 실재고(오늘까지 들어오고 나간 것만 합친 수량)와 실제로 센 수량을 비교해 맞추고, 지금까지의 실사 이력을 확인합니다. 실사에서 차이가 난 품목만 이력에 남습니다.
      </PageGuide>
      <RemnantCountCard rows={remnants.rows} isAdmin={isAdmin} />
      <InventoryCountListA sessions={list} neverAdjusted={neverAdjusted} staleAdjusted={staleAdjusted} lastDaysAgo={lastDaysAgo} />
    </div>
  );
}
