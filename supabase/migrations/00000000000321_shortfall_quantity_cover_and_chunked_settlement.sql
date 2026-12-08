-- 321: 두 가지 한계를 고친다(320·319 운영 점검에서 나온 것).
--  ① "늘리는 조정이 있으면 통째로 정리됨"이던 단순 규칙(320)을 수량 단위로 바꾼다 — 출고일 뒤의 늘리는 재고실사·조정 합계가 그 부족분을 얼마나 채웠는지 계산하고,
--     같은 품목·창고에서 여러 출고 줄이 같은 조정을 나눠 쓰지 않게 오래된 줄부터 채운다(보수적: 오래된 줄이 먼저 쓴다고 가정해 덜 숨긴다). 남은 부족분만 목록·연결에 나온다.
--  ② 정리 기준일 선언을 한 번에 하면 품목이 많을 때 요청 시간 제한(statement timeout)에 걸릴 수 있어, 화면이 나눠서 부르는 3단계(시작 → 품목별 정합 → 마무리)로 바꾼다.
--     중간에 멈춰도 "진행 중"으로 남아 [이어서 적용]·[되돌리기]가 된다. 정합·확인함·제외 규칙은 319와 같다.

-- 1) 부족 줄 계산(한 곳) — 목록·정합·연결 후보·연결이 모두 이 함수 하나를 쓴다 -----------------------------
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
      and (p_lot is null or coalesce((select pp.parent_product_id from public.products pp where pp.id = soi.product_id), soi.product_id) = p_lot)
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
  )
  select w.soi_id, w.so_id, w.order_date, w.doc_no, w.customer_id, w.warehouse_id, w.product_id, w.lot_product_id, w.quantity, w.unit_cost,
         w.s,
         least(w.s, greatest(0, coalesce((
           select sum(t.quantity) from public.inventory_transactions t
           where t.product_id = w.lot_product_id and t.warehouse_id is not distinct from w.warehouse_id
             and t.type = 'adjustment' and t.quantity > 0 and t.transaction_date > w.order_date
         ), 0) - w.older)) as covered,
         w.s - least(w.s, greatest(0, coalesce((
           select sum(t.quantity) from public.inventory_transactions t
           where t.product_id = w.lot_product_id and t.warehouse_id is not distinct from w.warehouse_id
             and t.type = 'adjustment' and t.quantity > 0 and t.transaction_date > w.order_date
         ), 0) - w.older)) as shortfall_left
  from win w
$$;

-- 2) 입고 전 출고 목록 — 남은 부족분(shortfall_left)만 -------------------------------------------------
create or replace function public.list_unlinked_sale_shortfalls(p_limit integer default 300, p_days integer default 180)
returns table (
  sales_order_item_id uuid, sales_order_id uuid, order_date date, doc_no bigint, customer_name text,
  product_id uuid, product_name text, sku text, quantity numeric, shortfall numeric, unit_cost numeric, product_cost numeric, candidate_count integer
)
language sql
stable
as $$
  select l.soi_id, l.so_id, l.order_date, l.doc_no, c.name::text,
         l.product_id, p.name::text, p.sku::text, l.quantity,
         l.shortfall_left, l.unit_cost, coalesce(p.cost, 0),
         (select count(*)::integer from (
            select 1 from public.purchase_order_items poi
            join public.purchase_orders po on po.id = poi.purchase_order_id
            where poi.product_id = l.lot_product_id and poi.remaining_quantity > 0
              and po.purchase_date between l.order_date - 7 and l.order_date + 365
            limit 30) x)
  from public.shortfall_lines(p_days) l
  left join public.customers c on c.id = l.customer_id
  left join public.products p on p.id = l.product_id
  where l.shortfall_left > 0
  order by l.order_date desc, l.soi_id asc
  limit greatest(coalesce(p_limit, 300), 1)
$$;

