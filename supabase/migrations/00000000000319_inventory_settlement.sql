-- 319: 정리 기준일 — "이 날짜 이전 기록은 확정, 현재 재고가 기준"을 관리자가 선언한다(옛 입고분·옛 입고 전 출고·참고 점검 항목을 한 번에 닫는다).
--  · 선언하면 ① 모든 품목의 옛 입고분을 정합(317의 정합을 전 품목에) ② 기준일 이전 "입고 전 출고"는 목록에서 빠짐 ③ 데이터 점검의 "참고" 항목은 확인함 처리
--    (오류 항목은 기존 규칙대로 숨기지 않는다) — 데이터는 지우지 않고 표시만 바꾼다. 옛 출고의 원가(임시 원가)는 바뀌지 않는다.
--  · 되돌리기: 가장 최근 선언만, 관리자만. 정합 묶음 되돌림 + 확인함 해제 + 기준일 복원.
--  · 판매 금액·세금계산서·재고 수량·입출고 기록은 바뀌지 않는다. 함수는 invoker(회사 격리 RLS 적용), 데이터 점검 확인함만 점검 함수가 definer 라 작은 definer 도우미로 한다.

-- 1) 선언 기록 ---------------------------------------------------------
create table public.inventory_settlements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  cutoff_date date not null,
  prev_settled_until date,
  product_count integer not null default 0,
  reduced_quantity numeric not null default 0,
  shortfall_lines integer not null default 0,
  ack_rows integer not null default 0,
  ack_reason text not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  undone_at timestamptz,
  undone_by uuid references public.profiles (id) on delete set null
);
alter table public.inventory_settlements enable row level security;
create policy "inventory_settlements_tenant_isolation" on public.inventory_settlements
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "inventory_settlements_demo_isolation" on public.inventory_settlements
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "inventory_settlements_select_authenticated" on public.inventory_settlements
  for select using (auth.role() = 'authenticated');
create policy "inventory_settlements_insert_admin" on public.inventory_settlements
  for insert with check (public.is_admin());
create policy "inventory_settlements_update_admin" on public.inventory_settlements
  for update using (public.is_admin()) with check (public.is_admin());
create trigger inventory_settlements_guard_write before insert or update or delete on public.inventory_settlements
  for each row execute function public.guard_internal_stock_write();

alter table public.fifo_reconcile_batches add column settlement_id uuid references public.inventory_settlements (id) on delete cascade;
create index fifo_reconcile_batches_settlement_idx on public.fifo_reconcile_batches (settlement_id) where settlement_id is not null;

-- 지금 유효한 정리 기준일(되돌리지 않은 선언 중 가장 늦은 날짜). 없으면 null.
create or replace function public.settled_until()
returns date
language sql
stable
as $$ select max(cutoff_date) from public.inventory_settlements where undone_at is null $$;

-- 2) 입고 전 출고 목록 — 기준일 이전 출고는 뺀다(312 정의에 한 줄 추가) --------------------
create or replace function public.list_unlinked_sale_shortfalls(p_limit integer default 300, p_days integer default 180)
returns table (
  sales_order_item_id uuid, sales_order_id uuid, order_date date, doc_no bigint, customer_name text,
  product_id uuid, product_name text, sku text, quantity numeric, shortfall numeric, unit_cost numeric, product_cost numeric, candidate_count integer
)
language sql
stable
as $$
  select s.soi_id, s.so_id, s.order_date, s.doc_no, c.name::text,
         s.product_id, p.name::text, p.sku::text, s.quantity,
         least(s.fifo_deficit, -s.projected), s.unit_cost, coalesce(p.cost, 0),
         (select count(*)::integer from (
            select 1 from public.purchase_order_items poi
            join public.purchase_orders po on po.id = poi.purchase_order_id
            where poi.product_id = s.lot_product_id and poi.remaining_quantity > 0
              and po.purchase_date between s.order_date - 7 and s.order_date + 365
            limit 30) x)
  from (
    select b.*, public.stock_projected_on(b.tenant_id, b.is_demo, b.lot_product_id, b.warehouse_id, b.order_date) as projected
    from (
      select soi.id as soi_id, so.id as so_id, so.order_date, so.doc_no, so.customer_id, so.warehouse_id, so.is_demo, soi.tenant_id, soi.product_id, soi.quantity, soi.unit_cost,
             soi.quantity - coalesce((select sum(fc.consumed_quantity) from public.fifo_consumptions fc where fc.sales_order_item_id = soi.id), 0) as fifo_deficit,
             coalesce((select pp.parent_product_id from public.products pp where pp.id = soi.product_id), soi.product_id) as lot_product_id
      from public.sales_order_items soi
      join public.sales_orders so on so.id = soi.sales_order_id
      where soi.product_id is not null and not so.is_return and not so.is_carryover
        and so.order_date >= (now() at time zone 'Asia/Seoul')::date - greatest(coalesce(p_days, 180), 1)
        and so.order_date > coalesce(public.settled_until(), date '0001-01-01')
    ) b
    where b.fifo_deficit > 0
  ) s
  left join public.customers c on c.id = s.customer_id
  left join public.products p on p.id = s.product_id
  where s.projected < 0
  order by s.order_date desc, s.soi_id asc
  limit greatest(coalesce(p_limit, 300), 1)
