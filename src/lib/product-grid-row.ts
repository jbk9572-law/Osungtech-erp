import type { PendingStock } from "@/lib/pending-stock";

// 재고현황 한 줄(품목)의 값 — 서버 화면이 만들고 재고 목록(InventoryListA)·상세 패널이 쓴다.
export type ProductGridRow = {
  id: string;
  sku: string;
  name: string;
  spec: string | null;
  unit: string | null;
  basePackageQty: number | null;
  packageType?: string | null;
  categoryName: string | null;
  supplierName: string | null;
  cost: number | null;
  price: number | null;
  reorderPoint: number | null;
  quantity: number;
  /** 전표 날짜가 오늘 이후인 예정 입출고(없으면 비어 있음) — 모던 틀에서만 실재고/예정/판매 가능으로 나눠 보여 준다 */
  pending?: PendingStock;
};
