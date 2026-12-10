import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, latestFunctionSql, type Harness } from "./pg-harness";

// confirm_future_order(292) — "미리 입력한 전표가 날짜가 됐을 때 실제 날짜가 맞는지 확인"하는 전용 함수.
// 핵심: ① 맞음은 기록만 ② 날짜 변경은 날짜만 바꾸고 재고 기록 날짜가 같이 옮겨지며 수량은 그대로 ③ 조건에 어긋나면 아무것도 바뀌지 않는다.

let h: Harness;
let product: string;
let today: string;

const rawDay = async (offset: number) => (await h.db.query<{ d: string }>(`select to_char((now() at time zone 'Asia/Seoul')::date + ($1::int), 'YYYY-MM-DD') as d`, [offset])).rows[0].d;
// "며칠 전" 날짜 — 월초(1~10일)에 오늘 기준으로 5일 전·3일 전을 잡으면 서로 다른 달이 되어 "다른 달로 넘어가는 날짜" 규칙에 걸려 시험이 매달 초에 깨졌다(12/4 에 4건 실패).
// 가까운 과거(-1~-10)는 모두 같은 달 안에 머물도록 기준일을 월초에는 지난달 말일로 옮긴다. 더 먼 과거(-20 이상)·미래는 일부러 오늘 기준 그대로(다른 달 시험 포함).
const day = async (offset: number) => {
  if (offset < 0 && offset >= -10) {
    const dom = Number((await rawDay(0)).slice(8, 10));
    return rawDay((dom >= 11 ? 0 : -dom) + offset);
  }
  return rawDay(offset);
};

beforeEach(async () => {
  h = await createHarness();
  await h.db.exec(`
    create table public.tax_invoices (id uuid primary key default gen_random_uuid(), sales_order_id uuid not null);
    create table public.purchase_received_invoices (id uuid primary key default gen_random_uuid(), purchase_order_id uuid);
    create table public.future_order_checks (
      id uuid primary key default gen_random_uuid(),
      tenant_id uuid not null default public.current_tenant_id(),
      order_kind text not null, order_id uuid not null,
      checked_by uuid default auth.uid(), checked_at timestamptz not null default now(),
      is_demo boolean not null default false,
      previous_date date, actual_date date,
      unique (tenant_id, order_kind, order_id)
    );
  `);
  await h.db.exec(latestFunctionSql("confirm_future_order"));
  product = await h.makeProduct({ name: "MC10", cost: 100 });
  today = await day(0);
}, 60000);

async function purchase(date: string, qty: number, who = h.ids.staff): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_purchase_with_items(p_supplier_id => $1, p_warehouse_id => $2, p_purchase_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.supplier, h.ids.warehouse, date, who, JSON.stringify([{ productId: product, quantity: qty, unitCost: 100 }])],
  );
  return r.rows[0].id;
}
async function sale(date: string, qty: number, who = h.ids.staff): Promise<string> {
  const r = await h.db.query<{ id: string }>(
    `select public.create_sale_with_items(p_customer_id => $1, p_warehouse_id => $2, p_order_date => $3, p_memo => null, p_created_by => $4, p_items => $5::jsonb) as id`,
    [h.ids.customer, h.ids.warehouse, date, who, JSON.stringify([{ productId: product, quantity: qty, unitPrice: 300 }])],
  );
  return r.rows[0].id;
}
/** 입력은 오래전에 했던 것처럼(미리 입력한 전표) 만든다. */
const backdateCreated = (kind: "sale" | "purchase", id: string) =>
  h.db.query(`update public.${kind === "sale" ? "sales_orders" : "purchase_orders"} set created_at = now() - interval '60 days' where id = $1`, [id]);

const confirm = async (kind: "sale" | "purchase", id: string, actual: string | null, expected: string | null) =>
  (await h.db.query<{ r: { status: string; warnings?: string[] } }>(`select public.confirm_future_order($1, $2, $3::date, $4::date) as r`, [kind, id, actual, expected])).rows[0].r;

