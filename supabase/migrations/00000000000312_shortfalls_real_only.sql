-- 312: 입고 전 출고 정리 — "진짜 입고 전 출고"만 보이게 하고, 연결 후보를 현실적인 범위로 좁힌다(311 운영 확인에서 나온 문제).
--  · 311은 "연결 기록이 없는 출고 줄"을 모두 보여 줘서, 선입선출(FIFO) 도입 전 옛 출고나 기초재고·실사로 채워진 재고에서 나간 출고(입고분과 무관)가 수백 줄 섞였다.
--    이제는 그 출고일에 입출고 기록 합계(예상 재고)가 실제로 0 미만이었던 줄만 "입고 전 출고"로 본다 — 부족 수량도 그 마이너스만큼으로 줄인다.
--  · 기본으로 최근 180일 출고만 본다(p_days). 후보 입고분은 출고일 7일 전 ~ 365일 뒤, 날짜 가까운 순 최대 30개 — 옛 입고분이 수천 개 "남은수량 있음"으로 나와 느리던 것도 같이 고친다.

drop function if exists public.list_unlinked_sale_shortfalls(integer);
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
    ) b
    where b.fifo_deficit > 0
  ) s
  left join public.customers c on c.id = s.customer_id
  left join public.products p on p.id = s.product_id
  where s.projected < 0
  order by s.order_date desc, s.soi_id asc
  limit greatest(coalesce(p_limit, 300), 1)
$$;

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
  order by abs(po.purchase_date - so.order_date) asc, po.purchase_date asc, poi.created_at asc
  limit 30
$$;

grant execute on function public.list_unlinked_sale_shortfalls(integer, integer) to authenticated;
grant execute on function public.list_link_candidates(uuid) to authenticated;