$$;

-- 3) 정합 계산 — 기준일 이전 출고의 부족분은 "닫힌 것"이라 빼지 않는다(p_after: 선언 전 미리보기용 기준일) -------------
drop function if exists public.fifo_reconcile_real_shortfall(uuid);
create or replace function public.fifo_reconcile_real_shortfall(p_product_id uuid, p_after date default null)
returns numeric
language sql
stable
as $$
  select coalesce(sum(least(s.fifo_deficit, -s.projected)), 0)
  from (
    select b.fifo_deficit,
           public.stock_projected_on(b.tenant_id, b.is_demo, p_product_id, b.warehouse_id, b.order_date) as projected
    from (
      select so.order_date, so.warehouse_id, so.is_demo, soi.tenant_id,
             soi.quantity - coalesce((select sum(fc.consumed_quantity) from public.fifo_consumptions fc where fc.sales_order_item_id = soi.id), 0) as fifo_deficit
      from public.sales_order_items soi
      join public.sales_orders so on so.id = soi.sales_order_id
      where soi.product_id in (select p_product_id union all select pp.id from public.products pp where pp.parent_product_id = p_product_id)
        and not so.is_return and not so.is_carryover
        and so.order_date >= (now() at time zone 'Asia/Seoul')::date - 180
        and so.order_date > coalesce(greatest(p_after, public.settled_until()), p_after, public.settled_until(), date '0001-01-01')
    ) b
    where b.fifo_deficit > 0
  ) s
  where s.projected < 0
$$;

drop function if exists public.fifo_reconcile_excess(uuid);
create or replace function public.fifo_reconcile_excess(p_product_id uuid, p_after date default null)
returns numeric
language sql
stable
as $$
  select greatest(
    coalesce((select sum(poi.remaining_quantity) from public.purchase_order_items poi where poi.product_id = p_product_id and poi.remaining_quantity > 0), 0)
    - greatest(coalesce((select sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end)
                         from public.inventory_transactions t where t.product_id = p_product_id), 0), 0)
    - public.fifo_reconcile_real_shortfall(p_product_id, p_after)
  , 0)
$$;

drop function if exists public.list_fifo_reconcile_products(integer);
create or replace function public.list_fifo_reconcile_products(p_limit integer default 200, p_after date default null)
returns table (
  product_id uuid, product_name text, sku text, stock numeric, remaining_total numeric, real_shortfall numeric, excess numeric,
  lot_count integer, oldest_date date
)
language sql
stable
as $$
  with lots as (
    select poi.product_id, sum(poi.remaining_quantity) as r, count(*)::integer as n, min(po.purchase_date) as oldest
    from public.purchase_order_items poi
    join public.purchase_orders po on po.id = poi.purchase_order_id
    where poi.remaining_quantity > 0 and poi.product_id is not null
    group by poi.product_id
  ),
  stk as (
    select t.product_id, sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) as s
    from public.inventory_transactions t
    where t.product_id in (select product_id from lots)
    group by t.product_id
  ),
  base as (
    select p.id, p.name::text as name, p.sku::text as sku, coalesce(stk.s, 0) as s, l.r, l.n, l.oldest
    from lots l
    join public.products p on p.id = l.product_id
    left join stk on stk.product_id = l.product_id
    where l.r - greatest(coalesce(stk.s, 0), 0) > 0
  )
  select b.id, b.name, b.sku, b.s, b.r, f.u, b.r - greatest(b.s, 0) - f.u, b.n, b.oldest
  from base b
  cross join lateral (select public.fifo_reconcile_real_shortfall(b.id, p_after) as u) f
  where b.r - greatest(b.s, 0) - f.u > 0
  order by 7 desc, b.name asc
  limit greatest(coalesce(p_limit, 200), 1)
$$;

