import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, enableRowLevelSecurity, latestFunctionSql, type Harness } from "./pg-harness";

// 단가 일괄 변경(마이그레이션 307) — 운영에 나가는 SQL 파일을 그대로 올려 실행한다.
// 확인하는 것: 권한(관리자·매니저만) · 한 번에 저장(전부 성공/전부 취소) · 동시 수정 감지 · 예약/즉시 · 기본가 · 소수 단가 · 되돌리기(남이 그 뒤 바꾼 줄은 건드리지 않음) · 회사 격리 · 무작위 조합.

let h: Harness;
let manager: string;
let outsider: string; // 다른 회사 관리자
let tenantB: string;
const products: string[] = [];
const customers: string[] = [];
const suppliers: string[] = [];

const MIGRATION = fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", "00000000000307_price_change_batches.sql"), "utf8");

beforeEach(async () => {
  h = await createHarness();
  const db = h.db;
  await db.exec(`
    alter table public.products add column if not exists price numeric(12,2);
    alter table public.products add column if not exists updated_at timestamptz default now();
    create table public.customer_product_prices (
      id uuid primary key default gen_random_uuid(),
      customer_id uuid not null references public.customers (id) on delete cascade,
      product_id uuid not null references public.products (id) on delete cascade,
      unit_price numeric(12,2) not null default 0, updated_at timestamptz not null default now(),
      tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false,
      unique (customer_id, product_id));
    create table public.supplier_product_prices (
      id uuid primary key default gen_random_uuid(),
      supplier_id uuid not null references public.suppliers (id) on delete cascade,
      product_id uuid not null references public.products (id) on delete cascade,
      unit_cost numeric(12,2) not null default 0, updated_at timestamptz not null default now(),
      tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false,
      unique (supplier_id, product_id));
    create table public.price_change_schedules (
      id uuid primary key default gen_random_uuid(),
      customer_id uuid not null references public.customers (id) on delete cascade,
      product_id uuid not null references public.products (id) on delete cascade,
      new_unit_price numeric(12,2) not null, effective_date date not null, applied_at timestamptz,
      created_by uuid, tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false);
    create table public.purchase_price_change_schedules (
      id uuid primary key default gen_random_uuid(),
      supplier_id uuid not null references public.suppliers (id) on delete cascade,
      product_id uuid not null references public.products (id) on delete cascade,
      new_unit_cost numeric(12,2) not null, effective_date date not null, applied_at timestamptz,
      created_by uuid, tenant_id uuid default public.current_tenant_id(), is_demo boolean not null default false);
    alter table public.customers add column if not exists is_demo boolean not null default false;
    alter table public.suppliers add column if not exists is_demo boolean not null default false;
    alter table public.products add column if not exists is_demo boolean not null default false;
  `);
  await enableRowLevelSecurity(db); // customers/suppliers/products tenant_id + 격리 정책 + authenticated 역할
  await db.exec(latestFunctionSql("is_manager_or_admin"));
  await db.exec(latestFunctionSql("apply_due_price_schedules"));
  await db.exec(latestFunctionSql("apply_due_purchase_price_schedules"));
  await db.exec(MIGRATION);
  await db.exec(`grant all on all tables in schema public to authenticated;`);

  manager = crypto.randomUUID();
  outsider = crypto.randomUUID();
  tenantB = crypto.randomUUID();
  await db.exec(`
    insert into public.profiles (id, role) values ('${manager}', 'manager'), ('${outsider}', 'admin');
    insert into public.tenants (id) values ('${tenantB}');
    insert into public.tenant_members (user_id, tenant_id) values ('${manager}', '${h.ids.tenant}'), ('${outsider}', '${tenantB}');
  `);
  products.length = customers.length = suppliers.length = 0;
  await h.as(h.ids.admin);
  for (let i = 0; i < 3; i++) products.push((await db.query<{ id: string }>(`insert into public.products (name, price) values ('P${i}', 100) returning id`)).rows[0].id);
  for (let i = 0; i < 4; i++) customers.push((await db.query<{ id: string }>(`insert into public.customers (name) values ('C${i}') returning id`)).rows[0].id);
  for (let i = 0; i < 2; i++) suppliers.push((await db.query<{ id: string }>(`insert into public.suppliers (name) values ('S${i}') returning id`)).rows[0].id);
}, 60000);

