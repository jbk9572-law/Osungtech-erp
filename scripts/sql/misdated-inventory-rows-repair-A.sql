-- [데이터 수정 — 날짜만 바꿈. 선생님이 직접 Supabase SQL Editor(운영)에서 "1 → 2 → 3" 순서로, 한 단계씩 따로 실행한다. 자동으로 실행되지 않는다.]
-- 대상(A): "취소(되돌림) 기록이 원래 전표 날짜보다 먼저 찍힌" 기록 + 그 전표에 연결된 기록 중 날짜가 전표보다 이른 것.
--          (미래 날짜로 미리 입력한 전표를 고치거나 삭제해서, 취소가 원래보다 먼저 보이던 MC10 같은 문제)
-- 제외(B): 지난 전표를 나중에 삭제·수정해서 "취소가 원래보다 늦게" 찍힌 기록 — 지난달 재고 숫자가 달라지므로 건드리지 않는다.
-- 범위: MC10 문제를 일으킨 전표(c19df635…)가 속한 "선생님 회사" 한 곳만. 다른 회사·시험(샌드박스) 데이터는 건드리지 않는다.
-- 안전: 바꾸기 전에 원래 날짜를 백업 표(inventory_tx_date_backup_20261130)에 저장한다. 수량·재고 잔고는 바뀌지 않는다(잔고 트리거는 "새 기록을 넣을 때"만 동작).

-- ───────── 1단계: 미리보기(읽기만) — 몇 줄이 어떻게 바뀌는지 먼저 본다 ─────────
with my as (
  select tenant_id from public.inventory_transactions
  where reference = 'purchase_order_reversal:c19df635-3569-4890-a3cd-5a84fbe598fe' limit 1
),
rev as (
  select t.id, t.product_id, t.transaction_date as cur_date, t.tenant_id,
         case when t.reference like 'sales_order_reversal:%' then 'sales' else 'purchase' end as kind,
         substring(t.reference from '[0-9a-fA-F-]{36}$')::uuid as order_id
  from public.inventory_transactions t
  where t.reference like 'sales_order_reversal:%' or t.reference like 'purchase_order_reversal:%'
),
rev_target as (
  select r.id, r.product_id, r.cur_date, r.tenant_id, '되돌림' as why,
         coalesce(
           case when r.kind = 'sales' then (select so.order_date from public.sales_orders so where so.id = r.order_id)
                else (select po.purchase_date from public.purchase_orders po where po.id = r.order_id) end,
           (select max(o.transaction_date) from public.inventory_transactions o
             where o.product_id = r.product_id
               and o.reference = (case when r.kind = 'sales' then 'sales_order:' else 'purchase_order:' end) || r.order_id::text)
         ) as target_date
  from rev r
),
linked_target as (
  select t.id, t.product_id, t.transaction_date as cur_date, t.tenant_id, '전표 연결 기록' as why,
         coalesce((select so.order_date from public.sales_orders so where so.id = t.sales_order_id),
                  (select po.purchase_date from public.purchase_orders po where po.id = t.purchase_order_id)) as target_date
  from public.inventory_transactions t
  where t.sales_order_id is not null or t.purchase_order_id is not null
),
a_rows as (
  select * from rev_target union all select * from linked_target
)
select p.sku, a.why, a.cur_date as 지금날짜, a.target_date as 바꿀날짜, count(*) as 줄수
from a_rows a
join public.products p on p.id = a.product_id
where a.tenant_id = (select tenant_id from my)
  and a.target_date is not null and a.cur_date < a.target_date
group by p.sku, a.why, a.cur_date, a.target_date
order by p.sku, a.cur_date;

-- ───────── 2단계: 백업 저장(원래 날짜 보관) ─────────
create table if not exists public.inventory_tx_date_backup_20261130 (
  id uuid primary key,
  old_date date not null,
  new_date date not null,
  backed_up_at timestamptz not null default now()
);

with my as (
  select tenant_id from public.inventory_transactions
  where reference = 'purchase_order_reversal:c19df635-3569-4890-a3cd-5a84fbe598fe' limit 1
),
rev as (
  select t.id, t.product_id, t.transaction_date as cur_date, t.tenant_id,
         case when t.reference like 'sales_order_reversal:%' then 'sales' else 'purchase' end as kind,
         substring(t.reference from '[0-9a-fA-F-]{36}$')::uuid as order_id
  from public.inventory_transactions t
  where t.reference like 'sales_order_reversal:%' or t.reference like 'purchase_order_reversal:%'
),
rev_target as (
  select r.id, r.cur_date, r.tenant_id,
         coalesce(
           case when r.kind = 'sales' then (select so.order_date from public.sales_orders so where so.id = r.order_id)
                else (select po.purchase_date from public.purchase_orders po where po.id = r.order_id) end,
           (select max(o.transaction_date) from public.inventory_transactions o
             where o.product_id = r.product_id
               and o.reference = (case when r.kind = 'sales' then 'sales_order:' else 'purchase_order:' end) || r.order_id::text)
         ) as target_date
  from rev r
),
linked_target as (
  select t.id, t.transaction_date as cur_date, t.tenant_id,
         coalesce((select so.order_date from public.sales_orders so where so.id = t.sales_order_id),
                  (select po.purchase_date from public.purchase_orders po where po.id = t.purchase_order_id)) as target_date
  from public.inventory_transactions t
  where t.sales_order_id is not null or t.purchase_order_id is not null
),
a_rows as (
  select * from rev_target union all select * from linked_target
)
insert into public.inventory_tx_date_backup_20261130 (id, old_date, new_date)
select distinct on (a.id) a.id, a.cur_date, a.target_date
from a_rows a
where a.tenant_id = (select tenant_id from my)
  and a.target_date is not null and a.cur_date < a.target_date
on conflict (id) do nothing;

-- ───────── 3단계: 날짜만 바꾸기(백업 표에 있는 줄만) ─────────
update public.inventory_transactions t
set transaction_date = b.new_date
from public.inventory_tx_date_backup_20261130 b
where t.id = b.id and t.transaction_date = b.old_date;

-- ───────── (문제가 생겼을 때만) 원래대로 되돌리기 ─────────
-- update public.inventory_transactions t
-- set transaction_date = b.old_date
-- from public.inventory_tx_date_backup_20261130 b
-- where t.id = b.id;