-- 정합 적용 — 선언이 부를 때 묶음에 선언 번호(p_settlement_id)를 남긴다.
drop function if exists public.apply_fifo_reconcile(uuid, numeric);
create or replace function public.apply_fifo_reconcile(p_product_id uuid, p_expected_excess numeric, p_settlement_id uuid default null)
returns uuid
language plpgsql
as $$
declare
  v_excess numeric;
  v_batch uuid;
  v_row record;
  v_total numeric := 0;
  v_lots integer := 0;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then
    raise exception '관리자만 옛 입고분을 정합할 수 있습니다.';
  end if;
  if p_product_id is null then raise exception '품목을 골라 주세요.'; end if;

  perform 1 from public.purchase_order_items where product_id = p_product_id and remaining_quantity > 0 for update;
  v_excess := public.fifo_reconcile_excess(p_product_id);
  if v_excess <= 0 then raise exception '정리할 입고분이 없습니다.'; end if;
  if p_expected_excess is null or abs(v_excess - p_expected_excess) > 0.0001 then
    raise exception '화면을 연 뒤 재고나 입고분이 바뀌었습니다(화면 %, 지금 %). 새로고침 후 다시 확인해 주세요.', p_expected_excess, v_excess;
  end if;

  insert into public.fifo_reconcile_batches (product_id, reduced_quantity, lot_count, settlement_id)
  values (p_product_id, v_excess, 1, p_settlement_id)
  returning id into v_batch;

  for v_row in select * from public.fifo_reconcile_plan(p_product_id, v_excess) where reduce_quantity > 0 loop
    update public.purchase_order_items set remaining_quantity = remaining_quantity - v_row.reduce_quantity where id = v_row.purchase_order_item_id;
    insert into public.fifo_consumptions (purchase_order_item_id, consumed_quantity, consumed_unit_cost, consumed_by_type, reconcile_batch_id, created_by)
    values (v_row.purchase_order_item_id, v_row.reduce_quantity, v_row.unit_cost, 'reconcile', v_batch, auth.uid());
    v_total := v_total + v_row.reduce_quantity;
    v_lots := v_lots + 1;
  end loop;

  update public.fifo_reconcile_batches set reduced_quantity = v_total, lot_count = greatest(v_lots, 1) where id = v_batch;
  return v_batch;
end;
$$;