type Change = { product_id: string; party_id: string | null; price: number; date?: string | null; expected?: number | null };
type Result = { batch_id: string | null; batch_no: number | null; applied: number; scheduled: number; base: number; unchanged: number; skipped: { product_id: string; party_id: string | null; reason: string; current: number | null; expected: number | null; actor: string | null }[] };
const apply = async (kind: "customer" | "supplier", changes: Change[], memo?: string): Promise<Result> =>
  (await h.db.query<{ r: Result }>(`select public.apply_price_batch($1, $2::jsonb, $3) as r`, [kind, JSON.stringify(changes), memo ?? null])).rows[0].r;
const undo = async (id: string) => (await h.db.query<{ r: { restored: number; skipped: number; skipped_items: { reason: string }[] } }>(`select public.undo_price_batch($1) as r`, [id])).rows[0].r;
const price = async (c: string, p: string) => (await h.db.query<{ v: string }>(`select unit_price::text as v from public.customer_product_prices where customer_id = $1 and product_id = $2`, [c, p])).rows[0]?.v ?? null;
const cost = async (s: string, p: string) => (await h.db.query<{ v: string }>(`select unit_cost::text as v from public.supplier_product_prices where supplier_id = $1 and product_id = $2`, [s, p])).rows[0]?.v ?? null;
const base = async (p: string) => (await h.db.query<{ v: string }>(`select price::text as v from public.products where id = $1`, [p])).rows[0].v;
const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe("권한", () => {
  it("일반 직원은 저장도 되돌리기도 못 한다 / 매니저·관리자는 된다", async () => {
    await h.as(h.ids.staff);
    await expect(apply("customer", [{ product_id: products[0], party_id: customers[0], price: 5 }])).rejects.toThrow(/관리자·매니저/);
    await h.as(manager);
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 5 }]);
    expect(r.applied).toBe(1);
    await h.as(h.ids.staff);
    await expect(undo(r.batch_id!)).rejects.toThrow(/관리자·매니저/);
    await h.as(h.ids.admin);
    expect((await undo(r.batch_id!)).restored).toBe(1);
  });
  it("일반 직원은 배치 표에 직접 쓸 수 없다", async () => {
    await h.as(h.ids.staff);
    await h.db.exec(`set role authenticated`);
    await expect(h.db.exec(`insert into public.price_change_batches (kind) values ('customer')`)).rejects.toThrow();
    await h.db.exec(`reset role`);
  });
});

