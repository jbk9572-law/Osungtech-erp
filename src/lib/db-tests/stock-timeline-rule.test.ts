import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./pg-harness";

// 재고 시간축 검사(마이그레이션 301)의 규칙 시험 — 운영과 같은 정의를 파일에서 그대로 올려 쓴다.
//   규칙: 재고를 줄이는 기록은 "그 날짜(과거면 오늘) 이후 어느 날도 예상 재고가 0 아래로 내려가면 안 된다".
// 날짜는 실제 '오늘'(KST)을 기준으로 상대값으로 만든다(오늘 이전/이후가 규칙의 경계라서).

let h: Harness;
let p: string;
let TODAY: string;
const d = (n: number) => {
  const t = new Date(`${TODAY}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

async function setup(policy: "off" | "warn" | "block", opts: { allowNegative?: boolean } = {}) {
  h = await createHarness();
  await h.enableStockGuard({ allowNegative: opts.allowNegative });
  await h.enableStockTimeline(policy);
  p = await h.makeProduct({ name: "시간축품", cost: 100 });
  TODAY = (await h.db.query<{ t: string }>(`select public.kst_today()::text as t`)).rows[0].t;
}

const items = (qty: number, kind: "purchase" | "sale", cost = 100) =>
  JSON.stringify([kind === "purchase" ? { productId: p, quantity: qty, unitCost: cost } : { productId: p, quantity: qty, unitPrice: 300 }]);
const purchase = async (date: string, qty: number) =>
  (await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, h.ids.staff, items(qty, "purchase")],
  )).rows[0].id;
const sale = async (date: string, qty: number) =>
  (await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, h.ids.staff, items(qty, "sale")],
  )).rows[0].id;
const updateSale = (id: string, date: string, qty: number) =>
  h.db.query(
    `select public.update_sale_with_items(p_id => $1, p_customer_id => $2, p_warehouse_id => $3, p_order_date => $4, p_memo => null, p_updated_by => $5, p_items => $6::jsonb)`,
    [id, h.ids.customer, h.ids.warehouse, date, h.ids.staff, items(qty, "sale")],
  );
const deletePurchase = (id: string) => h.db.query(`select public.delete_purchase_with_items($1, $2)`, [id, h.ids.staff]);
const deleteSale = (id: string) => h.db.query(`select public.delete_sale_with_items($1, $2)`, [id, h.ids.staff]);
const events = async () => (await h.db.query<{ policy: string; min_quantity: string; min_date: string }>(`select policy, min_quantity::text, min_date::text from public.stock_timeline_events order by created_at, id`)).rows;
const tx = (type: string, quantity: number, date: string, reference: string | null, warehouse: string = h.ids.warehouse) =>
  h.db.query(
    `insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date, reference, tenant_id, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [p, warehouse, type, quantity, date, reference, h.ids.tenant, h.ids.staff],
  );

describe("정책 block — 핵심 시나리오", () => {
  beforeEach(() => setup("block"), 60000);

  it("미래 입고 예정분으로는 오늘 판매를 저장할 수 없다(원래 문제)", async () => {
    await purchase(d(30), 100);
    await expect(sale(d(0), 60)).rejects.toThrow(/재고가 모자랍니다/);
  });
  it("입고 예정일 '이후' 판매는 저장된다", async () => {
    await purchase(d(30), 100);
    await expect(sale(d(40), 60)).resolves.toBeTruthy();
  });
  it("입고 예정일 '이전' 날짜의 미래 판매는 거절된다", async () => {
    await purchase(d(30), 100);
    await expect(sale(d(20), 60)).rejects.toThrow(/재고가 모자랍니다/);
  });
  it("거절 문구에 부족 수량·날짜·예상 재고·다음 입고 예정일이 들어간다", async () => {
    await purchase(d(30), 100);
    await expect(sale(d(0), 60)).rejects.toThrow(new RegExp(`60개 부족.*${d(0)}.*-60개.*다음 입고 예정일은 ${d(30)}`));
  });
  it("앞으로 입고 예정이 없으면 그렇게 알려 준다", async () => {
    await purchase(d(-5), 10);
    await expect(sale(d(0), 60)).rejects.toThrow(/입고 예정이 없습니다/);
  });
  it("거절 오류는 앱이 문구를 바꾸지 않는 일반 오류(P0001)다", async () => {
    await purchase(d(30), 100);
    await expect(sale(d(0), 60)).rejects.toMatchObject({ code: "P0001" });
  });
  it("소수 수량은 불필요한 0 없이 보여 준다", async () => {
    await tx("in", 0.25, d(-1), "purchase_order:a");
    await expect(tx("out", 0.5, d(0), "sales_order:b")).rejects.toThrow(/0\.25개 부족/);
  });
  it("실재고가 있으면 저장되고, 합계를 넘기면 거절된다", async () => {
    await purchase(d(-5), 100);
    await expect(sale(d(0), 60)).resolves.toBeTruthy();
    await expect(sale(d(0), 60)).rejects.toThrow(/재고가 (모자랍니다|부족)/);
  });
  it("늦게 입력한 과거 전표: 입고(어제)보다 앞선 날짜(3일 전)의 판매도, 오늘 재고가 충분하면 저장된다", async () => {
    await purchase(d(-1), 100);
    await expect(sale(d(-3), 60)).resolves.toBeTruthy();
  });
  it("약속된 미래 판매가 있으면, 오늘 판매는 그만큼 뺀 재고로만 가능하다", async () => {
    await purchase(d(-5), 100);
    await sale(d(10), 70); // 약속된 판매
    await purchase(d(20), 200); // 더 뒤의 입고 — 합계로는 충분해서 예전 규칙은 통과시킨다
    await expect(sale(d(0), 40)).rejects.toThrow(/재고가 모자랍니다/); // 10일 시점: 100 − 40 − 70 = −10
    await expect(sale(d(0), 30)).resolves.toBeTruthy();
  });
  it("입고(12/10) 뒤의 판매(12/20)를 위해 지금 입력해도 막히지 않는다", async () => {
    await purchase(d(10), 100);
    await expect(sale(d(20), 60)).resolves.toBeTruthy();
  });
});

describe("정책 block — 수정·삭제·날짜 변경", () => {
  beforeEach(() => setup("block"), 60000);

  it("판매 수량을 늘려 재고를 넘기면 거절되고 원래 전표는 그대로다", async () => {
    await purchase(d(-5), 100);
    const s = await sale(d(0), 60);
    await expect(updateSale(s, d(0), 120)).rejects.toThrow(/재고가 (모자랍니다|부족)/);
    await expect(updateSale(s, d(0), 100)).resolves.toBeTruthy();
  });
  it("판매 날짜를 입고 예정일보다 앞으로 당기면 거절된다", async () => {
    await purchase(d(30), 100);
    const s = await sale(d(40), 60);
    await expect(updateSale(s, d(10), 60)).rejects.toThrow(/재고가 모자랍니다/);
  });
  // 입고 전표 날짜를 직접 바꾸는 경로(전표 날짜 변경 → 입출고 기록 날짜가 연쇄로 바뀜 — 예정 전표 확인 등)에서도 같은 검사가 걸려야 한다.
  const setPurchaseDate = (id: string, date: string) => h.db.query(`update public.purchase_orders set purchase_date = $2 where id = $1`, [id, date]);
  it("입고 날짜를 뒤로 미루면(판매보다 늦게) 거절된다", async () => {
    const pId = await purchase(d(10), 100);
    await sale(d(20), 60);
    await expect(setPurchaseDate(pId, d(30))).rejects.toThrow(/재고가 모자랍니다/);
  });
  it("입고 날짜를 판매보다 앞에서 앞으로 당기는 것은 괜찮다", async () => {
    const pId = await purchase(d(10), 100);
    await sale(d(20), 60);
    await expect(setPurchaseDate(pId, d(5))).resolves.toBeTruthy();
  });
  it("입고 날짜를 뒤로 미뤄도 판매가 그 뒤라면 괜찮다", async () => {
    const pId = await purchase(d(10), 100);
    await sale(d(40), 60);
    await expect(setPurchaseDate(pId, d(30))).resolves.toBeTruthy();
  });
  it("판매 날짜를 앞으로 당기는 변경(전표 날짜 변경 경로)도 거절된다", async () => {
    await purchase(d(30), 100);
    const s = await sale(d(40), 60);
    await expect(h.db.query(`update public.sales_orders set order_date = $2 where id = $1`, [s, d(10)])).rejects.toThrow(/재고가 모자랍니다/);
  });
  it("판매가 의존하는 입고 전표는 지울 수 없다", async () => {
    const pId = await purchase(d(10), 100);
    await sale(d(20), 60);
    await expect(deletePurchase(pId)).rejects.toThrow();
  });
  it("판매를 지우면 그 입고 전표는 다시 지울 수 있다", async () => {
    const pId = await purchase(d(10), 100);
    const s = await sale(d(20), 60);
    await deleteSale(s);
    await expect(deletePurchase(pId)).resolves.toBeTruthy();
  });
});

describe("정책 block — 제외·경계", () => {
  beforeEach(() => setup("block"), 60000);

  it("재고실사·수기 재고조정은 실제 수량을 알리는 기록이라 막지 않는다", async () => {
    await purchase(d(-5), 20); // 오늘 재고 20
    await purchase(d(10), 100); // 예정 입고
    await sale(d(20), 90); // 120 − 90 = 30
    await expect(tx("adjustment", -25, d(0), "stock_count:2026-12-01T00:00:00Z")).resolves.toBeTruthy(); // 오늘 재고 −5로 보이지만 실사 결과
    await expect(tx("adjustment", -1, d(0), "재고조정")).resolves.toBeTruthy();
  });
  it("전표 되돌림 기록(adjustment)은 검사한다 — 입고를 지우는 되돌림이 판매를 깨면 안 된다", async () => {
    await purchase(d(10), 100);
    await sale(d(20), 60);
    await purchase(d(30), 100); // 합계는 충분해서 예전 규칙(합계)은 통과시킨다
    await expect(tx("adjustment", -100, d(10), "purchase_order_reversal:00000000-0000-0000-0000-000000000000")).rejects.toThrow(/재고가 모자랍니다/);
  });
  it("창고마다 따로 계산한다 — 다른 창고의 입고로 메워지지 않는다", async () => {
    const w2 = crypto.randomUUID();
    await h.db.query(`insert into public.warehouses (id) values ($1)`, [w2]);
    await tx("in", 100, d(-5), "purchase_order:a", w2);
    await expect(tx("out", 10, d(0), "sales_order:b")).rejects.toThrow(/재고가 (모자랍니다|부족)/); // 기본 창고 재고 0
  });
  it("창고 이동은 같은 트랜잭션 안에서 보내고 받는 쪽이 함께 평가된다", async () => {
    const w2 = crypto.randomUUID();
    await h.db.query(`insert into public.warehouses (id) values ($1)`, [w2]);
    await tx("in", 50, d(-5), "purchase_order:a");
    await h.db.exec(`
      begin;
      insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date, reference, tenant_id)
        values ('${p}', '${h.ids.warehouse}', 'out', 50, '${d(0)}', 'stock_transfer:t1', '${h.ids.tenant}');
      insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date, reference, tenant_id)
        values ('${p}', '${w2}', 'in', 50, '${d(0)}', 'stock_transfer:t1', '${h.ids.tenant}');
      commit;
    `);
    await expect(
      h.db.exec(`
        begin;
        insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, transaction_date, reference, tenant_id)
          values ('${p}', '${h.ids.warehouse}', 'out', 10, '${d(0)}', 'stock_transfer:t2', '${h.ids.tenant}');
        commit;
      `),
    ).rejects.toThrow();
    await h.db.exec("rollback").catch(() => {});
  });
  it("소수 수량: 정확히 0까지는 허용, 조금이라도 넘으면 거절", async () => {
    await tx("in", 0.3, d(-1), "purchase_order:a");
    await tx("out", 0.1, d(0), "sales_order:a");
    await tx("out", 0.2, d(0), "sales_order:b");
    await expect(tx("out", 0.0001, d(0), "sales_order:c")).rejects.toThrow(/재고가 (모자랍니다|부족)/);
  });
});

describe("정책 warn / off / 예외 스위치", () => {
  it("warn: 저장은 되고 걸린 건이 기록된다", async () => {
    await setup("warn");
    await purchase(d(30), 100);
    await expect(sale(d(0), 60)).resolves.toBeTruthy();
    const ev = await events();
    expect(ev.length).toBeGreaterThan(0);
    expect(ev[0].policy).toBe("warn");
    expect(Number(ev[0].min_quantity)).toBe(-60);
    expect(ev[0].min_date).toBe(d(0));
  });
  it("warn: 정상 판매는 기록을 남기지 않는다", async () => {
    await setup("warn");
    await purchase(d(-5), 100);
    await sale(d(0), 60);
    expect(await events()).toEqual([]);
  });
  it("warn·off 회사는 예전 합계 가드가 그대로 막는다(마이그레이션 304는 block 회사만 바꾼다)", async () => {
    for (const policy of ["warn", "off"] as const) {
      await setup(policy);
      await purchase(d(-5), 10);
      await expect(sale(d(0), 60)).rejects.toThrow(/재고가 부족합니다/);
    }
  });
  it("block 회사는 합계가 모자란 경우도 같은 문구(시간축 안내)로 거절한다", async () => {
    await setup("block");
    await purchase(d(-5), 10);
    await expect(sale(d(0), 60)).rejects.toThrow(/재고가 모자랍니다 \(50개 부족\)/);
  });
  it("off: 지금 동작 그대로(저장되고 기록도 없다)", async () => {
    await setup("off");
    await purchase(d(30), 100);
    await expect(sale(d(0), 60)).resolves.toBeTruthy();
    expect(await events()).toEqual([]);
  });
  it("입고 전 판매 스위치(allow_negative_stock)를 켠 회사는 block이어도 검사하지 않는다", async () => {
    await setup("block", { allowNegative: true });
    await expect(sale(d(0), 60)).resolves.toBeTruthy();
  });
});

describe("관리자 예외 승인(305)", () => {
  beforeEach(async () => {
    await setup("block");
    await h.db.exec(`update public.profiles set role = 'admin' where id = '${h.ids.admin}'`);
  }, 60000);
  const grant = (reason: string, minutes = 10) => h.db.query(`select public.grant_stock_timeline_override($1, $2)`, [reason, minutes]);

  it("승인이 없으면 차단, 관리자가 사유를 적고 승인하면 같은 판매가 저장되고 '예외 통과' 기록(사유 포함)이 남는다", async () => {
    await purchase(d(30), 100);
    await expect(sale(d(0), 60)).rejects.toThrow(/예외 승인/);
    await h.as(h.ids.admin);
    await grant("거래처 긴급 납품 — 입고는 내일 도착");
    await h.as(h.ids.staff);
    await expect(sale(d(0), 60)).resolves.toBeTruthy();
    const r = await h.db.query<{ policy: string; override_reason: string }>(`select policy, override_reason from public.stock_timeline_events`);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].policy).toBe("override");
    expect(r.rows[0].override_reason).toContain("긴급 납품");
  });

  it("일반 직원은 승인할 수 없고, 사유가 비었거나 시간이 범위를 벗어나면 거부한다", async () => {
    await h.as(h.ids.staff);
    await expect(grant("그냥")).rejects.toThrow(/관리자만/);
    await h.as(h.ids.admin);
    await expect(grant(" ")).rejects.toThrow(/사유/);
    await expect(grant("정상 사유", 0)).rejects.toThrow(/1~60분/);
    await expect(grant("정상 사유", 61)).rejects.toThrow(/1~60분/);
  });

  it("승인 시간이 지나면 다시 차단된다", async () => {
    await purchase(d(30), 100);
    await h.as(h.ids.admin);
    await grant("잠깐 허용");
    await h.db.exec(`update public.stock_timeline_overrides set expires_at = now() - interval '1 minute'`);
    await h.as(h.ids.staff);
    await expect(sale(d(0), 60)).rejects.toThrow(/재고가 모자랍니다/);
  });

  it("승인 중에도 재고 합계 자체가 모자라는 판매는 총 재고 가드가 아니라 시간축 예외로만 풀린다(기록은 남는다)", async () => {
    await purchase(d(30), 100);
    await h.as(h.ids.admin);
    await grant("긴급");
    await h.as(h.ids.staff);
    await sale(d(0), 60);
    expect((await events()).filter((e) => e.policy === "override").length).toBeGreaterThan(0);
  });
});
