-- 320: 출고일 뒤 재고실사·조정으로 이미 채워진 "입고 전 출고"는 정리 대상에서 뺀다(운영 확인에서 나온 구멍).
--  · 예: 11/16에 재고 0인데 400개를 팔았고, 11/30에 100개가 입고됐고, 12/01 재고실사가 +300으로 재고를 0에 맞췄다 → 부족분은 실사가 이미 정리했다.
--    이때 나중 입고분을 그 옛 출고에 연결하면, 실물은 창고에 있는데 입고분 남은 수량만 줄어 "입고분 합계 < 실제 재고"가 되고 이후 판매가 원가를 못 찾는다.
--  · 규칙: 그 품목·창고에서 출고일 뒤에 "늘리는 조정(재고실사·조정, quantity > 0)"이 있으면 그 출고 줄은 실사로 정리된 것으로 본다.
--    입고 전 출고 목록·연결 후보·연결·정합의 "부족분 제외 계산"이 모두 같은 규칙(shortfall_covered_by_adjustment) 하나를 쓴다.

create or replace function public.shortfall_covered_by_adjustment(p_lot_product uuid, p_warehouse uuid, p_date date)
returns boolean
language sql
stable
as $$
  select exists (
    select 1 from public.inventory_transactions t
    where t.product_id = p_lot_product
      and t.warehouse_id is not distinct from p_warehouse
      and t.type = 'adjustment'
      and t.quantity > 0
      and t.transaction_date > p_date
  )
$$;

-- 입고 전 출고 목록(319 정의에 조건 한 줄)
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
      and not public.shortfall_covered_by_adjustment(b.lot_product_id, b.warehouse_id, b.order_date)
  ) s
  left join public.customers c on c.id = s.customer_id
  left join public.products p on p.id = s.product_id
  where s.projected < 0
  order by s.order_date desc, s.soi_id asc
  limit greatest(coalesce(p_limit, 300), 1)
$$;

-- 정합의 "입고 전 출고 부족분 제외" 계산(319 정의에 같은 조건)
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
      and not public.shortfall_covered_by_adjustment(p_product_id, b.warehouse_id, b.order_date)
  ) s
  where s.projected < 0
$$;

-- 연결 후보(312 정의에 조건) — 실사로 정리된 출고 줄에는 후보를 주지 않는다.
create or replace function public.list_link_candidates(p_sales_order_item_id uuid)
returns table (
  purchase_order_item_id uuid, purchase_order_id uuid, purchase_date date, doc_no bigint, supplier_name text,
  remaining_quantity numeric, unit_cost numeric, date_gap integer
)
language sql
stable
as $$
  select poi.id, po.id, po.purchase_date, po.doc_no, sup.name::text, poi.remaining_quantity, poi.unit_cost,
         abs(po.purchase_date - so.order_date)::integer
  from public.sales_order_items soi
  join public.sales_orders so on so.id = soi.sales_order_id
  join public.purchase_order_items poi
    on poi.product_id = coalesce((select pp.parent_product_id from public.products pp where pp.id = soi.product_id), soi.product_id)
  join public.purchase_orders po on po.id = poi.purchase_order_id
  left join public.suppliers sup on sup.id = po.supplier_id
  where soi.id = p_sales_order_item_id and poi.remaining_quantity > 0
    and po.purchase_date between so.order_date - 7 and so.order_date + 365
    and not public.shortfall_covered_by_adjustment(poi.product_id, so.warehouse_id, so.order_date)
  order by abs(po.purchase_date - so.order_date) asc, po.purchase_date asc, poi.created_at asc
  limit 30
$$;