-- 4) 데이터 점검 "참고" 항목 확인함 도우미(점검 함수가 definer 라 여기도 definer — 관리자·회사 격리는 안에서 막는다) ------------------
create or replace function public.settle_data_check_acks(p_reason text, p_apply boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  v_n integer;
begin
  if auth.uid() is null then raise exception '인증되지 않은 요청입니다.'; end if;
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  if p_apply then
    insert into public.data_check_acks (tenant_id, is_demo, check_key, row_key, reason)
    select v_tenant, v_demo, c.k, c.rk, p_reason
    from (select distinct x.c_key as k, public.data_check_row_key(x.c_product_id, x.c_warehouse_id, x.c_ref_id) as rk
          from public.data_check_collect() x
          where x.c_key = any (public.data_check_ackable_keys())) c
    where not exists (select 1 from public.data_check_acks a where a.tenant_id = v_tenant and a.is_demo = v_demo and a.check_key = c.k and (a.row_key is null or a.row_key = c.rk))
    on conflict do nothing;
    get diagnostics v_n = row_count;
  else
    select count(*)::integer into v_n
    from (select distinct x.c_key as k, public.data_check_row_key(x.c_product_id, x.c_warehouse_id, x.c_ref_id) as rk
          from public.data_check_collect() x
          where x.c_key = any (public.data_check_ackable_keys())) c
    where not exists (select 1 from public.data_check_acks a where a.tenant_id = v_tenant and a.is_demo = v_demo and a.check_key = c.k and (a.row_key is null or a.row_key = c.rk));
  end if;
  return v_n;
end;
$$;

create or replace function public.settle_data_check_unack(p_reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if auth.uid() is null then raise exception '인증되지 않은 요청입니다.'; end if;
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  delete from public.data_check_acks where tenant_id = public.current_tenant_id() and is_demo = public.is_demo_actor() and reason = p_reason;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- 5) 미리보기·선언·되돌리기 ----------------------------------------------
create or replace function public.settlement_preview(p_cutoff date)
returns table (product_count integer, reduced_quantity numeric, shortfall_lines integer, ack_rows integer)
language plpgsql
as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  return query
  select (select count(*)::integer from public.list_fifo_reconcile_products(100000, p_cutoff)),
         (select coalesce(sum(excess), 0) from public.list_fifo_reconcile_products(100000, p_cutoff)),
         (select count(*)::integer from public.list_unlinked_sale_shortfalls(100000, 3650) s where s.order_date <= p_cutoff),
         public.settle_data_check_acks('preview', false);
end;
$$;

create or replace function public.apply_settlement(p_cutoff date, p_expected_products integer, p_expected_quantity numeric)
returns uuid
language plpgsql
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_prev date := public.settled_until();
  v_pv record;
  v_id uuid;
  v_row record;
  v_reason text;
  v_acks integer;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then raise exception '관리자만 정리 기준일을 선언할 수 있습니다.'; end if;
  if p_cutoff is null or p_cutoff > v_today then raise exception '기준일은 오늘 이전 날짜여야 합니다.'; end if;
  if v_prev is not null and p_cutoff <= v_prev then raise exception '이미 % 까지 정리돼 있습니다. 그보다 늦은 날짜를 고르세요.', to_char(v_prev, 'YYYY-MM-DD'); end if;

  select * into v_pv from public.settlement_preview(p_cutoff);
  if p_expected_products is null or p_expected_quantity is null or v_pv.product_count <> p_expected_products or abs(v_pv.reduced_quantity - p_expected_quantity) > 0.0001 then
    raise exception '미리보기를 본 뒤 데이터가 바뀌었습니다(화면 %개·%, 지금 %개·%). 미리보기를 다시 눌러 확인해 주세요.', p_expected_products, p_expected_quantity, v_pv.product_count, v_pv.reduced_quantity;
  end if;

  v_reason := '정리 기준일 ' || to_char(p_cutoff, 'YYYY-MM-DD');
  insert into public.inventory_settlements (cutoff_date, prev_settled_until, product_count, reduced_quantity, shortfall_lines, ack_rows, ack_reason)
  values (p_cutoff, v_prev, v_pv.product_count, v_pv.reduced_quantity, v_pv.shortfall_lines, 0, v_reason)
  returning id into v_id;

  -- 기준일이 이미 적용된 상태(settled_until)로 정합한다 — 기준일 이전 부족분은 닫혔다고 보고 남은 수량에서 뺀다.
  for v_row in select * from public.list_fifo_reconcile_products(100000) loop
    perform public.apply_fifo_reconcile(v_row.product_id, v_row.excess, v_id);
  end loop;

  v_acks := public.settle_data_check_acks(v_reason, true);
  update public.inventory_settlements set ack_rows = v_acks where id = v_id;
  return v_id;
end;
$$;

create or replace function public.undo_settlement(p_id uuid)
returns void
language plpgsql
as $$
declare
  v_s record;
  v_b record;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then raise exception '관리자만 되돌릴 수 있습니다.'; end if;
  select * into v_s from public.inventory_settlements where id = p_id for update;
  if not found then raise exception '정리 기준일 기록을 찾을 수 없습니다.'; end if;
  if v_s.undone_at is not null then raise exception '이미 되돌린 기록입니다.'; end if;
  if v_s.cutoff_date <> public.settled_until() then raise exception '가장 최근에 선언한 기준일만 되돌릴 수 있습니다.'; end if;

  for v_b in select id from public.fifo_reconcile_batches where settlement_id = p_id and undone_at is null loop
    perform public.undo_fifo_reconcile(v_b.id);
  end loop;
  perform public.settle_data_check_unack(v_s.ack_reason);
  update public.inventory_settlements set undone_at = now(), undone_by = auth.uid() where id = p_id;
end;
$$;

revoke all on function public.settled_until() from public;
revoke all on function public.fifo_reconcile_real_shortfall(uuid, date) from public;
revoke all on function public.fifo_reconcile_excess(uuid, date) from public;
revoke all on function public.list_fifo_reconcile_products(integer, date) from public;
revoke all on function public.apply_fifo_reconcile(uuid, numeric, uuid) from public;
revoke all on function public.settle_data_check_acks(text, boolean) from public, anon;
revoke all on function public.settle_data_check_unack(text) from public, anon;
revoke all on function public.settlement_preview(date) from public;
revoke all on function public.apply_settlement(date, integer, numeric) from public;
revoke all on function public.undo_settlement(uuid) from public;
grant execute on function public.settled_until() to authenticated;
grant execute on function public.fifo_reconcile_real_shortfall(uuid, date) to authenticated;
grant execute on function public.fifo_reconcile_excess(uuid, date) to authenticated;
grant execute on function public.list_fifo_reconcile_products(integer, date) to authenticated;
grant execute on function public.apply_fifo_reconcile(uuid, numeric, uuid) to authenticated;
grant execute on function public.settle_data_check_acks(text, boolean) to authenticated;
grant execute on function public.settle_data_check_unack(text) to authenticated;
grant execute on function public.settlement_preview(date) to authenticated;
grant execute on function public.apply_settlement(date, integer, numeric) to authenticated;
grant execute on function public.undo_settlement(uuid) to authenticated;