describe("저장: 즉시·예약·기본가·소수", () => {
  it("즉시 반영: 새 줄 만들기·수정·같은 값은 건드리지 않음", async () => {
    const r1 = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 1200.5 }, { product_id: products[1], party_id: customers[0], price: 300 }], "12월 인상");
    expect(r1).toMatchObject({ applied: 2, scheduled: 0, base: 0, unchanged: 0 });
    expect(await price(customers[0], products[0])).toBe("1200.50");
    const r2 = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 1200.5 }, { product_id: products[1], party_id: customers[0], price: 310 }]);
    expect(r2).toMatchObject({ applied: 1, unchanged: 1 });
    const memo = await h.db.query<{ memo: string; applied_count: number }>(`select memo, applied_count from public.price_change_batches where id = $1`, [r1.batch_id]);
    expect(memo.rows[0]).toEqual({ memo: "12월 인상", applied_count: 2 });
  });
  it("바뀐 줄이 하나도 없으면 빈 이력을 남기지 않는다", async () => {
    await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 5 }]);
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 5 }]);
    expect(r.batch_id).toBeNull();
    expect((await h.db.query<{ n: number }>(`select count(*)::int as n from public.price_change_batches`)).rows[0].n).toBe(1);
  });
  it("소수 셋째 자리는 저장 칸(소수 둘째)에 맞춰 반올림하고, 되돌리기도 같은 값으로 인식한다", async () => {
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 1.005 }]);
    expect(await price(customers[0], products[0])).toBe("1.01");
    expect((await undo(r.batch_id!)).restored).toBe(1);
    expect(await price(customers[0], products[0])).toBeNull();
  });
  it("예약: 같은 적용일을 다시 저장하면 새로 쌓지 않고 그 예약을 고친다", async () => {
    const d = future(10);
    await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 50, date: d }]);
    const r2 = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 60, date: d }]);
    expect(r2.scheduled).toBe(1);
    const rows = (await h.db.query<{ p: string }>(`select new_unit_price::text as p from public.price_change_schedules`)).rows;
    expect(rows).toEqual([{ p: "60.00" }]);
    expect((await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 60, date: d }])).unchanged).toBe(1);
    expect(await price(customers[0], products[0])).toBeNull(); // 아직 날짜 전 — 즉시 단가는 그대로
  });
  it("적용일이 오늘·과거면 즉시 반영", async () => {
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 70, date: "2020-01-01" }]);
    expect(r).toMatchObject({ applied: 1, scheduled: 0 });
  });
  it("이미 날짜가 된 옛 예약이 방금 저장한 즉시 단가를 덮어쓰지 않는다", async () => {
    await h.db.query(`insert into public.price_change_schedules (customer_id, product_id, new_unit_price, effective_date) values ($1, $2, 999, '2020-01-01')`, [customers[0], products[0]]);
    await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 123 }]);
    await h.db.query(`select public.apply_due_price_schedules(null)`);
    expect(await price(customers[0], products[0])).toBe("123.00");
  });
  it("기본 판매가(products.price): 변경·같은 값·거래처 쪽 반영과 섞어서", async () => {
    const r = await apply("customer", [{ product_id: products[0], party_id: null, price: 150.5 }, { product_id: products[1], party_id: null, price: 100 }, { product_id: products[0], party_id: customers[0], price: 10 }]);
    expect(r).toMatchObject({ base: 1, unchanged: 1, applied: 1 });
    expect(await base(products[0])).toBe("150.50");
  });
  it("매입(공급처): unit_cost 로 저장되고, 기본 판매가 줄은 거절", async () => {
    const r = await apply("supplier", [{ product_id: products[0], party_id: suppliers[0], price: 77.25 }]);
    expect(r.applied).toBe(1);
    expect(await cost(suppliers[0], products[0])).toBe("77.25");
    await expect(apply("supplier", [{ product_id: products[0], party_id: null, price: 1 }])).rejects.toThrow(/기본 판매가/);
  });
});

