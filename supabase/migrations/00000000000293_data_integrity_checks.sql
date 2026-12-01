-- 데이터 점검(무결성 검사) 확장.
--
-- 지금까지 "무결성 검사"는 한 가지(저장된 재고 = 입출고 기록 합계)만 봤다. 합계가 맞아도 생기는 문제 —
-- 되돌림 기록 날짜가 어긋남(MC10), 전표와 입출고 기록이 안 맞음, 입고분 잔량이 어긋남 — 는 못 잡았다.
-- 쓰기 경로(매출·매입 저장/수정/삭제, 창고 이동, 실사, 일시반출 취소 …)를 전부 읽어서
-- "그 경로가 끝난 뒤 항상 참이어야 하는 것"을 뽑아 아래 9개 항목으로 만들었다.
--
--   1 cache_vs_ledger      저장 재고 = 입출고 기록 합계(기록은 있는데 저장 재고 행이 없는 경우 포함)
--   2 order_date           한 전표에 딸린 입출고 기록(되돌림·수정 포함)의 날짜가 모두 같고, 살아 있는 전표면 전표 날짜와 같음
--   3 order_net            살아 있는 전표 = 입출고 기록의 순합이 전표 수량과 같음 / 삭제된 전표 = 합이 0
--   4 fifo_layer           입고분 남은 수량 = 입고 수량 − 출고에 쓴 수량
--   5 fifo_overuse         한 출고 줄이 쓴 입고분 합이 그 줄의 출고 수량을 넘지 않음
--   6 transfer_net         창고 이동(되돌림 포함)은 출발·도착 합이 0
--   7 negative_stock       (참고) 마이너스 재고
--   8 pending_future       (참고) 날짜가 아직 안 된 예정분이 있는 품목
--   9 tenant_mix           다른 회사 품목이 내 전표·기록에 섞이지 않음
--
-- 점검은 읽기만 한다(데이터를 바꾸지 않는다). 결과는 data_check_runs에 이력으로 남는다.
-- 바로잡기는 "날짜 어긋남"(fix_order_date_mismatches)과 "저장 재고 재계산"(기존 recalculate_inventory_cache)만 — 나머지는 사람이 판단한다.

create table public.data_check_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  run_at timestamptz not null default now(),
  trigger_kind text not null check (trigger_kind in ('auto', 'manual', 'fix')),
  run_by uuid references public.profiles (id) on delete set null,
  duration_ms integer not null default 0,
  check_count integer not null default 0,
  problem_count integer not null default 0,
  info_count integer not null default 0,
  -- 항목별 요약 [{key,label,severity,target,count}]
  summary jsonb not null default '[]'::jsonb,
  -- 문제 상세(항목별 최대 200건) [{key,severity,product_id,warehouse_id,ref_id,label,expected,actual,detail}]
  details jsonb not null default '[]'::jsonb,
  note text
);

create index data_check_runs_tenant_run_at_idx on public.data_check_runs (tenant_id, run_at desc);

alter table public.data_check_runs enable row level security;
create policy "data_check_runs_tenant_isolation" on public.data_check_runs
  as restrictive for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());
create policy "data_check_runs_demo_isolation" on public.data_check_runs
  as restrictive for all
  using (is_demo = public.is_demo_actor())
  with check (is_demo = public.is_demo_actor());
-- 읽기만 열어 둔다. 쓰기는 아래 security definer 함수로만(앱이 이력을 마음대로 고치지 못하게).
create policy "data_check_runs_select_authenticated" on public.data_check_runs
  for select using (auth.role() = 'authenticated');

