-- 318: 옛 입고분 정합이 운영에서 "statement timeout"으로 멈춘 문제(317 운영 확인에서 나옴).
-- 원인(코드로 추정): 정합 계산이 품목 하나를 처리할 때마다 "전 품목의 최근 180일 입고 전 출고(list_unlinked_sale_shortfalls)"를 통째로 계산했고,
--  적용 함수는 그 계산을 두 번(정리할 양 + 계획) 했다. 이제 그 품목의 출고 줄만 계산하고, 적용은 계산한 양을 계획에 넘겨 한 번만 계산한다.
--  · 계산 규칙은 317과 같다: 정리할 양 = 입고분 남은 합계 − max(실제 재고, 0) − 최근 180일 입고 전 출고 부족분(그 품목).

-- 한 품목의 최근 180일 입고 전 출고 부족분(312 list_unlinked_sale_shortfalls 와 같은 규칙, 그 품목 줄만).
create or replace function public.fifo_reconcile_real_shortfall(p_product_id uuid)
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
    ) b
    where b.fifo_deficit > 0
  ) s
  where s.projected < 0
$$;

create or replace function public.fifo_reconcile_excess(p_product_id uuid)
returns numeric
language sql
stable
as $$
  select greatest(
    coalesce((select sum(poi.remaining_quantity) from public.purchase_order_items poi where poi.product_id = p_product_id and poi.remaining_quantity > 0), 0)
    - greatest(coalesce((select sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end)
                         from public.inventory_transactions t where t.product_id = p_product_id), 0), 0)
    - public.fifo_reconcile_real_shortfall(p_product_id)
  , 0)
$$;

-- 목록: 먼저 "남은 합계 > 재고"인 품목만 추려서(싼 계산) 그 품목들만 부족분을 계산한다.
create or replace function public.list_fifo_reconcile_products(p_limit integer default 200)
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
  cross join lateral (select public.fifo_reconcile_real_shortfall(b.id) as u) f
  where b.r - greatest(b.s, 0) - f.u > 0
  order by 7 desc, b.name asc
  limit greatest(coalesce(p_limit, 200), 1)
$$;

-- 계획: 정리할 양을 밖에서 받으면 다시 계산하지 않는다(적용 함수가 이미 계산한 값).
drop function if exists public.fifo_reconcile_plan(uuid);
create or replace function public.fifo_reconcile_plan(p_product_id uuid, p_excess numeric default null)
returns table (
  purchase_order_item_id uuid, purchase_order_id uuid, purchase_date date, doc_no bigint, supplier_name text,
  unit_cost numeric, quantity numeric, remaining_quantity numeric, reduce_quantity numeric
)
language sql
stable
as $$
  with ex as (select coalesce(p_excess, public.fifo_reconcile_excess(p_product_id)) as e),
  lots as (
    select poi.id, po.id as po_id, po.purchase_date, po.doc_no, sup.name::text as sname, poi.unit_cost, poi.quantity, poi.remaining_quantity, poi.created_at,
           coalesce(sum(poi.remaining_quantity) over (order by po.purchase_date, poi.created_at, poi.id rows between unbounded preceding and 1 preceding), 0) as before_sum
    from public.purchase_order_items poi
    join public.purchase_orders po on po.id = poi.purchase_order_id
    left join public.suppliers sup on sup.id = po.supplier_id
    where poi.product_id = p_product_id and poi.remaining_quantity > 0
  )
  select l.id, l.po_id, l.purchase_date, l.doc_no, l.sname, l.unit_cost, l.quantity, l.remaining_quantity,
         least(l.remaining_quantity, greatest(ex.e - l.before_sum, 0))
  from lots l cross join ex
  order by l.purchase_date, l.created_at, l.id
$$;

create or replace function public.apply_fifo_reconcile(p_product_id uuid, p_expected_excess numeric)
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

  insert into public.fifo_reconcile_batches (product_id, reduced_quantity, lot_count)
  values (p_product_id, v_excess, 1)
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

revoke all on function public.fifo_reconcile_real_shortfall(uuid) from public;
revoke all on function public.fifo_reconcile_plan(uuid, numeric) from public;
grant execute on function public.fifo_reconcile_real_shortfall(uuid) to authenticated;
grant execute on function public.fifo_reconcile_plan(uuid, numeric) to authenticated;
