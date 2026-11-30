-- [읽기 전용] 날짜가 어긋난 재고 기록 점검 — 데이터를 바꾸지 않는다. Supabase SQL 편집기(운영)에서 그대로 실행한다.
-- 어긋남 = 되돌림 기록(reference 가 sales_order_reversal:/purchase_order_reversal:)의 날짜가 원래 전표 날짜와 다른 것,
--          전표에 연결된 기록(sales_order_id/purchase_order_id)의 날짜가 전표 날짜와 다른 것.
-- 결과 "No rows" = 어긋난 기록 없음. 행이 나오면 품목(sku)별로 몇 건이고 어느 날짜로 바로잡힐지 보여 준다.
with rev as (
  select t.id, t.product_id, t.quantity, t.type, t.transaction_date as cur_date, t.reference,
         case when t.reference like 'sales_order_reversal:%' then 'sales' else 'purchase' end as kind,
         substring(t.reference from '[0-9a-fA-F-]{36}$')::uuid as order_id
  from public.inventory_transactions t
  where t.reference like 'sales_order_reversal:%' or t.reference like 'purchase_order_reversal:%'
),
rev_target as (
  select r.id, r.product_id, r.type, r.quantity, r.cur_date, r.reference, '되돌림' as why,
         coalesce(
           case when r.kind = 'sales' then (select so.order_date from public.sales_orders so where so.id = r.order_id)
                else (select po.purchase_date from public.purchase_orders po where po.id = r.order_id) end,
           -- 전표가 이미 삭제됐으면, 같은 전표의 원래 기록(연결이 끊긴 채 남은 것)의 날짜
           (select max(o.transaction_date) from public.inventory_transactions o
             where o.product_id = r.product_id
               and o.reference = (case when r.kind = 'sales' then 'sales_order:' else 'purchase_order:' end) || r.order_id::text)
         ) as target_date
  from rev r
),
linked_target as (
  select t.id, t.product_id, t.type, t.quantity, t.transaction_date as cur_date, t.reference, '전표 연결 기록' as why,
         coalesce((select so.order_date from public.sales_orders so where so.id = t.sales_order_id),
                  (select po.purchase_date from public.purchase_orders po where po.id = t.purchase_order_id)) as target_date
  from public.inventory_transactions t
  where t.sales_order_id is not null or t.purchase_order_id is not null
),
bad as (
  select * from rev_target
  union all
  select * from linked_target
)
select p.sku, b.why, b.type, b.quantity, b.cur_date as 지금날짜, b.target_date as 바로잡을날짜, b.reference
from bad b
join public.products p on p.id = b.product_id
where b.target_date is not null and b.cur_date <> b.target_date
order by p.sku, b.cur_date;
