import { createClient } from "@/lib/supabase/server";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { InventoryCountWork } from "@/components/inventory-count-work";
import { buildCountRows, loadCountProductsAndWarehouses } from "@/lib/inventory-count-data";

// 새 재고 실사(C형 입력) — 목록 [실사 시작] → 모달(@modal 인터셉트) / 주소로 바로 열면 전용 화면. 같은 컴포넌트를 쓴다.
export default async function NewInventoryCountPage({ searchParams }: { searchParams: Promise<{ warehouseId?: string }> }) {
  const { warehouseId: warehouseIdParam } = await searchParams;
  const supabase = await createClient();
  const { products, warehouses } = await loadCountProductsAndWarehouses(supabase);
  const warehouseId = warehouseIdParam && warehouses.some((w) => w.id === warehouseIdParam) ? warehouseIdParam : (warehouses[0]?.id ?? "");
  const rows = await buildCountRows(supabase, products, warehouseId);
  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/inventory/count" } }} />
      <ListPageHeader title="재고관리 > 재고 실사 > 새 실사" />
      <InventoryCountWork rows={rows} warehouseId={warehouseId} warehouses={warehouses} />
    </div>
  );
}