-- ───────── 전표 날짜 묶음 — 점검(2번)과 바로잡기가 같은 기준을 쓰도록 한 곳에 둔다 ─────────
-- 전표 하나(매출/매입)에 딸린 입출고 기록 중 날짜가 어긋난 묶음과, 맞아야 할 날짜를 돌려준다.
-- 살아 있는 전표 → 전표 날짜 / 삭제된 전표 → 원래 입출고 기록(되돌림이 아닌 것) 중 가장 이른 날짜.
create or replace function public.data_check_order_date_groups()
returns table (g_kind text, g_oid uuid, g_alive boolean, g_doc_no bigint, g_product_id uuid, g_dates text, g_right_date date)
language sql
stable
security definer
set search_path = public
as $$
  with ox as (
    select
      substring(t.reference from '^(sales|purchase)_order') as kind,
      substring(t.reference from ':([0-9a-f-]{36})$')::uuid as oid,
      (t.reference like '%\_reversal:%') as is_reversal,
      t.product_id, t.transaction_date
    from public.inventory_transactions t
    where t.tenant_id = public.current_tenant_id()
      and t.is_demo = public.is_demo_actor()
      and t.reference ~ '^(sales|purchase)_order(_reversal)?:[0-9a-f-]{36}$'
  ),
  od as (
    select 'sales'::text as kind, so.id as oid, so.order_date as d, so.doc_no
    from public.sales_orders so
    where so.tenant_id = public.current_tenant_id() and so.is_demo = public.is_demo_actor()
    union all
    select 'purchase'::text, po.id, po.purchase_date, po.doc_no
    from public.purchase_orders po
    where po.tenant_id = public.current_tenant_id() and po.is_demo = public.is_demo_actor()
  )
  select
    ox.kind, ox.oid, (od.oid is not null), od.doc_no,
    (array_agg(ox.product_id))[1],
    string_agg(distinct to_char(ox.transaction_date, 'YYYY-MM-DD'), ', ' order by to_char(ox.transaction_date, 'YYYY-MM-DD')),
    coalesce(od.d, min(ox.transaction_date) filter (where not ox.is_reversal), min(ox.transaction_date))
  from ox
  left join od on od.kind = ox.kind and od.oid = ox.oid
  group by ox.kind, ox.oid, od.oid, od.d, od.doc_no
  having count(distinct ox.transaction_date) > 1
      or (od.oid is not null and bool_or(ox.transaction_date <> od.d));
$$;

revoke all on function public.data_check_order_date_groups() from public;

