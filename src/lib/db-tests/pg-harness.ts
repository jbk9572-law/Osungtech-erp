import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";

// 재고/원가(FIFO)·삭제·수정 같은 핵심 처리는 앱 코드가 아니라 DB 함수(PL/pgSQL)
// 안에 있어서 지금까지 실행해 보는 테스트가 없었다 — 그래서 "동시등록 매입이
// 영구히 삭제 안 됨" 같은 사고를 운영에서야 발견했다. 이 하네스는 메모리 안의
// 가상 Postgres(pglite)에 최소한의 테이블 뼈대만 만들고, **실제 마이그레이션
// 파일에서 함수 정의를 그대로 읽어와서**(파일별로 가장 마지막 정의가 최종본)
// 올려 실행해 본다 — 테스트용으로 따로 베껴 쓴 SQL이 아니라 운영에 나가는
// 바로 그 SQL을 검증한다. 마이그레이션 전체(229개)를 다 적용하지 않는 이유:
// Supabase 전용 구문(auth/storage 스키마, 확장, 크론 등)이 섞여 있어 순정
// Postgres에서는 안 돌기 때문이다 — 대신 함수가 의존하는 테이블/보조함수만
// 이 파일에서 최소로 재현한다(운영 스키마와 컬럼이 어긋나면 함수 실행 때 바로
// 에러가 나므로 어긋남도 이 테스트가 잡는다).

const MIGRATIONS_DIR = path.join(process.cwd(), "supabase", "migrations");

// 테스트가 검증하는 함수들 — 운영 마이그레이션에서 최종 정의를 가져온다.
export const FUNCTIONS_UNDER_TEST = [
  "guard_purchase_link_capacity",
  "mark_todo_side_done",
  "reopen_todos_on_order_delete",
  "consume_fifo_layers",
  "release_fifo_consumption",
  "backfill_fifo_consumption_for_purchase",
  "create_sale_with_items",
  "update_sale_with_items",
  "delete_sale_with_items",
  "create_purchase_with_items",
  "update_purchase_with_items",
  "purchase_lot_consumers_text",
  "delete_purchase_with_items",
  "create_purchase_and_sale_with_items",
  "delete_direct_group",
  "unlink_direct_group",
  "replace_direct_group",
  "direct_group_legacy_candidates",
  "apply_direct_group_legacy",
  "settled_until",
  "stock_projected_on",
  "shortfall_lines",
  "list_unlinked_sale_shortfalls",
  "list_link_candidates",
  "recompute_sale_item_cost",
  "link_sale_shortfall",
  "unlink_sale_shortfall",
  "fifo_reconcile_real_shortfall",
  "fifo_reconcile_excess",
  "list_fifo_reconcile_candidates",
  "settlement_excess_of",
  "settlement_fingerprint",
  "fifo_reconcile_plan",
  "apply_fifo_reconcile",
  "undo_fifo_reconcile",
  "settle_data_check_acks",
  "settle_data_check_unack",
  "settlement_shortfall_count",
  "begin_settlement",
  "finish_settlement",
  "undo_settlement",
  "ensure_item_kinds",
  "add_item_kind",
  "apply_sale_item_extras",
  "sale_with_extras",
  "list_custom_line_cleanup",
  "bulk_set_custom_lines",
  "call_save_function",
  "apply_purchase_item_extras",
  "purchase_with_extras",
];

export function latestFunctionSql(name: string): string {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  let latest: string | null = null;
  const re = new RegExp(`create or replace function public\\.${name}\\(`, "g");
  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(sql))) {
      const end = sql.indexOf("$$;", m.index);
      if (end === -1) continue;
      latest = sql.slice(m.index, end + 3);
    }
  }
  if (!latest) throw new Error(`마이그레이션에서 함수 ${name}를 찾지 못했습니다.`);
  return latest;
}


/** 최신 apply_inventory_transaction(304)이 기대하는 앞선 정의 — 회사 정책 열과 시간축 제외 판정 함수. 이 함수를 직접 올리는 시험은 먼저 이 SQL을 실행한다. */
export function stockGuardPrereqSql(): string {
  return ["alter table public.tenants add column if not exists stock_timeline_policy text not null default 'off';", latestFunctionSql("stock_tx_is_exempt")].join("\n");
}

