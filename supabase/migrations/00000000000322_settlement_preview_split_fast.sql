-- 322: 정리 기준일 미리보기·입고분 정합 목록이 운영에서 "statement timeout"으로 멈춘 문제(321 운영 확인에서 나옴).
-- 원인(코드로 추정): ① 321의 부족 줄 계산이 품목 하나만 볼 때도 최근 출고 전체를 훑었고(품목 조건이 인덱스를 못 탐), 줄마다 조정 합계를 두 번 계산했다.
--  ② 미리보기가 정합 목록 계산 2번 + 입고 전 출고 10년치 + 데이터 점검 전체를 한 요청에 몰아서 했다.
-- 고침: ① 품목 조건을 인덱스를 타는 모양으로 바꾸고 조정 합계는 줄마다 한 번만 계산 ② 미리보기를 요청 3개(정합 / 입고 전 출고 수 / 점검 참고 수)로 나눠 화면이 동시에 부른다 —
--  요청마다 따로 시간 제한을 받는다. 계산 규칙은 321과 같다(시험으로 같은 결과를 확인).

create or replace function public.shortfall_lines(p_days integer default 180, p_lot uuid default null, p_after date default null)
returns table (
  soi_id uuid, so_id uuid, order_date date, doc_no bigint, customer_id uuid, warehouse_id uuid,
  product_id uuid, lot_product_id uuid, quantity numeric, unit_cost numeric,
  shortfall numeric, covered numeric, shortfall_left numeric
)
language sql
stable
as $$
  with base as (
    select soi.id as soi_id, so.id as so_id, so.order_date, so.doc_no, so.customer_id, so.warehouse_id, so.is_demo, soi.tenant_id,
           soi.product_id, soi.quantity, soi.unit_cost,
           soi.quantity - coalesce((select sum(fc.consumed_quantity) from public.fifo_consumptions fc where fc.sales_order_item_id = soi.id), 0) as fifo_deficit,
           coalesce((select pp.parent_product_id from public.products pp where pp.id = soi.product_id), soi.product_id) as lot_product_id
    from public.sales_order_items soi
    join public.sales_orders so on so.id = soi.sales_order_id
    where soi.product_id is not null and not so.is_return and not so.is_carryover
      and so.order_date >= (now() at time zone 'Asia/Seoul')::date - greatest(coalesce(p_days, 180), 1)
      and so.order_date > coalesce(greatest(p_after, public.settled_until()), p_after, public.settled_until(), date '0001-01-01')
      -- 품목 조건은 product_id 에 직접 걸어야 인덱스를 탄다(모품목 자신 + 그 파생 품목)
      and (p_lot is null or soi.product_id = p_lot or soi.product_id in (select pp.id from public.products pp where pp.parent_product_id = p_lot))
  ),
  pos as (
    select b.*, least(b.fifo_deficit, -public.stock_projected_on(b.tenant_id, b.is_demo, b.lot_product_id, b.warehouse_id, b.order_date)) as s
    from base b
    where b.fifo_deficit > 0
  ),
  win as (
    select n.*,
           coalesce(sum(n.s) over (partition by n.lot_product_id, n.warehouse_id order by n.order_date, n.soi_id rows between unbounded preceding and 1 preceding), 0) as older
    from pos n
    where n.s > 0
  ),
  cov as (
    select w.*, least(w.s, greatest(0, a.adj - w.older)) as covered
    from win w
    cross join lateral (
      select coalesce(sum(t.quantity), 0) as adj
      from public.inventory_transactions t
      where t.product_id = w.lot_product_id and t.warehouse_id is not distinct from w.warehouse_id
        and t.type = 'adjustment' and t.quantity > 0 and t.transaction_date > w.order_date
    ) a
  )
  select c.soi_id, c.so_id, c.order_date, c.doc_no, c.customer_id, c.warehouse_id, c.product_id, c.lot_product_id, c.quantity, c.unit_cost,
         c.s, c.covered, c.s - c.covered
  from cov c
$$;

-- 미리보기 ① 정합할 품목·차감 수량(정합 목록 계산 한 번)
drop function if exists public.settlement_preview(date);
create or replace function public.settlement_preview(p_cutoff date)
returns table (product_count integer, reduced_quantity numeric)
language plpgsql
as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  return query
  select count(*)::integer, coalesce(sum(l.excess), 0)
  from public.list_fifo_reconcile_products(100000, p_cutoff) l;
end;
$$;

-- 미리보기 ② 기준일 이전 입고 전 출고 줄 수
create or replace function public.settlement_shortfall_count(p_cutoff date)
returns integer
language plpgsql
as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  return (select count(*)::integer from public.shortfall_lines(3650) l where l.order_date <= p_cutoff and l.shortfall_left > 0);
end;
$$;

-- ③ 데이터 점검 참고 항목 수는 기존 settle_data_check_acks(reason, false) 를 따로 부른다.

-- 시작 — 미리보기의 정합 값만 다시 확인하고(무거운 계산 한 번), 입고 전 출고 줄 수는 화면이 본 값을 참고용으로 받아 적는다.
drop function if exists public.begin_settlement(date, integer, numeric);
create or replace function public.begin_settlement(p_cutoff date, p_expected_products integer, p_expected_quantity numeric, p_shortfall_lines integer default 0)
returns uuid
language plpgsql
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_prev date := public.settled_until();
  v_pv record;
  v_id uuid;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then raise exception '관리자만 정리 기준일을 선언할 수 있습니다.'; end if;
  if p_cutoff is null or p_cutoff > v_today then raise exception '기준일은 오늘 이전 날짜여야 합니다.'; end if;
  if v_prev is not null and p_cutoff <= v_prev then raise exception '이미 % 까지 정리돼 있습니다. 그보다 늦은 날짜를 고르세요.', to_char(v_prev, 'YYYY-MM-DD'); end if;
  if exists (select 1 from public.inventory_settlements where status = 'running' and undone_at is null) then
    raise exception '진행 중인 정리 기준일이 있습니다. 이어서 적용하거나 되돌린 뒤 다시 선언하세요.';
  end if;

  select * into v_pv from public.settlement_preview(p_cutoff);
  if p_expected_products is null or p_expected_quantity is null or v_pv.product_count <> p_expected_products or abs(v_pv.reduced_quantity - p_expected_quantity) > 0.0001 then
    raise exception '미리보기를 본 뒤 데이터가 바뀌었습니다(화면 %개·%, 지금 %개·%). 미리보기를 다시 눌러 확인해 주세요.', p_expected_products, p_expected_quantity, v_pv.product_count, v_pv.reduced_quantity;
  end if;

  insert into public.inventory_settlements (cutoff_date, prev_settled_until, product_count, reduced_quantity, shortfall_lines, ack_rows, ack_reason, status)
  values (p_cutoff, v_prev, v_pv.product_count, v_pv.reduced_quantity, greatest(coalesce(p_shortfall_lines, 0), 0), 0, '정리 기준일 ' || to_char(p_cutoff, 'YYYY-MM-DD'), 'running')
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.settlement_preview(date) from public;
revoke all on function public.settlement_shortfall_count(date) from public;
revoke all on function public.begin_settlement(date, integer, numeric, integer) from public;
grant execute on function public.settlement_preview(date) to authenticated;
grant execute on function public.settlement_shortfall_count(date) to authenticated;
grant execute on function public.begin_settlement(date, integer, numeric, integer) to authenticated;
