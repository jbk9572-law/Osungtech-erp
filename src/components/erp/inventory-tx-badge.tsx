import { GridBadge } from "@/components/grid/badge";
import { TX_KIND_BADGE, type TxKind } from "@/lib/inventory-reference";

// 재고 입출고 기록의 "구분" 딱지 — 수불부·재고 입출고내역이 같은 이름·색을 쓴다(inventory-reference.ts의 TX_KIND_BADGE).
export function InventoryTxBadge({ kind }: { kind: TxKind }) {
  const b = TX_KIND_BADGE[kind];
  return <GridBadge tone={b.tone}>{b.label}</GridBadge>;
}
