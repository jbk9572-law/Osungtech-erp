-- 300: 재고 시간축 — "날짜별 예상 재고"를 계산하는 읽기 전용 공용 함수. (동작 변경 없음 — 아직 어떤 저장 검사도 이 함수를 쓰지 않는다.)
--   배경: 재고현황 화면은 "판매 가능 = 실재고 − 예정 출고(예정 입고는 믿지 않음)"로 보여 주지만, 저장 검사(apply_inventory_transaction)는 날짜를
--   보지 않고 전체 합계만 본다(미래 날짜 입고분을 재고로 쳐서 오늘 판매가 저장됨). 화면·저장 검사·데이터 점검이 같은 계산을 쓰도록 이 함수 하나로 모은다.
--   규칙(트리거 apply_inventory_transaction, get_stock_as_of 와 같다): 출고(out)는 −|수량|, 나머지(입고·조정·반품 등)는 수량 그대로.
--   창고별(product_id, warehouse_id)로 계산한다. 어떤 날의 예상 재고 = 그날까지(포함) 기록한 날짜의 수량 합.
--   저장 검사는 "그 기록의 날짜 이후 어느 날도 예상 재고가 0 아래로 내려가지 않는가"를 이 함수의 최솟값으로 본다(다음 단계에서 연결).
--   security invoker: 화면에서 직접 부르면 호출자의 RLS(회사·데모 격리)가 걸린다. 트리거(security definer) 안에서 부를 때는 RLS가 없으므로
--   회사(p_tenant_id)·데모(p_is_demo)를 인자로 받아 직접 거른다.

alter table public.inventory_transactions add column if not exists is_demo boolean not null default false;

create or replace function public.kst_today()
returns date
language sql
stable
as $$ select (now() at time zone 'Asia/Seoul')::date $$;

-- p_from 날짜(포함) 이후 어느 날이든 예상 재고가 가장 낮은 시점의 (수량, 날짜). 기록이 하나도 없으면 (0, p_from).
create or replace function public.stock_timeline_min(
  p_tenant_id uuid,
  p_is_demo boolean,
  p_product_id uuid,
  p_warehouse_id uuid,
  p_from date
)
returns table (min_quantity numeric, min_date date)
language sql
stable
security invoker
set search_path = public
as $$
  with days as (
    select t.transaction_date as d,
           sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) as dd
    from public.inventory_transactions t
    where t.tenant_id = p_tenant_id
      and t.is_demo = p_is_demo
      and t.product_id = p_product_id
      and t.warehouse_id is not distinct from p_warehouse_id
    group by t.transaction_date
  ),
  cum as (
    select d, sum(dd) over (order by d) as c from days
  ),
  points as (
    select p_from as d
    union
    select d from days where d > p_from
  ),
  vals as (
    select pt.d,
           coalesce((select c.c from cum c where c.d <= pt.d order by c.d desc limit 1), 0) as c
    from points pt
  )
  select v.c, v.d from vals v order by v.c asc, v.d asc limit 1
$$;

-- 한 날짜의 예상 재고(그날까지 포함) — 화면 표시용. 같은 계산의 단일 지점 버전.
create or replace function public.stock_projected_on(
  p_tenant_id uuid,
  p_is_demo boolean,
  p_product_id uuid,
  p_warehouse_id uuid,
  p_date date
)
returns numeric
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end), 0)
  from public.inventory_transactions t
  where t.tenant_id = p_tenant_id
    and t.is_demo = p_is_demo
    and t.product_id = p_product_id
    and t.warehouse_id is not distinct from p_warehouse_id
    and t.transaction_date <= p_date
$$;

revoke all on function public.stock_timeline_min(uuid, boolean, uuid, uuid, date) from public, anon;
revoke all on function public.stock_projected_on(uuid, boolean, uuid, uuid, date) from public, anon;
grant execute on function public.stock_timeline_min(uuid, boolean, uuid, uuid, date) to authenticated;
grant execute on function public.stock_projected_on(uuid, boolean, uuid, uuid, date) to authenticated;
