-- 288: 기준일 재고 — 날짜를 고르면 "그날까지의 입출고 기록 합"으로 품목별 재고를 돌려준다(읽기 전용, 데이터는 바꾸지 않음).
--      규칙은 apply_inventory_transaction 트리거와 같다: 출고는 −|수량|, 나머지(입고·조정 등)는 수량 그대로.
--      security invoker 라서 호출한 사람의 RLS(회사·데모 격리)가 그대로 적용된다.
create or replace function public.get_stock_as_of(p_date date)
returns table (product_id uuid, quantity numeric)
language sql
stable
security invoker
set search_path = public
as $$
  select t.product_id,
         sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end)::numeric as quantity
  from public.inventory_transactions t
  where t.transaction_date <= p_date
  group by t.product_id
$$;

revoke all on function public.get_stock_as_of(date) from public;
grant execute on function public.get_stock_as_of(date) to authenticated;