describe("검증·원자성·회사 격리", () => {
  it("한 줄이라도 잘못되면 전체가 저장되지 않는다", async () => {
    const bad: Change[] = [{ product_id: products[0], party_id: customers[0], price: 10 }, { product_id: products[1], party_id: customers[0], price: -5 }];
    await expect(apply("customer", bad)).rejects.toThrow(/형식/);
    expect(await price(customers[0], products[0])).toBeNull();
    expect((await h.db.query<{ n: number }>(`select count(*)::int as n from public.price_change_batches`)).rows[0].n).toBe(0);
  });
  it("빈 목록·같은 항목 두 번·너무 큰 단가·한도 초과·메모 길이", async () => {
    await expect(apply("customer", [])).rejects.toThrow(/없습니다/);
    await expect(apply("customer", [{ product_id: products[0], party_id: customers[0], price: 1 }, { product_id: products[0], party_id: customers[0], price: 2 }])).rejects.toThrow(/두 번/);
    await expect(apply("customer", [{ product_id: products[0], party_id: customers[0], price: 1e11 }])).rejects.toThrow(/너무 큰/);
    await expect(apply("customer", Array.from({ length: 2001 }, () => ({ product_id: products[0], party_id: customers[0], price: 1 })))).rejects.toThrow(/2000줄/);
    await expect(apply("customer", [{ product_id: products[0], party_id: customers[0], price: 1 }], "가".repeat(201))).rejects.toThrow(/200자/);
  });
  it("다른 회사의 품목·거래처 id 는 거절한다", async () => {
    await h.as(outsider);
    const otherProduct = (await h.db.query<{ id: string }>(`insert into public.products (name, price) values ('X', 1) returning id`)).rows[0].id;
    const otherCustomer = (await h.db.query<{ id: string }>(`insert into public.customers (name) values ('X') returning id`)).rows[0].id;
    await h.as(h.ids.admin);
    await expect(apply("customer", [{ product_id: otherProduct, party_id: customers[0], price: 1 }])).rejects.toThrow(/내 회사의 품목/);
    await expect(apply("customer", [{ product_id: products[0], party_id: otherCustomer, price: 1 }])).rejects.toThrow(/내 회사의 거래처/);
    await h.as(outsider);
    await expect(apply("customer", [{ product_id: products[0], party_id: otherCustomer, price: 1 }])).rejects.toThrow(/내 회사의 품목/);
  });
  it("다른 회사 사용자는 내 회사의 일괄 변경을 되돌릴 수 없다", async () => {
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 5 }]);
    await h.as(outsider);
    await expect(undo(r.batch_id!)).rejects.toThrow(/찾을 수 없/);
  });
});

describe("동시 수정 감지", () => {
  it("미리보기 뒤 다른 사람이 바꾼 줄은 덮어쓰지 않고 건너뛰며, 나머지는 저장한다", async () => {
    await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 72 }, { product_id: products[0], party_id: customers[1], price: 80 }]);
    await h.db.query(`update public.customer_product_prices set unit_price = 73 where customer_id = $1`, [customers[0]]); // 그 사이 다른 사람이 바꿈
    const r = await apply("customer", [
      { product_id: products[0], party_id: customers[0], price: 75.6, expected: 72 },
      { product_id: products[0], party_id: customers[1], price: 84, expected: 80 },
      { product_id: products[1], party_id: customers[2], price: 9, expected: null }, // 없을 거라고 봤는데 실제로도 없음 → 정상
    ]);
    expect(r).toMatchObject({ applied: 2 });
    expect(r.skipped).toEqual([expect.objectContaining({ reason: "changed", expected: 72, current: 73, party_id: customers[0] })]);
    expect(await price(customers[0], products[0])).toBe("73.00");
    expect(await price(customers[1], products[0])).toBe("84.00");
  });
  it("없을 거라고 봤는데 그 사이 누가 새로 만든 줄도 건너뛴다 / expected 를 안 주면 검사하지 않는다", async () => {
    await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 5 }]);
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 6, expected: null }]);
    expect(r.skipped).toHaveLength(1);
    expect(r.batch_id).toBeNull();
    expect((await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 6 }])).applied).toBe(1);
  });
  it("기본가도 expected 검사를 한다", async () => {
    const r = await apply("customer", [{ product_id: products[0], party_id: null, price: 120, expected: 99 }]);
    expect(r.skipped[0]).toMatchObject({ reason: "changed", current: 100 });
    expect(await base(products[0])).toBe("100.00");
  });
  it("건너뛴 줄에 마지막으로 바꾼 사람 이름을 붙인다(감사 기록이 있을 때)", async () => {
    await h.db.exec(`
      alter table public.profiles add column if not exists full_name text;
      update public.profiles set full_name = '김과장' where id = '${h.ids.staff}';
      create table public.audit_logs (id uuid primary key default gen_random_uuid(), table_name text, record_id uuid, actor uuid, created_at timestamptz default now());`);
    await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 72 }]);
    const id = (await h.db.query<{ id: string }>(`select id from public.customer_product_prices limit 1`)).rows[0].id;
    await h.db.query(`insert into public.audit_logs (table_name, record_id, actor) values ('customer_product_prices', $1, $2)`, [id, h.ids.staff]);
    await h.db.query(`update public.customer_product_prices set unit_price = 73`);
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 80, expected: 72 }]);
    expect(r.skipped[0].actor).toBe("김과장");
  });
});