-- ───────── 점검 본체 — 어긋난 것만 한 줄씩 돌려준다(읽기 전용) ─────────
-- OUT 열 이름을 c_ 로 시작하게 한 이유: plpgsql에서 OUT 열 이름이 테이블 열 이름과 겹치면 모호해져 조용히 틀린 값을 읽는다.
create or replace function public.data_check_collect()
returns table (
  c_key text, c_severity text, c_product_id uuid, c_warehouse_id uuid, c_ref_id uuid,
  c_label text, c_expected numeric, c_actual numeric, c_detail text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  v_today_kst date := (now() at time zone 'Asia/Seoul')::date;
begin
  if v_tenant is null then
    raise exception '회사 정보를 확인할 수 없습니다.';
  end if;

  -- 1) 저장 재고 = 입출고 기록 합계 (기록은 있는데 저장 재고 행이 없는 (품목, 창고)도 본다)
  return query
  with pairs as (
    select inv.product_id as pid, inv.warehouse_id as wid, inv.quantity as cached
    from public.inventory inv
    where inv.tenant_id = v_tenant and inv.is_demo = v_demo
    union all
    select t.product_id, t.warehouse_id, 0::numeric
    from public.inventory_transactions t
    where t.tenant_id = v_tenant and t.is_demo = v_demo
      and not exists (
        select 1 from public.inventory i
        where i.product_id = t.product_id and i.warehouse_id is not distinct from t.warehouse_id
      )
    group by t.product_id, t.warehouse_id
  ),
  calc as (
    select pr.pid, pr.wid, pr.cached,
      coalesce(public.get_ledger_opening_balance(pr.pid, pr.wid, 'infinity'::timestamptz), 0) as computed
    from pairs pr
  )
  select 'cache_vs_ledger'::text, 'error'::text, c.pid, c.wid, null::uuid,
    trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    c.computed, c.cached,
    '저장된 재고와 입출고 기록 합계가 다릅니다'::text
  from calc c
  join public.products p on p.id = c.pid
  where c.cached <> c.computed;

  -- 2) 전표에 딸린 입출고 기록 날짜
  return query
  select 'order_date'::text, 'error'::text, g.g_product_id, null::uuid, g.g_oid,
    (case when g.g_kind = 'sales' then '매출' else '매입' end)
      || (case when g.g_alive then ' #' || coalesce(g.g_doc_no::text, '?') else ' (삭제된 전표)' end),
    null::numeric, null::numeric,
    ('기록 날짜 ' || g.g_dates || ' → 맞는 날짜 ' || to_char(g.g_right_date, 'YYYY-MM-DD'))::text
  from public.data_check_order_date_groups() g;

  -- 3) 전표 ↔ 입출고 기록 짝: 살아 있는 전표는 전표 수량 그대로, 삭제된 전표는 합이 0
  return query
  with ox as (
    select
      substring(t.reference from '^(sales|purchase)_order') as kind,
      substring(t.reference from ':([0-9a-f-]{36})$')::uuid as oid,
      t.product_id,
      sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) as net
    from public.inventory_transactions t
    where t.tenant_id = v_tenant and t.is_demo = v_demo
      and t.reference ~ '^(sales|purchase)_order(_reversal)?:[0-9a-f-]{36}$'
    group by 1, 2, 3
  ),
  ex as (
    select 'sales'::text as kind, so.id as oid, coalesce(pp.parent_product_id, i.product_id) as pid,
      sum(case when so.is_return then i.quantity else -i.quantity end) as q
    from public.sales_orders so
    join public.sales_order_items i on i.sales_order_id = so.id
    left join public.products pp on pp.id = i.product_id
    where so.tenant_id = v_tenant and so.is_demo = v_demo and i.product_id is not null
    group by so.id, coalesce(pp.parent_product_id, i.product_id)
    union all
    select 'purchase'::text, po.id, i.product_id, sum(i.quantity)
    from public.purchase_orders po
    join public.purchase_order_items i on i.purchase_order_id = po.id
    where po.tenant_id = v_tenant and po.is_demo = v_demo and i.product_id is not null
    group by po.id, i.product_id
  )
  select 'order_net'::text, 'error'::text, coalesce(o.product_id, e.pid), null::uuid, coalesce(o.oid, e.oid),
    (case when coalesce(o.kind, e.kind) = 'sales' then '매출' else '매입' end)
      || (case
            when coalesce(o.kind, e.kind) = 'sales' then
              coalesce((select ' #' || so2.doc_no from public.sales_orders so2 where so2.id = coalesce(o.oid, e.oid)), ' (삭제된 전표)')
            else
              coalesce((select ' #' || po2.doc_no from public.purchase_orders po2 where po2.id = coalesce(o.oid, e.oid)), ' (삭제된 전표)')
          end),
    coalesce(e.q, 0), coalesce(o.net, 0),
    (case
       when e.oid is null then '삭제된 전표인데 입출고 기록이 남아 있습니다'
       when o.oid is null then '전표는 있는데 입출고 기록이 없습니다'
       else '전표 수량과 입출고 기록 합계가 다릅니다'
     end)::text
  from ox o
  full join ex e on e.kind = o.kind and e.oid = o.oid and e.pid = o.product_id
  where coalesce(o.net, 0) <> coalesce(e.q, 0);

  -- 4) 입고분 남은 수량 = 입고 수량 − 출고에 쓴 수량
  return query
  select 'fifo_layer'::text, 'error'::text, poi.product_id, null::uuid, poi.id,
    '매입 #' || coalesce(po.doc_no::text, '?') || ' ' || trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, poi.custom_name, '')),
    poi.quantity - coalesce(sum(fc.consumed_quantity), 0), poi.remaining_quantity,
    '입고분 남은 수량이 (입고 수량 − 출고에 쓴 수량)과 다릅니다'::text
  from public.purchase_order_items poi
  join public.purchase_orders po on po.id = poi.purchase_order_id
  left join public.products p on p.id = poi.product_id
  left join public.fifo_consumptions fc on fc.purchase_order_item_id = poi.id
  where poi.tenant_id = v_tenant and poi.is_demo = v_demo
  group by poi.id, po.doc_no, p.sku, p.name
  having poi.remaining_quantity <> poi.quantity - coalesce(sum(fc.consumed_quantity), 0);

  -- 5) 한 출고 줄이 쓴 입고분 합이 그 줄의 출고 수량을 넘지 않음
  return query
  select 'fifo_overuse'::text, 'error'::text, soi.product_id, null::uuid, soi.id,
    '매출 #' || coalesce(so.doc_no::text, '?') || ' ' || trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, soi.custom_name, '')),
    soi.quantity, sum(fc.consumed_quantity),
    '출고 줄이 쓴 입고분이 출고 수량보다 많습니다'::text
  from public.sales_order_items soi
  join public.sales_orders so on so.id = soi.sales_order_id
  left join public.products p on p.id = soi.product_id
  join public.fifo_consumptions fc on fc.sales_order_item_id = soi.id
  where soi.tenant_id = v_tenant and soi.is_demo = v_demo
  group by soi.id, so.doc_no, p.sku, p.name
  having sum(fc.consumed_quantity) > soi.quantity;

  -- 6) 창고 이동은 (되돌림 포함) 출발·도착 합이 0
  return query
  select 'transfer_net'::text, 'error'::text, t.product_id, null::uuid,
    substring(t.reference from ':([0-9a-f-]{36})$')::uuid,
    '창고 이동 ' || trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    0::numeric,
    sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end),
    '출발·도착 창고의 입출고 합이 0이 아닙니다'::text
  from public.inventory_transactions t
  join public.products p on p.id = t.product_id
  where t.tenant_id = v_tenant and t.is_demo = v_demo
    and t.reference ~ '^stock_transfer(_reversal)?:[0-9a-f-]{36}$'
  group by t.product_id, substring(t.reference from ':([0-9a-f-]{36})$'), p.sku, p.name
  having sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) <> 0;

  -- 7) (참고) 마이너스 재고
  return query
  select 'negative_stock'::text, 'info'::text, inv.product_id, inv.warehouse_id, null::uuid,
    trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    0::numeric, inv.quantity,
    '재고가 0보다 작습니다'::text
  from public.inventory inv
  join public.products p on p.id = inv.product_id
  where inv.tenant_id = v_tenant and inv.is_demo = v_demo and inv.quantity < 0;

  -- 8) (참고) 날짜가 아직 안 된 예정분이 있는 품목 — 오류가 아니라 "재고수량"과 "실재고"가 다르게 보이는 품목
  return query
  select 'pending_future'::text, 'info'::text, t.product_id, null::uuid, null::uuid,
    trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    0::numeric,
    sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end),
    ('예정분 ' || count(*) || '건 (가장 먼 날짜 ' || to_char(max(t.transaction_date), 'YYYY-MM-DD') || ')')::text
  from public.inventory_transactions t
  join public.products p on p.id = t.product_id
  where t.tenant_id = v_tenant and t.is_demo = v_demo and t.transaction_date > v_today_kst
  group by t.product_id, p.sku, p.name;

  -- 9) 다른 회사 품목이 내 전표·입출고 기록에 섞이지 않음
  return query
  select 'tenant_mix'::text, 'error'::text, x.pid, null::uuid, x.rid, x.lbl, null::numeric, null::numeric,
    '다른 회사 품목이 연결돼 있습니다'::text
  from (
    select t.product_id as pid, t.id as rid, '입출고 기록'::text as lbl
    from public.inventory_transactions t
    join public.products p on p.id = t.product_id
    where t.tenant_id = v_tenant and p.tenant_id <> v_tenant
    union all
    select i.product_id, i.id, '매출 품목 줄'
    from public.sales_order_items i join public.products p on p.id = i.product_id
    where i.tenant_id = v_tenant and p.tenant_id <> v_tenant
    union all
    select i.product_id, i.id, '매입 품목 줄'
    from public.purchase_order_items i join public.products p on p.id = i.product_id
    where i.tenant_id = v_tenant and p.tenant_id <> v_tenant
  ) x;