-- 3) 정합의 "입고 전 출고 부족분 제외" — 남은 부족분만 뺀다 ------------------------------------------------
create or replace function public.fifo_reconcile_real_shortfall(p_product_id uuid, p_after date default null)
returns numeric
language sql
stable
as $$
  select coalesce(sum(l.shortfall_left), 0) from public.shortfall_lines(180, p_product_id, p_after) l
$$;

-- 4) 연결 후보 — 남은 부족분이 있는 줄에만 ----------------------------------------------------------------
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
    and not exists (
      select 1 from public.shortfall_lines(3650, poi.product_id) l where l.soi_id = soi.id and l.shortfall_left <= 0
    )
  order by abs(po.purchase_date - so.order_date) asc, po.purchase_date asc, poi.created_at asc
  limit 30
$$;

-- 5) 연결 — 실사가 이미 채운 몫은 연결하지 못하고, 부분만 채웠으면 남은 부족분까지만 연결한다 --------------------------------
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
  v_left numeric;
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

  select coalesce(sum(consumed_quantity), 0) into v_cons_qty from public.fifo_consumptions where sales_order_item_id = v_soi.id;
  v_deficit := v_soi.quantity - v_cons_qty;
  if v_deficit <= 0 then raise exception '이미 모두 연결된 출고 줄입니다.'; end if;

  -- 이후 재고실사·조정이 이미 채운 몫은 연결 대상이 아니다(연결하면 실제 재고와 입고분 수량이 어긋난다).
  select l.shortfall_left into v_left from public.shortfall_lines(3650, v_lot_product) l where l.soi_id = v_soi.id;
  if v_left is not null then
    if v_left <= 0 then
      raise exception '이 출고는 이후 재고실사·조정으로 이미 정리돼서 입고분을 연결할 수 없습니다. 연결하면 실제 재고와 입고분 수량이 어긋납니다.';
    end if;
    v_deficit := least(v_deficit, v_left);
  end if;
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

-- 6) 320의 단순 규칙 함수는 더 쓰지 않는다 ------------------------------------------------------------
drop function if exists public.shortfall_covered_by_adjustment(uuid, uuid, date);

-- 7) 정리 기준일 — 3단계(시작 → 품목별 정합 → 마무리) ------------------------------------------------------
alter table public.inventory_settlements add column status text not null default 'done' check (status in ('running', 'done'));

drop function if exists public.apply_settlement(date, integer, numeric);

create or replace function public.begin_settlement(p_cutoff date, p_expected_products integer, p_expected_quantity numeric)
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
  values (p_cutoff, v_prev, v_pv.product_count, v_pv.reduced_quantity, v_pv.shortfall_lines, 0, '정리 기준일 ' || to_char(p_cutoff, 'YYYY-MM-DD'), 'running')
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.finish_settlement(p_id uuid)
returns integer
language plpgsql
as $$
declare
  v_s record;
  v_left integer;
  v_acks integer;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  select * into v_s from public.inventory_settlements where id = p_id for update;
  if not found then raise exception '정리 기준일 기록을 찾을 수 없습니다.'; end if;
  if v_s.undone_at is not null then raise exception '이미 되돌린 기록입니다.'; end if;
  if v_s.status = 'done' then raise exception '이미 마무리된 기록입니다.'; end if;
  select count(*)::integer into v_left from public.list_fifo_reconcile_products(100000);
  if v_left > 0 then raise exception '아직 정합하지 못한 품목이 %개 있습니다. 이어서 적용해 주세요.', v_left; end if;
  v_acks := public.settle_data_check_acks(v_s.ack_reason, true);
  update public.inventory_settlements set ack_rows = v_acks, status = 'done' where id = p_id;
  return v_acks;
end;
$$;

revoke all on function public.shortfall_lines(integer, uuid, date) from public;
revoke all on function public.begin_settlement(date, integer, numeric) from public;
revoke all on function public.finish_settlement(uuid) from public;
grant execute on function public.shortfall_lines(integer, uuid, date) to authenticated;
grant execute on function public.begin_settlement(date, integer, numeric) to authenticated;
grant execute on function public.finish_settlement(uuid) to authenticated;