const orderDate = async (kind: "sale" | "purchase", id: string) =>
  (await h.db.query<{ d: string }>(`select to_char(${kind === "sale" ? "order_date" : "purchase_date"}, 'YYYY-MM-DD') as d from public.${kind === "sale" ? "sales_orders" : "purchase_orders"} where id = $1`, [id])).rows[0].d;
const txDates = async (kind: "sale" | "purchase", id: string) =>
  (await h.db.query<{ d: string }>(`select to_char(transaction_date, 'YYYY-MM-DD') as d from public.inventory_transactions where ${kind === "sale" ? "sales_order_id" : "purchase_order_id"} = $1 order by 1`, [id])).rows.map((r) => r.d);
const checks = async () => Number((await h.db.query<{ n: string }>(`select count(*)::text as n from public.future_order_checks`)).rows[0].n);
const stock = async () => Number((await h.db.query<{ q: string }>(`select coalesce(sum(case when type = 'out' then -abs(quantity) else quantity end), 0)::text as q from public.inventory_transactions`)).rows[0].q);

/** 거절돼야 할 때: 오류가 나고, 전표 날짜·재고 기록 날짜·재고 합계·확인 기록이 하나도 안 바뀐다. */
async function expectRejectedUnchanged(kind: "sale" | "purchase", id: string, actual: string, expected: string, message: RegExp) {
  const before = { d: await orderDate(kind, id), t: await txDates(kind, id), s: await stock(), c: await checks() };
  await expect(confirm(kind, id, actual, expected)).rejects.toThrow(message);
  expect({ d: await orderDate(kind, id), t: await txDates(kind, id), s: await stock(), c: await checks() }).toEqual(before);
}