end;
$$;

revoke all on function public.data_check_collect() from public;

-- ───────── 실행(이력 남김) ─────────
create or replace function public.data_check_run_internal(p_kind text, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_start timestamptz := clock_timestamp();
  v_rows jsonb;
  v_targets jsonb;
  v_summary jsonb;
  v_details jsonb;
  v_problem integer;
  v_info integer;
  v_id uuid;
begin
  if v_tenant is null then
    raise exception '회사 정보를 확인할 수 없습니다.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_rows from public.data_check_collect() r;

  -- "검사 대상 수" — 화면에 "무엇을 몇 개 봤는지" 보여 주려고 센다.
  select jsonb_build_object(
    'cache_vs_ledger', (select count(*) from public.inventory where tenant_id = v_tenant and is_demo = public.is_demo_actor()),
    'order_date', (select count(*) from public.inventory_transactions where tenant_id = v_tenant and is_demo = public.is_demo_actor() and reference ~ '^(sales|purchase)_order(_reversal)?:'),
    'order_net', (select (select count(*) from public.sales_orders where tenant_id = v_tenant and is_demo = public.is_demo_actor())
                       + (select count(*) from public.purchase_orders where tenant_id = v_tenant and is_demo = public.is_demo_actor())),
    'fifo_layer', (select count(*) from public.purchase_order_items where tenant_id = v_tenant and is_demo = public.is_demo_actor()),
    'fifo_overuse', (select count(*) from public.sales_order_items where tenant_id = v_tenant and is_demo = public.is_demo_actor()),
    'transfer_net', (select count(distinct reference) from public.inventory_transactions where tenant_id = v_tenant and is_demo = public.is_demo_actor() and reference like 'stock\_transfer%'),
    'negative_stock', (select count(*) from public.inventory where tenant_id = v_tenant and is_demo = public.is_demo_actor()),
    'pending_future', (select count(distinct product_id) from public.inventory_transactions where tenant_id = v_tenant and is_demo = public.is_demo_actor()),
    'tenant_mix', (select count(*) from public.inventory_transactions where tenant_id = v_tenant and is_demo = public.is_demo_actor())
  ) into v_targets;

  select coalesce(jsonb_agg(jsonb_build_object(
    'key', m.k, 'label', m.label, 'severity', m.sev,
    'target', coalesce((v_targets ->> m.k)::bigint, 0),
    'count', (select count(*) from jsonb_array_elements(v_rows) e where e ->> 'c_key' = m.k)
  ) order by m.ord), '[]'::jsonb)
  into v_summary
  from (values
    (1, 'cache_vs_ledger', 'error', '저장 재고 = 입출고 기록 합계'),
    (2, 'order_date', 'error', '한 전표에 딸린 입출고 기록의 날짜가 같음 (되돌림·수정 포함)'),
    (3, 'order_net', 'error', '전표 ↔ 입출고 기록 짝 (살아 있는 전표는 수량 그대로, 삭제된 전표는 합 0)'),
    (4, 'fifo_layer', 'error', '입고분 남은 수량 = 입고 수량 − 출고에 쓴 수량'),
    (5, 'fifo_overuse', 'error', '출고 줄이 쓴 입고분이 출고 수량을 넘지 않음'),
    (6, 'transfer_net', 'error', '창고 이동은 출발·도착 합이 0'),
    (7, 'negative_stock', 'info', '마이너스 재고 품목'),
    (8, 'pending_future', 'info', '날짜가 아직 안 된 예정분이 있는 품목'),
    (9, 'tenant_mix', 'error', '다른 회사 품목이 섞이지 않음')
  ) as m(ord, k, sev, label);

  select coalesce(sum((s ->> 'count')::int) filter (where s ->> 'severity' = 'error'), 0),
         coalesce(sum((s ->> 'count')::int) filter (where s ->> 'severity' = 'info'), 0)
  into v_problem, v_info
  from jsonb_array_elements(v_summary) s;

  -- 상세는 항목별 최대 200건(문제가 아주 많아도 이력 한 줄이 커지지 않게).
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', r.c_key, 'severity', r.c_severity, 'product_id', r.c_product_id, 'warehouse_id', r.c_warehouse_id,
    'ref_id', r.c_ref_id, 'label', r.c_label, 'expected', r.c_expected, 'actual', r.c_actual, 'detail', r.c_detail
  )), '[]'::jsonb)
  into v_details
  from (
    select x.*, row_number() over (partition by x.c_key order by x.c_label) as rn
    from jsonb_to_recordset(v_rows) as x(
      c_key text, c_severity text, c_product_id uuid, c_warehouse_id uuid, c_ref_id uuid,
      c_label text, c_expected numeric, c_actual numeric, c_detail text
    )
  ) r
  where r.rn <= 200;

  insert into public.data_check_runs
    (tenant_id, trigger_kind, run_by, duration_ms, check_count, problem_count, info_count, summary, details)
  values
    (v_tenant, p_kind, p_actor,
     (extract(epoch from (clock_timestamp() - v_start)) * 1000)::int,
     jsonb_array_length(v_summary), v_problem, v_info, v_summary, v_details)
  returning id into v_id;

  -- 이력은 최근 120건만 남긴다(자동 검사가 매일 돌아도 표가 무한히 커지지 않게).
  delete from public.data_check_runs
  where tenant_id = v_tenant
    and id in (
      select d.id from public.data_check_runs d
      where d.tenant_id = v_tenant
      order by d.run_at desc, d.id
      offset 120
    );

  return v_id;
