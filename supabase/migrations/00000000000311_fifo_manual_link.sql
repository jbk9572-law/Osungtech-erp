-- 311: 입고 전 출고 정리 — 매입보다 먼저 나간 출고(연결 안 된 부족분)에 사람이 매입 입고분을 골라 연결하고, 잘못 연결했으면 해제할 수 있게 한다.
--  · 판매 금액·세금계산서는 바뀌지 않는다. 바뀌는 것은 선입선출 연결 기록(fifo_consumptions), 입고분 남은수량, 그 출고 줄의 원가(unit_cost)뿐이다.
--  · 자동 연결(backfill_fifo_consumption_for_purchase)은 매입일 앞뒤 14일 안만 연결한다. 그 밖의 출고는 이 함수로 사람이 확인하고 연결한다.
--  · 연결·해제는 관리자·매니저만. 마감일 이전 출고는 관리자만. 함수는 invoker 라서 회사 격리(RLS)가 그대로 적용된다.
--  · 해제는 "그 연결을 만든 수량만" 되돌린다. 그 뒤 연결이 달라졌으면(수정·삭제 등) 거절한다.

create table public.fifo_link_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  sales_order_item_id uuid not null references public.sales_order_items (id) on delete cascade,
  purchase_order_item_id uuid not null references public.purchase_order_items (id) on delete cascade,
  quantity numeric not null check (quantity > 0),
  old_unit_cost numeric not null,
  new_unit_cost numeric not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  undone_at timestamptz,
  undone_by uuid references public.profiles (id) on delete set null
);
create index fifo_link_history_sale_idx on public.fifo_link_history (sales_order_item_id);
alter table public.fifo_link_history enable row level security;
create policy "fifo_link_history_tenant_isolation" on public.fifo_link_history
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "fifo_link_history_demo_isolation" on public.fifo_link_history
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "fifo_link_history_select_authenticated" on public.fifo_link_history
  for select using (auth.role() = 'authenticated');
-- 쓰기: 연결·해제 함수(invoker)가 관리자·매니저 권한으로 기록한다. 직원이 REST 로 직접 쓰지 못하게 "내부 쓰기" 표시 트리거(269)를 건다.
create policy "fifo_link_history_insert_manager" on public.fifo_link_history
  for insert with check (public.is_manager_or_admin());
create policy "fifo_link_history_update_manager" on public.fifo_link_history
  for update using (public.is_manager_or_admin()) with check (public.is_manager_or_admin());
create trigger fifo_link_history_guard_write before insert or update or delete on public.fifo_link_history
  for each row execute function public.guard_internal_stock_write();

-- 연결 안 된 출고 줄(부족분)과 연결 가능한 입고분 개수. 반품·이월 전표는 제외한다.
create or replace function public.list_unlinked_sale_shortfalls(p_limit integer default 300)
returns table (
  sales_order_item_id uuid, sales_order_id uuid, order_date date, doc_no bigint, customer_name text,
  product_id uuid, product_name text, sku text, quantity numeric, shortfall numeric, unit_cost numeric, product_cost numeric, candidate_count integer
)
language sql
stable
as $$
  select s.soi_id, s.so_id, s.order_date, s.doc_no, c.name::text,
         s.product_id, p.name::text, p.sku::text, s.quantity, s.shortfall, s.unit_cost, coalesce(p.cost, 0),
         (select count(*)::integer from public.purchase_order_items poi
           where poi.product_id = s.lot_product_id and poi.remaining_quantity > 0)
  from (
    select soi.id as soi_id, so.id as so_id, so.order_date, so.doc_no, so.customer_id, soi.product_id, soi.quantity, soi.unit_cost,
           soi.quantity - coalesce((select sum(fc.consumed_quantity) from public.fifo_consumptions fc where fc.sales_order_item_id = soi.id), 0) as shortfall,
           coalesce((select pp.parent_product_id from public.products pp where pp.id = soi.product_id), soi.product_id) as lot_product_id
    from public.sales_order_items soi
    join public.sales_orders so on so.id = soi.sales_order_id
    where soi.product_id is not null and not so.is_return and not so.is_carryover
  ) s
  left join public.customers c on c.id = s.customer_id
  left join public.products p on p.id = s.product_id
  where s.shortfall > 0
  order by s.order_date asc, s.soi_id asc
  limit greatest(coalesce(p_limit, 300), 1)
$$;

-- 한 출고 줄에 연결할 수 있는 입고분(남은수량이 있는 같은 품목, 파생 SKU는 모품목) — 날짜가 가까운 순.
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
  order by abs(po.purchase_date - so.order_date) asc, po.purchase_date asc, poi.created_at asc
$$;