-- 연결(311 정의에 거절 한 줄) — 목록·후보를 거치지 않고 직접 불러도 실사로 정리된 출고 줄은 연결하지 못한다.
create or replace function public.link_sale_shortfall(
  p_sales_order_item_id uuid,
  p_purchase_order_item_id uuid,
  p_quantity numeric default null
)
returns uuid
language plpgsql
as $$
declare
  v_soi record;
  v_poi record;
  v_closing date;
  v_lot_product uuid;
  v_cons_qty numeric;
  v_deficit numeric;
  v_take numeric;
  v_new_cost numeric;
  v_hist uuid;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_manager_or_admin() then
    raise exception '관리자·매니저만 입고 전 출고를 연결할 수 있습니다.';
  end if;

  select soi.id, soi.product_id, soi.quantity, soi.unit_cost, so.order_date, so.is_return, so.warehouse_id
    into v_soi
  from public.sales_order_items soi
  join public.sales_orders so on so.id = soi.sales_order_id
  where soi.id = p_sales_order_item_id
  for update of soi;
  if not found then raise exception '출고 줄을 찾을 수 없습니다.'; end if;
  if v_soi.is_return or v_soi.product_id is null then
    raise exception '품목이 있는 출고 줄만 연결할 수 있습니다(반품 제외).';
  end if;
  if not public.is_admin() then
    select closing_date into v_closing from public.tenants where id = public.current_tenant_id();
    if v_closing is not null and v_soi.order_date <= v_closing then
      raise exception '마감일(%) 이전 출고는 관리자만 연결할 수 있습니다.', to_char(v_closing, 'YYYY-MM-DD');
    end if;
  end if;

  select poi.id, poi.product_id, poi.remaining_quantity, poi.unit_cost, poi.tenant_id
    into v_poi
  from public.purchase_order_items poi
  where poi.id = p_purchase_order_item_id
  for update of poi;
  if not found then raise exception '입고분을 찾을 수 없습니다.'; end if;

  v_lot_product := coalesce((select pp.parent_product_id from public.products pp where pp.id = v_soi.product_id), v_soi.product_id);
  if v_poi.product_id is distinct from v_lot_product then
    raise exception '같은 품목의 입고분만 연결할 수 있습니다.';
  end if;
  if public.shortfall_covered_by_adjustment(v_lot_product, v_soi.warehouse_id, v_soi.order_date) then
    raise exception '이 출고는 이후 재고실사·조정으로 이미 정리돼서 입고분을 연결할 수 없습니다. 연결하면 실제 재고와 입고분 수량이 어긋납니다.';
  end if;

  select coalesce(sum(consumed_quantity), 0) into v_cons_qty from public.fifo_consumptions where sales_order_item_id = v_soi.id;
  v_deficit := v_soi.quantity - v_cons_qty;
  if v_deficit <= 0 then raise exception '이미 모두 연결된 출고 줄입니다.'; end if;
  if v_poi.remaining_quantity <= 0 then raise exception '그 입고분은 남은 수량이 없습니다.'; end if;

  if p_quantity is not null then
    if p_quantity <= 0 then raise exception '연결 수량은 0보다 커야 합니다.'; end if;
    if p_quantity > v_deficit then raise exception '연결 수량(%)이 부족 수량(%)보다 많습니다.', p_quantity, v_deficit; end if;
    if p_quantity > v_poi.remaining_quantity then raise exception '연결 수량(%)이 입고분 남은 수량(%)보다 많습니다.', p_quantity, v_poi.remaining_quantity; end if;
    v_take := p_quantity;
  else
    v_take := least(v_deficit, v_poi.remaining_quantity);
  end if;

  update public.purchase_order_items set remaining_quantity = remaining_quantity - v_take where id = v_poi.id;
  insert into public.fifo_consumptions
    (purchase_order_item_id, consumed_quantity, consumed_unit_cost, consumed_by_type, sales_order_item_id, tenant_id, created_by)
  values (v_poi.id, v_take, v_poi.unit_cost, 'sale', v_soi.id, v_poi.tenant_id, auth.uid());

  v_new_cost := public.recompute_sale_item_cost(v_soi.id, v_lot_product);

  insert into public.fifo_link_history (sales_order_item_id, purchase_order_item_id, quantity, old_unit_cost, new_unit_cost)
  values (v_soi.id, v_poi.id, v_take, v_soi.unit_cost, v_new_cost)
  returning id into v_hist;
  return v_hist;
end;
$$;

revoke all on function public.shortfall_covered_by_adjustment(uuid, uuid, date) from public;
grant execute on function public.shortfall_covered_by_adjustment(uuid, uuid, date) to authenticated;
