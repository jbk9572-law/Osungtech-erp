import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 재고 시간축 1단계(마이그레이션 300): "날짜별 예상 재고" 계산 함수와, 현재 저장 가드의 동작을 고정하는 시험.
// 이 단계는 동작을 바꾸지 않는다 — 아래 '현재 규칙' 시험은 지금 규칙(날짜를 보지 않는 합계 가드)을 기록해 두고,
// 다음 단계에서 가드를 시간축으로 바꿀 때 이 시험이 바뀐 부분을 정확히 알려 준다.

let h: Harness;
let p: string;
const D = (n: number) => `2026-12-${String(n).padStart(2, "0")}`;

beforeEach(async () => {
  h = await createHarness();
  await h.enableStockGuard();
  p = await h.makeProduct({ name: "시간축품", cost: 100 });
}, 60000);

async function tx(type: string, quantity: number, date: string, warehouse: string | null = h.ids.warehouse, product = p) {
  await h.db.query(
    `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date, tenant_id, created_by) values ($1, $2, $3, $4, $5, $6, $7)`,
    [product, warehouse, type, quantity, date, h.ids.tenant, h.ids.staff],
  );
}
const timelineMin = async (from: string, warehouse: string | null = h.ids.warehouse, product = p) => {
  const r = await h.db.query<{ min_quantity: string; min_date: string }>(
    `select min_quantity::text, min_date::text from public.stock_timeline_min($1, false, $2, $3, $4)`,
    [h.ids.tenant, product, warehouse, from],
  );
  return { qty: Number(r.rows[0].min_quantity), date: r.rows[0].min_date };
};
const projectedOn = async (date: string, warehouse: string | null = h.ids.warehouse) =>
  Number((await h.db.query<{ q: string }>(`select public.stock_projected_on($1, false, $2, $3, $4)::text as q`, [h.ids.tenant, p, warehouse, date])).rows[0].q);
const cache = async () =>
  Number((await h.db.query<{ q: string }>(`select coalesce(sum(quantity), 0)::text as q from public.inventory where product_id = $1`, [p])).rows[0].q);

describe("stock_projected_on — 그날까지(포함)의 예상 재고", () => {
  // 이 묶음도 계산만 보므로 입력 순서에 가드가 끼지 않게 음수 허용으로 만든다.
  beforeEach(async () => {
    h = await createHarness();
    await h.enableStockGuard({ allowNegative: true });
    p = await h.makeProduct({ name: "시간축품", cost: 100 });
  }, 60000);
  it("기록이 없으면 0", async () => {
    expect(await projectedOn(D(10))).toBe(0);
  });
  it("출고는 빼고 입고·조정·반품은 그대로 더한다", async () => {
    await tx("in", 100, D(1));
    await tx("out", 30, D(3));
    await tx("adjustment", -5, D(4));
    await tx("adjustment", 2, D(5));
    expect(await projectedOn(D(2))).toBe(100);
    expect(await projectedOn(D(3))).toBe(70);
    expect(await projectedOn(D(4))).toBe(65);
    expect(await projectedOn(D(30))).toBe(67);
  });
  it("출고 수량이 음수로 저장돼 있어도 −|수량|로 센다(트리거와 같은 규칙)", async () => {
    await tx("in", 10, D(1));
    await tx("out", -4, D(2));
    expect(await projectedOn(D(2))).toBe(6);
  });
  it("소수 수량도 오차 없이 센다", async () => {
    await tx("in", 0.3, D(1));
    await tx("out", 0.1, D(2));
    await tx("out", 0.2, D(3));
    expect(await projectedOn(D(3))).toBe(0);
  });
  it("창고별로 따로 센다", async () => {
    const w2 = crypto.randomUUID();
    await h.db.query(`insert into public.warehouses (id) values ($1)`, [w2]);
    await tx("in", 50, D(1));
    await tx("in", 20, D(1), w2);
    expect(await projectedOn(D(5))).toBe(50);
    expect(await projectedOn(D(5), w2)).toBe(20);
  });
});