/** 재고 저장 트리거(캐시 갱신 + 음수 재고 가드)를 올리는 SQL — 하네스(enableStockGuard)와 동시성 시험 설정 덤프가 같이 쓴다. */
export function stockGuardSql(tenantId: string, allowNegative = false): string {
  return [
    `alter table public.inventory_transactions add column if not exists is_demo boolean not null default false;
     alter table public.tenants add column if not exists allow_negative_stock boolean not null default false;
     alter table public.tenants add column if not exists is_sandbox boolean not null default false;
     alter table public.tenants add column if not exists stock_timeline_policy text not null default 'off';
     create table if not exists public.inventory (
       id uuid primary key default gen_random_uuid(),
       product_id uuid not null, warehouse_id uuid, quantity numeric not null default 0,
       is_demo boolean not null default false, tenant_id uuid, updated_at timestamptz default now()
     );
     update public.tenants set allow_negative_stock = ${allowNegative ? "true" : "false"} where id = '${tenantId}';`,
    latestFunctionSql("stock_tx_is_exempt"),
    latestFunctionSql("apply_inventory_transaction"),
    latestFunctionSql("stock_timeline_min"),
    latestFunctionSql("stock_projected_on"),
    `drop trigger if exists on_inventory_transaction_created on public.inventory_transactions;
     create trigger on_inventory_transaction_created after insert on public.inventory_transactions
       for each row execute procedure public.apply_inventory_transaction();`,
  ].join("\n");
}

/** 재고 시간축 검사(마이그레이션 301)를 올리는 SQL — 정의를 마이그레이션 파일에서 그대로 읽는다. */
export function stockTimelineSql(tenantId: string, policy: "off" | "warn" | "block"): string {
  const sql301 = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000301_stock_timeline_enforce.sql"), "utf8");
  const grab = (re: RegExp) => {
    const m = sql301.match(re);
    if (!m) throw new Error(`마이그레이션 301에서 정의를 찾지 못했습니다: ${re}`);
    return m[0];
  };
  const sql305 = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000305_stock_timeline_override.sql"), "utf8");
  const grab305 = (re: RegExp) => {
    const m = sql305.match(re);
    if (!m) throw new Error(`마이그레이션 305에서 정의를 찾지 못했습니다: ${re}`);
    return m[0];
  };
  return [
    grab(/alter table public\.tenants add column if not exists stock_timeline_policy[^;]*;/),
    grab(/create table public\.stock_timeline_events \([\s\S]*?\n\);/),
    // 305: 관리자 예외 승인 표·열·함수
    grab305(/create table public\.stock_timeline_overrides \([\s\S]*?\n\);/),
    grab305(/alter table public\.stock_timeline_events add column if not exists override_id uuid;/),
    grab305(/alter table public\.stock_timeline_events add column if not exists override_reason text;/),
    ...["kst_today", "stock_tx_delta", "stock_tx_is_exempt", "stock_change_check_points", "enforce_stock_timeline", "grant_stock_timeline_override"].map(latestFunctionSql),
    grab(/create constraint trigger stock_timeline_enforce[\s\S]*?;/),
    `update public.tenants set stock_timeline_policy = '${policy}' where id = '${tenantId}';`,
  ].join("\n");
}

