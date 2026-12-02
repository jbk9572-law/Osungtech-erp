// 재고실사 화면이 한 품목(행)에 대해 쓰는 값 — 서버 자료 읽기(lib/inventory-count-data.ts)와 실사 작업 화면(components/inventory-count-work.tsx)이 같이 쓴다.
export type CountRow = {
  productId: string;
  sku: string;
  name: string;
  spec: string | null;
  unit: string | null;
  systemQuantity: number;
  /** 오늘 뒤 날짜로 미리 입력한 입출고(전산 재고에는 안 들어 있는 예정분) — 참고로만 보여 준다 */
  pendingIn?: number;
  pendingOut?: number;
  basePackageQty: number | null;
  packageType?: string | null;
  /** 분류 이름 — 새 실사 작업 화면의 분류 거르기용(없어도 된다) */
  categoryName?: string | null;
};