describe("stock_timeline_min — 그 날짜 이후 가장 낮은 시점", () => {
  // 계산 함수만 보는 시험이라 저장 가드가 입력 순서를 막지 않게 음수 허용으로 만든다.
  beforeEach(async () => {
    h = await createHarness();
    await h.enableStockGuard({ allowNegative: true });
    p = await h.makeProduct({ name: "시간축품", cost: 100 });
  }, 60000);
  it("기록이 없으면 (0, 시작일)", async () => {
    expect(await timelineMin(D(10))).toEqual({ qty: 0, date: D(10) });
  });
  it("입고 예정(12/10) 전에 판매(12/5)가 있으면 12/5가 최저점이다", async () => {
    await tx("in", 100, D(10));
    await tx("out", 60, D(5));
    expect(await timelineMin(D(5))).toEqual({ qty: -60, date: D(5) });
  });
  it("판매(12/20)가 입고(12/10) 뒤라면 정상 — 최저점이 0 이상이다", async () => {
    await tx("in", 100, D(10));
    await tx("out", 60, D(20));
    const m = await timelineMin(D(20));
    expect(m.qty).toBe(40);
  });
  it("시작일 이후에 더 깊은 구덩이가 있으면 그것을 찾는다", async () => {
    await tx("in", 50, D(1));
    await tx("out", 30, D(8)); // 20
    await tx("out", 40, D(12)); // -20
    await tx("in", 100, D(15)); // 80
    expect(await timelineMin(D(8))).toEqual({ qty: -20, date: D(12) });
    expect(await timelineMin(D(13))).toEqual({ qty: -20, date: D(13) }); // 시작일 시점 자체(12/13: 아직 -20)
    expect(await timelineMin(D(15))).toEqual({ qty: 80, date: D(15) });
  });
  it("같은 날짜의 입고·출고는 하루 끝 기준으로 합친다", async () => {
    await tx("out", 10, D(5));
    await tx("in", 10, D(5));
    expect(await timelineMin(D(5))).toEqual({ qty: 0, date: D(5) });
  });
  it("다른 품목·다른 창고 기록은 섞이지 않는다", async () => {
    const other = await h.makeProduct({ name: "다른품" });
    await tx("in", 5, D(1), h.ids.warehouse, other);
    await tx("out", 999, D(2), h.ids.warehouse, other);
    const w2 = crypto.randomUUID();
    await h.db.query(`insert into public.warehouses (id) values ($1)`, [w2]);
    await tx("out", 999, D(2), w2);
    await tx("in", 7, D(1));
    expect(await timelineMin(D(1))).toEqual({ qty: 7, date: D(1) });
  });
});

describe("현재 저장 가드의 동작 고정(다음 단계에서 시간축으로 바뀌는 부분)", () => {
  it("전체 합계가 음수가 되는 출고는 막는다", async () => {
    await tx("in", 10, D(1));
    await expect(tx("out", 11, D(2))).rejects.toThrow(/재고가 부족/);
  });
  it("[현재 규칙] 미래 날짜 입고분도 재고로 쳐서, 오늘 날짜 판매가 저장된다 — 화면의 '판매 가능'과 어긋나는 부분", async () => {
    await tx("in", 100, D(31)); // 아직 안 들어온 예정 입고
    await tx("out", 60, D(1)); // 날짜는 입고보다 앞인데도 통과
    expect(await cache()).toBe(40);
    expect(await projectedOn(D(1))).toBe(-60); // 시간축 계산으로는 12/1 시점 재고가 −60
    expect((await timelineMin(D(1))).qty).toBe(-60);
  });
  it("스위치(allow_negative_stock)를 켜면 음수 재고도 저장된다", async () => {
    h = await createHarness();
    await h.enableStockGuard({ allowNegative: true });
    p = await h.makeProduct({ name: "허용품" });
    await tx("out", 5, D(1));
    expect(await cache()).toBe(-5);
  });
  it("저장 재고(캐시)는 모든 날짜의 합과 같다 — 시간축 계산의 마지막 시점과 일치", async () => {
    await tx("in", 40, D(3));
    await tx("out", 10, D(5));
    await tx("in", 7, D(30));
    expect(await cache()).toBe(await projectedOn("2999-12-31"));
  });
});