-- 출고 줄의 원가 재계산 — 연결된 입고분 원가 + 아직 연결 안 된 수량은 품목 마스터 원가(자동 연결 함수와 같은 규칙).
create or replace function public.recompute_sale_item_cost(p_sales_order_item_id uuid, p_lot_product_id uuid)
returns numeric
language plpgsql
as $$
declare
  v_qty numeric;
  v_cons_qty numeric;
  v_cons_cost numeric;
  v_new numeric;
begin
  select quantity into v_qty from public.sales_order_items where id = p_sales_order_item_id;
  select coalesce(sum(consumed_quantity), 0), coalesce(sum(consumed_quantity * consumed_unit_cost), 0)
    into v_cons_qty, v_cons_cost from public.fifo_consumptions where sales_order_item_id = p_sales_order_item_id;
  v_new := round((v_cons_cost + greatest(v_qty - v_cons_qty, 0) * coalesce((select p.cost from public.products p where p.id = p_lot_product_id), 0)) / v_qty, 2);
  update public.sales_order_items set unit_cost = v_new where id = p_sales_order_item_id;
  return v_new;
end;
$$;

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

  select soi.id, soi.product_id, soi.quantity, soi.unit_cost, so.order_date, so.is_return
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

create or replace function public.unlink_sale_shortfall(p_history_id uuid)
returns void
language plpgsql
as $$
declare
  v_h record;
  v_order_date date;
  v_closing date;
  v_pair_qty numeric;
  v_left numeric;
  v_row record;
  v_lot_product uuid;
  v_product uuid;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_manager_or_admin() then
    raise exception '관리자·매니저만 연결을 해제할 수 있습니다.';
  end if;

  select * into v_h from public.fifo_link_history where id = p_history_id for update;
  if not found then raise exception '연결 기록을 찾을 수 없습니다.'; end if;
  if v_h.undone_at is not null then raise exception '이미 해제된 연결입니다.'; end if;

  select so.order_date, soi.product_id into v_order_date, v_product
  from public.sales_order_items soi join public.sales_orders so on so.id = soi.sales_order_id
  where soi.id = v_h.sales_order_item_id for update of soi;
  if not public.is_admin() then
    select closing_date into v_closing from public.tenants where id = public.current_tenant_id();
    if v_closing is not null and v_order_date <= v_closing then
      raise exception '마감일(%) 이전 출고는 관리자만 연결을 해제할 수 있습니다.', to_char(v_closing, 'YYYY-MM-DD');
    end if;
  end if;

  perform 1 from public.purchase_order_items where id = v_h.purchase_order_item_id for update;
  select coalesce(sum(consumed_quantity), 0) into v_pair_qty
  from public.fifo_consumptions
  where sales_order_item_id = v_h.sales_order_item_id and purchase_order_item_id = v_h.purchase_order_item_id;
  if v_pair_qty < v_h.quantity then
    raise exception '그 뒤 이 연결이 바뀌어서 해제할 수 없습니다(수정·삭제 등).';
  end if;

  v_left := v_h.quantity;
  for v_row in
    select id, consumed_quantity from public.fifo_consumptions
    where sales_order_item_id = v_h.sales_order_item_id and purchase_order_item_id = v_h.purchase_order_item_id
    order by created_at desc, id desc
    for update
  loop
    exit when v_left <= 0;
    if v_row.consumed_quantity <= v_left then
      delete from public.fifo_consumptions where id = v_row.id;
      v_left := v_left - v_row.consumed_quantity;
    else
      update public.fifo_consumptions set consumed_quantity = consumed_quantity - v_left where id = v_row.id;
      v_left := 0;
    end if;
  end loop;

  update public.purchase_order_items set remaining_quantity = remaining_quantity + v_h.quantity where id = v_h.purchase_order_item_id;
  v_lot_product := coalesce((select pp.parent_product_id from public.products pp where pp.id = v_product), v_product);
  perform public.recompute_sale_item_cost(v_h.sales_order_item_id, v_lot_product);
  update public.fifo_link_history set undone_at = now(), undone_by = auth.uid() where id = p_history_id;
end;
$$;

revoke all on function public.link_sale_shortfall(uuid, uuid, numeric) from public;
grant execute on function public.link_sale_shortfall(uuid, uuid, numeric) to authenticated;
revoke all on function public.unlink_sale_shortfall(uuid) from public;
grant execute on function public.unlink_sale_shortfall(uuid) to authenticated;
revoke all on function public.recompute_sale_item_cost(uuid, uuid) from public;
grant execute on function public.recompute_sale_item_cost(uuid, uuid) to authenticated;
grant execute on function public.list_unlinked_sale_shortfalls(integer) to authenticated;
grant execute on function public.list_link_candidates(uuid) to authenticated;