export const SCHEMA_SQL = `
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$ select 'authenticated' $$;

create table public.tenants (id uuid primary key default gen_random_uuid(), closing_date date, disabled_features text[] not null default '{}');
create table public.profiles (id uuid primary key, role text not null default 'staff');
create table public.tenant_members (user_id uuid primary key, tenant_id uuid not null references public.tenants(id));
create table public.platform_admin_impersonations (admin_user_id uuid, tenant_id uuid, started_at timestamptz not null default now(), ended_at timestamptz);

create function public.current_tenant_id() returns uuid language sql stable as $$
  select (select tenant_id from public.tenant_members where user_id = auth.uid())
$$;
create function public.is_admin() returns boolean language sql stable as $$
  select exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin')
$$;
create function public.is_demo_actor() returns boolean language sql stable as $$ select false $$;
create function public.is_manager_or_admin() returns boolean language sql stable as $$
  select exists (select 1 from public.profiles me where me.id = auth.uid() and me.role in ('admin', 'manager'))
$$;

create table public.todos (
  id uuid primary key default gen_random_uuid(),
  todo_type text not null default 'sale', done boolean not null default false, done_at timestamptz,
  purchase_done_at timestamptz, sale_done_at timestamptz,
  tenant_id uuid default public.current_tenant_id()
);

create table public.warehouses (id uuid primary key default gen_random_uuid(), name text not null default 'W');
create table public.customers (id uuid primary key default gen_random_uuid(), name text not null default 'C');
create table public.suppliers (id uuid primary key default gen_random_uuid(), name text not null default 'S');
create table public.products (
  id uuid primary key default gen_random_uuid(),
  sku text, name text not null default 'P',
  cost numeric not null default 0,
  parent_product_id uuid references public.products(id)
);

create sequence public.purchase_orders_doc_no_seq;
create sequence public.sales_orders_doc_no_seq;

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid, warehouse_id uuid, purchase_date date, memo text, created_by uuid,
  payment_method text, delivery_method text, doc_no bigint, tax_type text, evidence_type text,
  is_carryover boolean not null default false,
  direct_group_id uuid,
  source_todo_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  is_demo boolean not null default public.is_demo_actor(),
  tenant_id uuid default public.current_tenant_id()
);
create table public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid, custom_name text, spec text,
  quantity numeric not null, unit_cost numeric not null default 0,
  remark text, lot_number text,
  remaining_quantity numeric not null default 0,
  created_at timestamptz not null default now(),
  tenant_id uuid default public.current_tenant_id(),
  constraint purchase_order_items_remaining_quantity_check
    check (remaining_quantity >= 0 and remaining_quantity <= quantity)
);
create table public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid, warehouse_id uuid, order_date date, memo text, created_by uuid,
  payment_method text, delivery_method text, doc_no bigint,
  is_return boolean not null default false, return_reason text,
  is_carryover boolean not null default false, tax_type text, evidence_type text,
  is_sample boolean not null default false,
  direct_group_id uuid,
  source_todo_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  is_demo boolean not null default public.is_demo_actor(),
  tenant_id uuid default public.current_tenant_id()
);
create table public.sales_order_items (
  id uuid primary key default gen_random_uuid(),
  sales_order_id uuid not null references public.sales_orders(id) on delete cascade,
  product_id uuid, custom_name text, spec text,
  quantity numeric not null, unit_price numeric not null default 0, unit_cost numeric not null default 0,
  remark text, lot_number text, source_purchase_item_id uuid,
  created_at timestamptz not null default now(),
  tenant_id uuid default public.current_tenant_id()
);
create table public.fifo_consumptions (
  id uuid primary key default gen_random_uuid(),
  purchase_order_item_id uuid not null references public.purchase_order_items(id) on delete restrict,
  consumed_quantity numeric not null check (consumed_quantity > 0),
  consumed_unit_cost numeric not null,
  consumed_by_type text not null check (consumed_by_type in ('sale','loss')),
  sales_order_item_id uuid references public.sales_order_items(id) on delete cascade,
  loss_product_id uuid, loss_warehouse_id uuid, note text, created_by uuid,
  created_at timestamptz not null default now(),
  is_demo boolean not null default public.is_demo_actor(),
  tenant_id uuid not null default public.current_tenant_id()
);
create table public.inventory_transactions (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null, warehouse_id uuid, type text, quantity numeric, reference text,
  sales_order_id uuid, purchase_order_id uuid, created_by uuid, note text,
  transaction_date date not null,
  created_at timestamptz not null default now(),
  is_demo boolean not null default public.is_demo_actor(),
  tenant_id uuid default public.current_tenant_id()
);
`;

// 회사별 데이터 분리(RLS) 검증용 — 운영 마이그레이션 099가 만드는 "restrictive"
// 격리 정책의 정의를 파일에서 그대로 읽어와(복사본이 아니라) 핵심 테이블에 걸고,
// 일반 사용자 역할(authenticated)로 전환해서 실행한다. 테이블 소유자/슈퍼유저는
// RLS를 우회하므로 반드시 역할을 바꿔야 한다.
const RLS_TABLES = [
  "customers", "suppliers", "products", "sales_orders", "sales_order_items",
  "purchase_orders", "purchase_order_items", "inventory_transactions", "fifo_consumptions",
];

function isolationPolicyClause(): string {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000099_multi_tenant_isolation.sql"), "utf8");
  const m = sql.match(/as restrictive for all using \((tenant_id = public\.current_tenant_id\(\))\) with check \((tenant_id = public\.current_tenant_id\(\))\)/);
  if (!m) throw new Error("마이그레이션 099에서 격리 정책 정의를 찾지 못했습니다.");
  return `as restrictive for all using (${m[1]}) with check (${m[2]})`;
}