describe("되돌리기", () => {
  it("바꾼 단가는 원래대로, 새로 만든 줄은 삭제, 기본가·예약도 복구", async () => {
    await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 50 }]); // 전부터 있던 단가
    const d = future(5);
    const r = await apply("customer", [
      { product_id: products[0], party_id: customers[0], price: 55 },
      { product_id: products[1], party_id: customers[0], price: 20 },
      { product_id: products[0], party_id: null, price: 130 },
      { product_id: products[2], party_id: customers[1], price: 15, date: d },
    ]);
    const u = await undo(r.batch_id!);
    expect(u).toMatchObject({ restored: 4, skipped: 0 });
    expect(await price(customers[0], products[0])).toBe("50.00");
    expect(await price(customers[0], products[1])).toBeNull();
    expect(await base(products[0])).toBe("100.00");
    expect((await h.db.query(`select 1 from public.price_change_schedules`)).rows).toHaveLength(0);
  });
  it("그 뒤 다른 사람이 바꾼 줄·이미 반영된 예약은 건드리지 않고 알려 준다", async () => {
    const r = await apply("customer", [
      { product_id: products[0], party_id: customers[0], price: 55 },
      { product_id: products[0], party_id: customers[1], price: 56 },
      { product_id: products[1], party_id: customers[2], price: 20, date: future(3) },
    ]);
    await h.db.query(`update public.customer_product_prices set unit_price = 61 where customer_id = $1`, [customers[0]]);
    await h.db.query(`update public.price_change_schedules set applied_at = now()`); // 예약이 도래해 반영된 것으로 만든다
    const u = await undo(r.batch_id!);
    expect(u.restored).toBe(1);
    expect(u.skipped).toBe(2);
    expect(u.skipped_items.map((i) => i.reason).sort()).toEqual(["skipped_applied", "skipped_changed"]);
    expect(await price(customers[0], products[0])).toBe("61.00");
    expect(await price(customers[1], products[0])).toBeNull();
  });
  it("한 번만 되돌릴 수 있고, 되돌린 뒤에는 상태가 기록된다", async () => {
    const r = await apply("customer", [{ product_id: products[0], party_id: customers[0], price: 5 }]);
    await undo(r.batch_id!);
    await expect(undo(r.batch_id!)).rejects.toThrow(/이미 되돌린/);
    const b = (await h.db.query<{ undone_at: string | null; undo_restored_count: number }>(`select undone_at, undo_restored_count from public.price_change_batches where id = $1`, [r.batch_id])).rows[0];
    expect(b.undone_at).not.toBeNull();
    expect(b.undo_restored_count).toBe(1);
  });
});

// 무작위 조합: 여러 번의 저장(즉시·예약·기본가·expected 섞음)과 중간의 "남의 수정"을 임의 순서로 섞은 뒤, 되돌리기가 지켜야 할 규칙을 확인한다.
//  규칙 1) 아무 일 없이 바로 되돌리면 저장 전 상태(단가·기본가·예약 전부)와 정확히 같다.
//  규칙 2) 그 사이 남이 바꾼 줄은 그 값 그대로 남고, 나머지는 복구된다.
//  규칙 3) 어떤 순서에서도 같은 (거래처, 품목) 단가 줄은 하나뿐이고 음수 단가는 없다.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
async function snapshot() {
  const q = async (sql: string) => (await h.db.query<Record<string, unknown>>(sql)).rows;
  return {
    prices: await q(`select customer_id, product_id, unit_price::text from public.customer_product_prices order by customer_id, product_id`),
    costs: await q(`select supplier_id, product_id, unit_cost::text from public.supplier_product_prices order by supplier_id, product_id`),
    base: await q(`select id, price::text from public.products order by id`),
    sched: await q(`select customer_id, product_id, new_unit_price::text, effective_date::text, applied_at is not null as applied from public.price_change_schedules order by customer_id, product_id, effective_date`),
  };
}

