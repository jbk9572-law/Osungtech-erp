-- 317: 옛 입고분 정합 — 선입선출(FIFO) 도입 전(마이그레이션 206 이전)에 팔린 수량은 입고분에서 차감된 기록이 없어,
-- 입고분 "남은 수량" 합계가 실제 재고보다 많이 남아 있다. 그대로 두면 앞으로의 판매가 오래된(원가 0원일 수 있는) 입고분부터 소진한다.
-- 이 마이그레이션은 "남은 수량 합계 − 실제 재고"만큼을 오래된 입고분부터 차감(재구성)하고, 기록을 남기며, 되돌릴 수 있게 한다.
--  · 판매 금액·세금계산서·재고 수량·입출고 기록은 바뀌지 않는다. 바뀌는 것은 입고분 남은 수량과 선입선출 소진 기록(fifo_consumptions, 새 종류 'reconcile')뿐이다.
--  · 차감량 = 남은 수량 합계 − max(실제 재고, 0) − 최근 180일 "입고 전 출고" 부족분(그건 입고분과 연결해야 하므로 건드리지 않는다).
--  · 정합 적용·되돌리기는 관리자만. 함수는 invoker 라서 회사 격리(RLS)가 그대로 적용된다. 정합 기록이 생긴 입고분은 소진 기록이 있으므로 매입 수정·삭제가 막힌다(되돌리면 풀린다).

-- 1) 정합 묶음 기록 ----------------------------------------------------
create table public.fifo_reconcile_batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  product_id uuid not null references public.products (id) on delete cascade,
  reduced_quantity numeric not null check (reduced_quantity > 0),
  lot_count integer not null check (lot_count > 0),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  undone_at timestamptz,
  undone_by uuid references public.profiles (id) on delete set null
);
create index fifo_reconcile_batches_product_idx on public.fifo_reconcile_batches (product_id);
alter table public.fifo_reconcile_batches enable row level security;
create policy "fifo_reconcile_batches_tenant_isolation" on public.fifo_reconcile_batches
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "fifo_reconcile_batches_demo_isolation" on public.fifo_reconcile_batches
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "fifo_reconcile_batches_select_authenticated" on public.fifo_reconcile_batches
  for select using (auth.role() = 'authenticated');
create policy "fifo_reconcile_batches_insert_admin" on public.fifo_reconcile_batches
  for insert with check (public.is_admin());
create policy "fifo_reconcile_batches_update_admin" on public.fifo_reconcile_batches
  for update using (public.is_admin()) with check (public.is_admin());
create trigger fifo_reconcile_batches_guard_write before insert or update or delete on public.fifo_reconcile_batches
  for each row execute function public.guard_internal_stock_write();

-- 2) 소진 기록에 새 종류 'reconcile' --------------------------------------
alter table public.fifo_consumptions add column reconcile_batch_id uuid references public.fifo_reconcile_batches (id) on delete cascade;
alter table public.fifo_consumptions drop constraint if exists fifo_consumptions_consumed_by_type_check;
alter table public.fifo_consumptions add constraint fifo_consumptions_consumed_by_type_check
  check (consumed_by_type in ('sale', 'loss', 'reconcile'));
alter table public.fifo_consumptions drop constraint if exists fifo_consumptions_ref_check;
alter table public.fifo_consumptions add constraint fifo_consumptions_ref_check check (
  (consumed_by_type = 'sale' and sales_order_item_id is not null and loss_product_id is null and reconcile_batch_id is null)
  or
  (consumed_by_type = 'loss' and sales_order_item_id is null and loss_product_id is not null and loss_warehouse_id is not null and reconcile_batch_id is null)
  or
  (consumed_by_type = 'reconcile' and sales_order_item_id is null and loss_product_id is null and reconcile_batch_id is not null)
);
create index fifo_consumptions_reconcile_batch_idx on public.fifo_consumptions (reconcile_batch_id) where reconcile_batch_id is not null;

-- 매입 수정·삭제가 막혔을 때 보여 주는 "누가 붙잡고 있나" 문구에 정합 기록도 보여 준다(227과 같은 함수에 한 갈래만 추가).
create or replace function public.purchase_lot_consumers_text(p_purchase_id uuid)
returns text
language sql
stable
as $$
  select coalesce(string_agg(part, ' / ' order by part), '')
  from (
    select
      case
        when fc.consumed_by_type = 'sale' then
          '매출 ' || coalesce('#' || so.doc_no::text || ' ', '') ||
          coalesce(c.name, '거래처 미상') || ' (' || to_char(so.order_date, 'YYYY-MM-DD') || ') ' ||
          fc.consumed_quantity::text
        when fc.consumed_by_type = 'reconcile' then
          '옛 입고분 정합 ' || fc.consumed_quantity::text || '(재고관리 > 입고분 정합에서 되돌릴 수 있음)'
        else
          '재고 로스 ' || fc.consumed_quantity::text
      end as part
    from public.purchase_order_items poi
    join public.fifo_consumptions fc on fc.purchase_order_item_id = poi.id
    left join public.sales_order_items soi on soi.id = fc.sales_order_item_id
    left join public.sales_orders so on so.id = soi.sales_order_id
    left join public.customers c on c.id = so.customer_id
    where poi.purchase_order_id = p_purchase_id
  ) t;