export async function enableRowLevelSecurity(db: PGlite): Promise<void> {
  // customers/suppliers에는 tenant_id가 없어서 추가한다(운영은 099가 추가).
  await db.exec(`
    alter table public.customers add column tenant_id uuid default public.current_tenant_id();
    alter table public.suppliers add column tenant_id uuid default public.current_tenant_id();
    alter table public.products add column tenant_id uuid default public.current_tenant_id();
    create role authenticated;
    grant usage on schema public, auth to authenticated;
    grant all on all tables in schema public to authenticated;
    grant all on all sequences in schema public to authenticated;
  `);
  const clause = isolationPolicyClause();
  for (const t of RLS_TABLES) {
    await db.exec(`
      alter table public.${t} enable row level security;
      create policy ${t}_allow_authenticated on public.${t} for all using (true) with check (true);
      create policy ${t}_tenant_isolation on public.${t} ${clause};
    `);
  }
}

export type Harness = {
  db: PGlite;
  /** 테스트 사용자(관리자/일반)로 로그인한 상태로 쿼리를 실행한다. */
  as: (userId: string) => Promise<void>;
  ids: { tenant: string; admin: string; staff: string; warehouse: string; customer: string; supplier: string };
  makeProduct: (opts?: { name?: string; cost?: number; parent?: string }) => Promise<string>;
  /** 운영과 같은 재고 저장 트리거(apply_inventory_transaction — 재고 캐시 갱신 + 음수 재고 가드)를 켠다. 기본 하네스에는 없어서 필요한 시험만 부른다. */
  enableStockGuard: (opts?: { allowNegative?: boolean }) => Promise<void>;
  /** 재고 시간축 검사(마이그레이션 301)의 정의를 파일에서 그대로 읽어 켜고, 회사 정책을 정한다. enableStockGuard 를 먼저 부른다. */
  enableStockTimeline: (policy: "off" | "warn" | "block") => Promise<void>;
};