end;
$$;

revoke all on function public.data_check_run_internal(text, uuid) from public;

-- 화면의 [지금 검사]
create or replace function public.run_data_checks()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  return public.data_check_run_internal('manual', auth.uid());
end;
$$;

revoke all on function public.run_data_checks() from public;
grant execute on function public.run_data_checks() to authenticated;

-- 자동 검사(GitHub Actions 크론 → 서버 → 이 함수, service_role 전용).
-- 그 회사 관리자 한 명의 신분으로 "현재 회사"를 잡은 뒤 같은 점검을 돌린다(점검 본체가 현재 회사 기준이라).
create or replace function public.run_data_checks_for_tenant(p_tenant uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  select tm.user_id into v_user
  from public.tenant_members tm
  join public.profiles pr on pr.id = tm.user_id
  where tm.tenant_id = p_tenant
    and pr.role = 'admin'
    and coalesce((to_jsonb(pr) ->> 'is_demo')::boolean, false) = false
  order by tm.user_id
  limit 1;
  if v_user is null then
    return null;
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  -- 그 관리자의 "현재 회사"가 요청한 회사와 다르면(플랫폼 운영자가 다른 회사에 들어가 있는 중이거나, 요금제 만료로 회사가 안 잡히는 경우) 다른 회사 이름으로 점검이 남지 않게 건너뛴다.
  if public.current_tenant_id() is distinct from p_tenant then
    return null;
  end if;
  return public.data_check_run_internal('auto', null);
end;
$$;

revoke all on function public.run_data_checks_for_tenant(uuid) from public, anon, authenticated;
grant execute on function public.run_data_checks_for_tenant(uuid) to service_role;

-- ───────── 바로잡기: 날짜 어긋남(관리자만) ─────────
-- 어긋난 묶음의 입출고 기록 날짜를 "맞는 날짜"로 맞춘다. 수량·금액·재고는 안 바뀌고 입출고내역의 순서/잔량만 바로잡힌다.
-- 이전 값은 이력(data_check_runs, trigger_kind='fix')의 details 에 남겨 되돌릴 수 있게 한다.
create or replace function public.fix_order_date_mismatches()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_g record;
  v_changed integer := 0;
  v_n integer;
  v_details jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  if not public.is_admin() then
    raise exception '관리자만 실행할 수 있습니다.';
  end if;

  for v_g in select * from public.data_check_order_date_groups() loop
    update public.inventory_transactions t
    set transaction_date = v_g.g_right_date
    where t.tenant_id = v_tenant
      and t.is_demo = public.is_demo_actor()
      and t.transaction_date <> v_g.g_right_date
      and t.reference in (v_g.g_kind || '_order:' || v_g.g_oid, v_g.g_kind || '_order_reversal:' || v_g.g_oid);
    get diagnostics v_n = row_count;
    v_changed := v_changed + v_n;
    v_details := v_details || jsonb_build_object(
      'key', 'order_date', 'ref_id', v_g.g_oid, 'label', v_g.g_kind || ' order',
      'detail', '기록 날짜 ' || v_g.g_dates || ' → ' || to_char(v_g.g_right_date, 'YYYY-MM-DD'), 'rows', v_n
    );
  end loop;

  insert into public.data_check_runs (tenant_id, trigger_kind, run_by, check_count, summary, details, note)
  values (v_tenant, 'fix', auth.uid(), 0, '[]'::jsonb, v_details, '입출고 기록 날짜 ' || v_changed || '건 바로잡음');

  return v_changed;
end;
$$;

revoke all on function public.fix_order_date_mismatches() from public;
grant execute on function public.fix_order_date_mismatches() to authenticated;