describe("무작위 조합(여러 해)", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    it(`seed ${seed}: 저장→(남의 수정)→되돌리기 규칙`, async () => {
      const r = rng(seed);
      const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
      const kind = r() < 0.75 ? "customer" : "supplier";
      const parties = kind === "customer" ? customers : suppliers;
      // 시작 상태: 일부 단가·예약을 미리 만든다
      const seedChanges: Change[] = [];
      for (const p of products) for (const c of parties) if (r() < 0.5) seedChanges.push({ product_id: p, party_id: c, price: Math.round(r() * 20000) / 100 });
      if (seedChanges.length) await apply(kind, seedChanges);
      if (kind === "customer" && r() < 0.6) await apply("customer", [{ product_id: pick(products), party_id: pick(customers), price: 77, date: future(4 + Math.floor(r() * 6)) }]);

      const before = await snapshot();
      const changes: Change[] = [];
      const used = new Set<string>();
      for (let i = 0; i < 1 + Math.floor(r() * 8); i++) {
        const prod = pick(products);
        const isBase = kind === "customer" && r() < 0.2;
        const party = isBase ? null : pick(parties);
        const date = !isBase && r() < 0.3 ? future(2 + Math.floor(r() * 9)) : r() < 0.1 ? "2020-01-01" : null;
        const key = `${prod}|${party}|${date}`;
        if (used.has(key)) continue;
        used.add(key);
        changes.push({ product_id: prod, party_id: party, price: Math.round(r() * 100000) / 100, date });
      }
      const res = await apply(kind, changes);
      const after = await snapshot();
      if (!res.batch_id) {
        expect(after).toEqual(before); // 바뀐 게 없으면 상태도 그대로
        return;
      }
      // 규칙 3
      for (const row of after.prices) expect(Number(row.unit_price)).toBeGreaterThanOrEqual(0);
      const dup = await h.db.query<{ n: number }>(`select count(*)::int as n from (select customer_id, product_id from public.customer_product_prices group by 1,2 having count(*) > 1) x`);
      expect(dup.rows[0].n).toBe(0);

      if (r() < 0.5) {
        const u = await undo(res.batch_id);
        expect(await snapshot()).toEqual(before); // 규칙 1
        expect(u.skipped).toBe(0);
      } else {
        // 규칙 2: 한 줄을 남이 바꾼다 → 그 줄만 남고 나머지는 복구
        const t = (await h.db.query<{ id: string; v: string }>(`select id, unit_price::text as v from public.${kind === "customer" ? "customer_product_prices" : "supplier_product_prices"}`)).rows;
        if (!t.length) return;
        const victim = pick(t);
        await h.db.query(`update public.${kind === "customer" ? "customer_product_prices set unit_price" : "supplier_product_prices set unit_cost"} = 424242 where id = $1`, [victim.id]);
        await undo(res.batch_id);
        const final = await snapshot();
        const finalRows = kind === "customer" ? final.prices : final.costs;
        const beforeRows = kind === "customer" ? before.prices : before.costs;
        const touched = finalRows.filter((row) => Object.values(row).includes("424242.00"));
        // 남이 바꾼 줄이 그 배치가 만졌던 줄이면 값이 남고, 아니면(원래 있던 줄에 배치가 손대지 않은 경우) 그냥 남는다 — 어느 쪽이든 424242 로 남아 있어야 한다.
        expect(touched.length).toBe(1);
        // 나머지 줄은 저장 전과 같다
        const rest = (rows: Record<string, unknown>[]) => rows.filter((row) => !Object.values(row).includes("424242.00"));
        const beforeRest = beforeRows.filter((row) => (kind === "customer" ? `${row.customer_id}` : `${row.supplier_id}`) !== (touched[0] as Record<string, unknown>)[kind === "customer" ? "customer_id" : "supplier_id"] || `${row.product_id}` !== `${touched[0].product_id}`);
        expect(rest(finalRows)).toEqual(beforeRest);
      }
    }, 60000);
  }
});