export async function createHarness(): Promise<Harness> {
  const db = new PGlite();
  await db.exec(SCHEMA_SQL);
  // 입고 전 출고 연결 이력(311) — 표 정의를 마이그레이션 파일에서 그대로 읽어 만든다.
  const linkSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000311_fifo_manual_link.sql"), "utf8");
  const linkTable = linkSql.match(/create table public\.fifo_link_history \([\s\S]*?\n\);/);
  if (!linkTable) throw new Error("마이그레이션 311에서 fifo_link_history 정의를 찾지 못했습니다.");
  await db.exec(linkTable[0]);
  // 옛 입고분 정합(317) — 묶음 표와 소진 기록의 새 종류('reconcile')를 마이그레이션 파일에서 그대로 읽어 만든다.
  const reconcileSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000317_fifo_reconcile.sql"), "utf8");
  const reconcileTable = reconcileSql.match(/create table public\.fifo_reconcile_batches \([\s\S]*?\n\);/);
  if (!reconcileTable) throw new Error("마이그레이션 317에서 fifo_reconcile_batches 정의를 찾지 못했습니다.");
  await db.exec(reconcileTable[0]);
  for (const stmt of reconcileSql.match(/alter table public\.fifo_consumptions[\s\S]*?;/g) ?? []) await db.exec(stmt);
  // 정리 기준일(319) — 선언 표와 정합 묶음의 선언 번호 열을 마이그레이션 파일에서 그대로 읽어 만든다.
  const settleSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000319_inventory_settlement.sql"), "utf8");
  const settleTable = settleSql.match(/create table public\.inventory_settlements \([\s\S]*?\n\);/);
  if (!settleTable) throw new Error("마이그레이션 319에서 inventory_settlements 정의를 찾지 못했습니다.");
  await db.exec(settleTable[0]);
  for (const stmt of settleSql.match(/alter table public\.fifo_reconcile_batches[\s\S]*?;/g) ?? []) await db.exec(stmt);
  const chunkSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000321_shortfall_quantity_cover_and_chunked_settlement.sql"), "utf8");
  for (const stmt of chunkSql.match(/alter table public\.inventory_settlements[\s\S]*?;/g) ?? []) await db.exec(stmt);
  // 품목 없는 줄의 구분·원가(313) — 구분 표와 줄 열을 마이그레이션 파일에서 그대로 읽어 만든다.
  const kindSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000313_item_kinds_custom_lines.sql"), "utf8");
  const kindTable = kindSql.match(/create table public\.item_kinds \([\s\S]*?\n\);/);
  const kindIndex = kindSql.match(/create unique index item_kinds_name_idx[^;]*;/);
  if (!kindTable || !kindIndex) throw new Error("마이그레이션 313에서 item_kinds 정의를 찾지 못했습니다.");
  await db.exec(kindTable[0]);
  await db.exec(kindIndex[0]);
  await db.exec(`alter table public.sales_order_items add column if not exists item_kind_id uuid references public.item_kinds (id) on delete set null, add column if not exists custom_cost numeric check (custom_cost is null or custom_cost >= 0);
    alter table public.purchase_order_items add column if not exists item_kind_id uuid references public.item_kinds (id) on delete set null; `);
  // 입력 순서(line_no, 286) — 저장 함수가 줄에 붙이는 번호. 마이그레이션 파일 그대로 올린다.
  await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000286_order_item_line_no.sql"), "utf8"));
  for (const name of FUNCTIONS_UNDER_TEST) {
    await db.exec(latestFunctionSql(name));
  }
  // 거래일자 자동 채움·전표 날짜 연쇄 갱신 트리거(205) — 운영과 같은 정의를 파일에서 그대로 읽어 건다(수불부·기준일 재고가 이 날짜로 계산된다).
  await db.exec(latestFunctionSql("set_inventory_transaction_date"));
  await db.exec(latestFunctionSql("cascade_order_date_to_inventory_transactions"));
  const ledgerSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000205_inventory_ledger_date_anchor.sql"), "utf8");
  for (const t of ledgerSql.match(/create trigger [\s\S]*?;/g) ?? []) await db.exec(t);
  // 입고 불러오기 연결 수량 가드(242)의 트리거 정의도 마이그레이션 파일에서 그대로 읽어 건다.
  const guardSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000242_guard_purchase_link_capacity.sql"), "utf8");
  const trigger = guardSql.match(/create constraint trigger guard_purchase_link_capacity[\s\S]*?;/);
  if (!trigger) throw new Error("마이그레이션 242에서 트리거 정의를 찾지 못했습니다.");
  await db.exec(trigger[0]);
  // 할일 되돌리기 트리거(243)도 마이그레이션 파일에서 그대로 읽어 건다.
  const todoSql = fs.readFileSync(path.join(MIGRATIONS_DIR, "00000000000243_todo_reopen_on_order_delete.sql"), "utf8");
  for (const t of todoSql.match(/create trigger [\s\S]*?;/g) ?? []) await db.exec(t);

  const ids = {
    tenant: crypto.randomUUID(),
    admin: crypto.randomUUID(),
    staff: crypto.randomUUID(),
    warehouse: crypto.randomUUID(),
    customer: crypto.randomUUID(),
    supplier: crypto.randomUUID(),
  };
  await db.exec(`
    insert into public.tenants (id) values ('${ids.tenant}');
    insert into public.profiles (id, role) values ('${ids.admin}', 'admin'), ('${ids.staff}', 'staff');
    insert into public.tenant_members (user_id, tenant_id) values ('${ids.admin}', '${ids.tenant}'), ('${ids.staff}', '${ids.tenant}');
    insert into public.warehouses (id) values ('${ids.warehouse}');
    insert into public.customers (id) values ('${ids.customer}');
    insert into public.suppliers (id) values ('${ids.supplier}');
  `);

  const as = async (userId: string) => {
    await db.exec(`select set_config('request.jwt.claim.sub', '${userId}', false)`);
  };
  await as(ids.staff);

  async function makeProduct(opts: { name?: string; cost?: number; parent?: string } = {}) {
    const res = await db.query<{ id: string }>(
      `insert into public.products (name, cost, parent_product_id) values ($1, $2, $3) returning id`,
      [opts.name ?? "P", opts.cost ?? 0, opts.parent ?? null],
    );
    return res.rows[0].id;
  }

  async function enableStockGuard(opts: { allowNegative?: boolean } = {}) {
    await db.exec(stockGuardSql(ids.tenant, opts.allowNegative));
  }

  async function enableStockTimeline(policy: "off" | "warn" | "block") {
    await db.exec(stockTimelineSql(ids.tenant, policy));
  }

  return { db, as, ids, makeProduct, enableStockGuard, enableStockTimeline };
}
