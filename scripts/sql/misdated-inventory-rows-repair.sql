-- [데이터 수정 — 반드시 먼저 misdated-inventory-rows-check.sql 결과를 확인하고 승인받은 뒤에만 실행한다. 자동으로 실행되지 않는다(마이그레이션 폴더 밖).]
-- 하는 일: 어긋난 재고 기록의 거래일(transaction_date) "날짜만" 바로잡는다. 수량·재고 잔고(inventory.quantity)는 바뀌지 않는다
--          (잔고 트리거는 새 기록을 넣을 때만 동작하고, 날짜 변경에는 반응하지 않는다).
-- 안전장치: 하나의 트랜잭션 안에서 실행하고, 바뀐 건수를 보여 준 뒤 COMMIT 하기 전에 확인할 수 있게 ROLLBACK 이 기본이다.
--          건수와 결과가 맞으면 맨 아래 ROLLBACK 을 COMMIT 으로 바꿔 다시 실행한다.
begin;

with rev as (
  select t.id, t.product_id,
         case when t.reference like 'sales_order_reversal:%' then 'sales' else 'purchase' end as kind,
         substring(t.reference from '[0-9a-fA-F-]{36}$')::uuid as order_id
  from public.inventory_transactions t
  where t.reference like 'sales_order_reversal:%' or t.reference like 'purchase_order_reversal:%'
),
rev_target as (
  select r.id,
         coalesce(
           case when r.kind = 'sales' then (select so.order_date from public.sales_orders so where so.id = r.order_id)
                else (select po.purchase_date from public.purchase_orders po where po.id = r.order_id) end,
           (select max(o.transaction_date) from public.inventory_transactions o
             where o.product_id = r.product_id
               and o.reference = (case when r.kind = 'sales' then 'sales_order:' else 'purchase_order:' end) || r.order_id::text)
         ) as target_date
  from rev r
)
update public.inventory_transactions t
set transaction_date = rt.target_date
from rev_target rt
where t.id = rt.id and rt.target_date is not null and t.transaction_date <> rt.target_date;

-- 전표에 연결된 기록은 전표 날짜와 같아야 한다.
update public.inventory_transactions t
set transaction_date = so.order_date
from public.sales_orders so
where t.sales_order_id = so.id and t.transaction_date <> so.order_date;

update public.inventory_transactions t
set transaction_date = po.purchase_date
from public.purchase_orders po
where t.purchase_order_id = po.id and t.transaction_date <> po.purchase_date;

-- 확인용: 수정 후 어긋난 기록이 남았는지(0건이어야 한다)는 misdated-inventory-rows-check.sql 을 같은 트랜잭션에서 다시 실행해 본다.
rollback;  -- ← 확인이 끝나면 commit; 으로 바꿔 다시 실행