describe("confirm_future_order", () => {
  it("맞음: 날짜·재고는 그대로, 확인 기록만 남는다. 두 번째(또는 동시 두 번째)는 already_checked 로 아무것도 안 바꾼다", async () => {
    const d = await day(-5);
    await purchase(await day(-20), 1000);
    const id = await sale(d, 300);
    await backdateCreated("sale", id);
    const s0 = await stock();
    expect((await confirm("sale", id, null, d)).status).toBe("confirmed");
    expect(await orderDate("sale", id)).toBe(d);
    expect(await stock()).toBe(s0);
    expect(await checks()).toBe(1);
    expect((await confirm("sale", id, await day(-4), d)).status).toBe("already_checked"); // 이미 확인됨 → 날짜 변경 시도도 무시
    expect(await orderDate("sale", id)).toBe(d);
    expect(await checks()).toBe(1);
  });

  it("날짜 변경(매출): 전표 날짜와 재고 기록 날짜가 같이 옮겨지고 수량 합계는 그대로, 원래·실제 날짜가 기록된다", async () => {
    const d = await day(-5);
    const actual = await day(-3);
    await purchase(await day(-20), 1000);
    const id = await sale(d, 300);
    await backdateCreated("sale", id);
    const s0 = await stock();
    expect((await confirm("sale", id, actual, d)).status).toBe("changed");
    expect(await orderDate("sale", id)).toBe(actual);
    expect(await txDates("sale", id)).toEqual([actual]);
    expect(await stock()).toBe(s0);
    const c = (await h.db.query<{ p: string; a: string }>(`select to_char(previous_date,'YYYY-MM-DD') as p, to_char(actual_date,'YYYY-MM-DD') as a from public.future_order_checks`)).rows;
    expect(c).toEqual([{ p: d, a: actual }]);
  });

  it("날짜 변경(매입, 소진 안 됨): 가능하다", async () => {
    const d = await day(-5);
    const actual = await day(-6);
    const id = await purchase(d, 500);
    await backdateCreated("purchase", id);
    expect((await confirm("purchase", id, actual, d)).status).toBe("changed");
    expect(await orderDate("purchase", id)).toBe(actual);
    expect(await txDates("purchase", id)).toEqual([actual]);
  });

  it("거절 — 확인 대상이 아닌 전표(오늘 입력한 오늘자 전표 / 아직 날짜가 안 된 전표)", async () => {
    await purchase(await day(-20), 1000);
    const a = await sale(today, 100); // 오늘 입력 + 오늘 날짜 = 미리 입력한 전표가 아님
    await expectRejectedUnchanged("sale", a, await day(-1), today, /확인할 전표가 아닙니다/);
    const b = await sale(await day(3), 100); // 미래 날짜(아직 안 됨)
    await backdateCreated("sale", b);
    await expectRejectedUnchanged("sale", b, await day(-1), await day(3), /확인할 전표가 아닙니다/);
  });

  it("거절 — 화면이 본 날짜와 DB 날짜가 다르면(그 사이 다른 사람이 바꿈)", async () => {
    const d = await day(-5);
    await purchase(await day(-20), 1000);
    const id = await sale(d, 100);
    await backdateCreated("sale", id);
    await expectRejectedUnchanged("sale", id, await day(-3), await day(-9), /그 사이 전표 날짜가 바뀌었습니다/);
  });

  it("거절 — 오늘 이후·45일 초과·다른 달 날짜", async () => {
    await purchase(await day(-80), 5000);
    const d = await day(-5);
    const id = await sale(d, 100);
    await backdateCreated("sale", id);
    await expectRejectedUnchanged("sale", id, await day(1), d, /오늘 이후/);
    // 45일 초과: 원래 날짜(d)에서 확실히 45일보다 먼 날짜. day(-5)는 오늘이 10일 이하일 때 지난달로 밀리므로(최대 15일 전)
    // -60 은 정확히 45일 차이가 되는 날이 생긴다(매달 10일에 깨짐) — -70 이면 어느 날이든 55일 이상 벌어진다.
    const far = await day(-70);
    await expectRejectedUnchanged("sale", id, far, d, /45일/);
    // 다른 달: 오늘이 며칠이든 항상 다른 달인 날짜를 만든다(이번 달 1일 전날, 단 45일 안)
    const prevMonthEnd = (await h.db.query<{ d: string }>(`select to_char(date_trunc('month', $1::date) - interval '1 day', 'YYYY-MM-DD') as d`, [d])).rows[0].d;
    const diff = Math.abs((Date.parse(prevMonthEnd) - Date.parse(d)) / 86400000);
    if (diff <= 45) await expectRejectedUnchanged("sale", id, prevMonthEnd, d, /다른 달/);
  });

  it("거절 — 마감일 이전(일반 사용자)은 막고 관리자는 허용", async () => {
    await purchase(await day(-20), 1000);
    const d = await day(-5);
    const id = await sale(d, 100);
    await backdateCreated("sale", id);
    await h.db.query(`update public.tenants set closing_date = $1`, [await day(-4)]); // 변경 후 날짜(-3)는 마감 이후지만 원래 날짜(-5)가 마감 이전
    await expectRejectedUnchanged("sale", id, await day(-3), d, /마감일/);
    await h.as(h.ids.admin);
    expect((await confirm("sale", id, await day(-3), d)).status).toBe("changed");
  });

  it("거절 — 세금계산서 발행(매출)·수취(매입) 전표", async () => {
    await purchase(await day(-20), 1000);
    const d = await day(-5);
    const s = await sale(d, 100);
    await backdateCreated("sale", s);
    await h.db.query(`insert into public.tax_invoices (sales_order_id) values ($1)`, [s]);
    await expectRejectedUnchanged("sale", s, await day(-3), d, /세금계산서가 발행/);
    const p = await purchase(d, 100);
    await backdateCreated("purchase", p);
    await h.db.query(`insert into public.purchase_received_invoices (purchase_order_id) values ($1)`, [p]);
    await expectRejectedUnchanged("purchase", p, await day(-4), d, /세금계산서를 받은/);
  });

  it("거절 — 이미 출고에 쓰인(선입선출 소진) 입고 전표", async () => {
    const d = await day(-10);
    const p = await purchase(d, 100);
    await backdateCreated("purchase", p);
    await sale(await day(-8), 60); // 이 입고분에서 60 소진
    await expectRejectedUnchanged("purchase", p, await day(-9), d, /출고에 사용된/);
  });

  it("거절 — 같은 거래처의 다른 전표 사이로 날짜가 넘어가면(정산 순서가 바뀜), 넘지 않으면 허용", async () => {
    await purchase(await day(-30), 5000);
    const a = await sale(await day(-9), 10);
    const b = await sale(await day(-7), 10);
    const c = await sale(await day(-5), 10);
    for (const x of [a, b, c]) await backdateCreated("sale", x);
    await expectRejectedUnchanged("sale", c, await day(-8), await day(-5), /정산 순서/); // b(-7)를 넘어 a 쪽으로
    expect((await confirm("sale", c, await day(-6), await day(-5))).status).toBe("changed"); // b(-7)를 안 넘음
  });

  it("거절 — 남이 쓴 전표(일반 사용자) / 다른 회사 전표", async () => {
    await purchase(await day(-20), 1000);
    const d = await day(-5);
    await h.as(h.ids.admin); // 전표는 로그인한 사람 이름으로 저장된다 — 관리자로 만들고 일반 사용자로 바꿔서 시도
    const id = await sale(d, 100);
    await backdateCreated("sale", id);
    await h.as(h.ids.staff);
    await expectRejectedUnchanged("sale", id, await day(-3), d, /본인이 등록한/);
    await h.as(h.ids.admin);
    expect((await confirm("sale", id, await day(-3), d)).status).toBe("changed"); // 관리자는 가능
    // 다른 회사
    const other = crypto.randomUUID();
    const otherUser = crypto.randomUUID();
    await h.db.exec(`insert into public.tenants (id) values ('${other}'); insert into public.profiles (id, role) values ('${otherUser}','admin'); insert into public.tenant_members (user_id, tenant_id) values ('${otherUser}', '${other}')`);
    const id2 = await sale(await day(-6), 100);
    await backdateCreated("sale", id2);
    await h.as(otherUser);
    await expect(confirm("sale", id2, await day(-5), await day(-6))).rejects.toThrow(/전표를 찾을 수 없습니다/);
  });

  it("경고 — 날짜를 앞으로 당겨 그 날짜 기준 재고가 마이너스가 되면 막지 않고 알려 준다", async () => {
    await purchase(await day(-8), 100); // -8일에 100 입고
    const d = await day(-5);
    const id = await sale(d, 80);
    await backdateCreated("sale", id);
    const r = await confirm("sale", id, await day(-9), d); // 입고(-8)보다 앞(-9)으로 → 그날 기준 -80
    expect(r.status).toBe("changed");
    expect(r.warnings?.length).toBe(1);
  });

  it("무작위 섞기 — 허용·거절이 섞여도 모든 재고 기록의 날짜는 항상 전표 날짜와 같고 재고 합계는 변하지 않는다", async () => {
    await purchase(await day(-40), 100000);
    const ids: { kind: "sale" | "purchase"; id: string }[] = [];
    for (let i = 0; i < 6; i++) {
      const sid = await sale(await day(-2 - i), 10 + i);
      await backdateCreated("sale", sid);
      ids.push({ kind: "sale", id: sid });
      const pid = await purchase(await day(-2 - i), 5 + i);
      await backdateCreated("purchase", pid);
      ids.push({ kind: "purchase", id: pid });
    }
    const s0 = await stock();
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let i = 0; i < 40; i++) {
      const o = ids[rnd(ids.length)];
      const cur = await orderDate(o.kind, o.id);
      const target = await day(-rnd(14) - (rnd(5) === 0 ? 40 : 0)); // 일부러 범위 밖·다른 달 날짜도 섞는다
      try {
        await confirm(o.kind, o.id, rnd(3) === 0 ? null : target, cur);
      } catch {
        /* 거절은 정상 — 아래에서 아무것도 어긋나지 않았는지만 본다 */
      }
    }
    for (const o of ids) {
      const d = await orderDate(o.kind, o.id);
      expect(await txDates(o.kind, o.id)).toEqual([d]);
    }
    expect(await stock()).toBe(s0);
  });
});
