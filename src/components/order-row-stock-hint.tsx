import { formatNumber } from "@/lib/format-number";
import { formatBoxCount } from "@/lib/package-qty";

// 수량 + 단위 + (박스 수) — "100EA(2박스)"처럼 박스 단위를 같이 보여 준다. 포장수량이 없는 품목은 수량만 보인다.
type BoxProps = { basePackageQty?: number | string | null; packageType?: string | null };
function withBoxes(n: number, unit: string, { basePackageQty, packageType }: BoxProps): string {
  const box = formatBoxCount(n, basePackageQty, unit, packageType);
  return `${formatNumber(n)}${unit}${box ? `(${box})` : ""}`;
}

// 매출 품목 줄 아래의 재고 계산식 안내 — "재고 900R - 출고 100R = 800R"처럼 계산식 그대로 보여준다.
// "재고 900"만 보여주면 이 출고를 반영하기 전인지 후인지 헷갈린다는 지적이 있어 식으로 보여주고,
// 잔여 수량이 마이너스면 그 자체로 초과분이라 빨간색으로 강조한다. 같은 상품이 한 주문 안에서 여러 줄로 나뉘어 있으면
// (관리번호별 분할 등) 그 줄들의 합계(totalQty)로 부족 여부를 판단해야 실제 재고를 넘는 걸 놓치지 않는다.
// 반품은 출고가 아니라 입고(재고 증가)라 부족 여부를 따지지 않고 늘어난 뒤 수량만 보여준다.
type RowStockInput = { stock: number; originalQty: number; quantity: number; totalQty: number; isReturn: boolean };

// 두 표시(안내문·"재고 확인" 칸)가 같은 계산을 쓰게 한 곳에서 한다 — 수정 중인 전표가 이미 차감한 수량(originalQty)은 되돌려 계산하고,
// 같은 상품이 여러 줄이면 합계(totalQty)로 부족 여부를 판단한다. 반품은 부족을 따지지 않는다.
export function rowStockRemaining({ stock, originalQty, quantity, totalQty, isReturn }: RowStockInput) {
  const available = stock + originalQty;
  return { available, remaining: isReturn ? available + quantity : available - totalQty };
}

export function OrderRowStockHint({
  stock,
  originalQty,
  unit,
  quantity,
  totalQty,
  isReturn,
  basePackageQty,
  packageType,
}: BoxProps & {
  stock: number;
  /** 수정 중인 전표가 이미 차감해 둔 수량(되돌려 계산) */
  originalQty: number;
  unit: string;
  quantity: number;
  /** 같은 상품이 이 주문 안에서 여러 줄일 때 그 합계 */
  totalQty: number;
  isReturn: boolean;
}) {
  const { available: availableStock, remaining } = rowStockRemaining({ stock, originalQty, quantity, totalQty, isReturn });
  const box = { basePackageQty, packageType };
  if (isReturn) {
    return (
      <p className="text-[10.5px] erp-u-danger">
        재고 {withBoxes(availableStock, unit, box)} + 반품 {withBoxes(quantity, unit, box)} = {withBoxes(availableStock + quantity, unit, box)}
      </p>
    );
  }
  const short = remaining < 0;
  return (
    <p className="text-[10.5px]" style={{ color: short ? "var(--erp-danger)" : "var(--erp-primary)" }}>
      재고 {withBoxes(availableStock, unit, box)} - 출고 {withBoxes(quantity, unit, box)}
      {totalQty !== quantity && ` (합계 ${withBoxes(totalQty, unit, box)})`}
      {" = "}
      {withBoxes(remaining, unit, box)}
      {short && " (부족)"}
    </p>
  );
}

// 전표 표의 "재고 확인" 칸(voucherLayout 테마) — 위 안내문과 같은 계산을 점 + 한 줄로 보여준다.
// 부족(빨강) / 여유(초록) / 반품은 늘어나는 수량(파랑). 품목이 없으면 비워 둔다.
export function OrderRowStockCell({ stock, originalQty, unit, quantity, totalQty, isReturn, basePackageQty, packageType }: BoxProps & {
  stock: number; originalQty: number; unit: string; quantity: number; totalQty: number; isReturn: boolean;
}) {
  const box = { basePackageQty, packageType };
  if (isReturn) return <span className="erp-stock-cell erp-stock-cell-info">+{withBoxes(quantity, unit, box)} 입고</span>;
  const { remaining } = rowStockRemaining({ stock, originalQty, quantity, totalQty, isReturn });
  return remaining < 0 ? (
    <span className="erp-stock-cell erp-stock-cell-danger">{withBoxes(remaining, unit, box)} 부족</span>
  ) : (
    <span className="erp-stock-cell erp-stock-cell-ok">{withBoxes(remaining, unit, box)} 여유</span>
  );
}