$$;

-- 3) 정리할 양 계산 — 한 품목 -------------------------------------------
create or replace function public.fifo_reconcile_excess(p_product_id uuid)
returns numeric
language sql
stable
as $$
  select greatest(
    coalesce((select sum(poi.remaining_quantity) from public.purchase_order_items poi where poi.product_id = p_product_id and poi.remaining_quantity > 0), 0)
    - greatest(coalesce((select sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end)
                         from public.inventory_transactions t where t.product_id = p_product_id), 0), 0)
    - coalesce((select sum(s.shortfall) from public.list_unlinked_sale_shortfalls(100000, 180) s
                where coalesce((select pp.parent_product_id from public.products pp where pp.id = s.product_id), s.product_id) = p_product_id), 0)
  , 0)
$$;

-- 4) 정리가 필요한 품목 목록 ---------------------------------------------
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
  sf as (
    select coalesce((select pp.parent_product_id from public.products pp where pp.id = x.product_id), x.product_id) as pid, sum(x.shortfall) as u
    from public.list_unlinked_sale_shortfalls(100000, 180) x
    group by 1
  )
  select p.id, p.name::text, p.sku::text, coalesce(stk.s, 0), l.r, coalesce(sf.u, 0),
         l.r - greatest(coalesce(stk.s, 0), 0) - coalesce(sf.u, 0), l.n, l.oldest
  from lots l
  join public.products p on p.id = l.product_id
  left join stk on stk.product_id = l.product_id
  left join sf on sf.pid = l.product_id
  where l.r - greatest(coalesce(stk.s, 0), 0) - coalesce(sf.u, 0) > 0
  order by 7 desc, p.name asc
  limit greatest(coalesce(p_limit, 200), 1)
$$;

-- 5) 한 품목의 정합 계획(미리보기) — 오래된 입고분부터 차감 ------------------
create or replace function public.fifo_reconcile_plan(p_product_id uuid)
returns table (
  purchase_order_item_id uuid, purchase_order_id uuid, purchase_date date, doc_no bigint, supplier_name text,
  unit_cost numeric, quantity numeric, remaining_quantity numeric, reduce_quantity numeric
)
language sql
stable
as $$
  with ex as (select public.fifo_reconcile_excess(p_product_id) as e),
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

-- 6) 정합 적용 — 관리자만. 화면에서 본 양(p_expected_excess)이 지금과 다르면 거절한다(그 사이 재고·입고분이 바뀐 경우). -------------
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

  for v_row in select * from public.fifo_reconcile_plan(p_product_id) where reduce_quantity > 0 loop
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

-- 7) 정합 되돌리기 — 관리자만. 그 묶음이 만든 소진 기록만 지우고 입고분 남은 수량을 되돌린다. ---------------------------
create or replace function public.undo_fifo_reconcile(p_batch_id uuid)
returns void
language plpgsql
as $$
declare
  v_b record;
  v_row record;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then
    raise exception '관리자만 정합을 되돌릴 수 있습니다.';
  end if;
  select * into v_b from public.fifo_reconcile_batches where id = p_batch_id for update;
  if not found then raise exception '정합 기록을 찾을 수 없습니다.'; end if;
  if v_b.undone_at is not null then raise exception '이미 되돌린 정합입니다.'; end if;

  for v_row in select id, purchase_order_item_id, consumed_quantity from public.fifo_consumptions where reconcile_batch_id = p_batch_id for update loop
    update public.purchase_order_items set remaining_quantity = remaining_quantity + v_row.consumed_quantity where id = v_row.purchase_order_item_id;
    delete from public.fifo_consumptions where id = v_row.id;
  end loop;
  update public.fifo_reconcile_batches set undone_at = now(), undone_by = auth.uid() where id = p_batch_id;
end;
$$;

revoke all on function public.fifo_reconcile_excess(uuid) from public;
revoke all on function public.list_fifo_reconcile_products(integer) from public;
revoke all on function public.fifo_reconcile_plan(uuid) from public;
revoke all on function public.apply_fifo_reconcile(uuid, numeric) from public;
revoke all on function public.undo_fifo_reconcile(uuid) from public;
grant execute on function public.fifo_reconcile_excess(uuid) to authenticated;
grant execute on function public.list_fifo_reconcile_products(integer) to authenticated;
grant execute on function public.fifo_reconcile_plan(uuid) to authenticated;
grant execute on function public.apply_fifo_reconcile(uuid, numeric) to authenticated;
grant execute on function public.undo_fifo_reconcile(uuid) to authenticated;
