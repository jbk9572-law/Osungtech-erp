-- 323: 정리 기준일의 마지막 시간 제한 병목 — "정합할 품목 전체"를 한 요청에서 계산하던 것(list_fifo_reconcile_products)을 없앤다(운영 [이어서 적용]에서 timeout).
-- 원인: 품목마다 부족 줄 계산이 필요한 목록을 한 번의 요청으로 전부 계산해 시간 제한(약 8초) 근처에서 불안정했다.
-- 고침: ① 싼 후보 목록(품목별 입고분 남은 합계 > 재고, 집계만) ② 후보 몇 개씩의 정합량 계산(요청 하나는 몇 품목만) ③ 미리보기와 시작 사이의 변경 감지는 싼 "지문"으로.
--  정합 적용은 선언 안에서는 정합량을 DB 가 다시 계산해 쓴다(0이면 건너뜀). 계산 규칙은 322와 같다.

-- 싼 후보: 입고분 남은 합계가 재고보다 많은 품목(부족 줄 계산 없음 — 실제 정합량은 이 중 일부만 > 0).
create or replace function public.list_fifo_reconcile_candidates()
returns table (product_id uuid, remaining_total numeric, stock numeric)
language sql
stable
as $$
  with lots as (
    select poi.product_id, sum(poi.remaining_quantity) as r
    from public.purchase_order_items poi
    where poi.remaining_quantity > 0 and poi.product_id is not null
    group by poi.product_id
  ),
  stk as (
    select t.product_id, sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) as s
    from public.inventory_transactions t
    where t.product_id in (select product_id from lots)
    group by t.product_id
  )
  select l.product_id, l.r, coalesce(stk.s, 0)
  from lots l left join stk on stk.product_id = l.product_id
  where l.r - greatest(coalesce(stk.s, 0), 0) > 0
  order by l.product_id
$$;

-- 후보 몇 개의 정합량(요청 하나에 10개 안팎).
create or replace function public.settlement_excess_of(p_ids uuid[], p_after date default null)
returns table (product_id uuid, excess numeric)
language sql
stable
as $$
  select i, public.fifo_reconcile_excess(i, p_after) from unnest(p_ids) as i
$$;

-- 미리보기와 시작 사이에 데이터가 바뀌었는지 보는 싼 지문(후보 품목·남은 합계·재고).
create or replace function public.settlement_fingerprint()
returns text
language sql
stable
as $$
  select md5(coalesce(string_agg(c.product_id::text || ':' || c.remaining_total::text || ':' || c.stock::text, ',' order by c.product_id), ''))
  from public.list_fifo_reconcile_candidates() c
$$;

-- 정합 적용: 선언 안(p_settlement_id 있음)에서는 화면이 본 정합량 없이 DB 가 다시 계산해 쓰고, 정리할 것이 없으면 조용히 건너뛴다.
create or replace function public.apply_fifo_reconcile(p_product_id uuid, p_expected_excess numeric, p_settlement_id uuid default null)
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
  if v_excess <= 0 then
    if p_settlement_id is not null then return null; end if;
    raise exception '정리할 입고분이 없습니다.';
  end if;
  if p_settlement_id is null and (p_expected_excess is null or abs(v_excess - p_expected_excess) > 0.0001) then
    raise exception '화면을 연 뒤 재고나 입고분이 바뀌었습니다(화면 %, 지금 %). 새로고침 후 다시 확인해 주세요.', p_expected_excess, v_excess;
  end if;

  insert into public.fifo_reconcile_batches (product_id, reduced_quantity, lot_count, settlement_id)
  values (p_product_id, v_excess, 1, p_settlement_id)
  returning id into v_batch;

  for v_row in select * from public.fifo_reconcile_plan(p_product_id, v_excess) where reduce_quantity > 0 loop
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

-- 시작: 미리보기 지문이 지금과 같은지만 싸게 확인한다. 품목 수·차감량·입고 전 출고 줄 수는 화면이 나눠 계산한 값을 참고용으로 적는다.
drop function if exists public.begin_settlement(date, integer, numeric, integer);
create or replace function public.begin_settlement(p_cutoff date, p_fingerprint text, p_products integer, p_quantity numeric, p_shortfall_lines integer default 0)
returns uuid
language plpgsql
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_prev date := public.settled_until();
  v_id uuid;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then raise exception '관리자만 정리 기준일을 선언할 수 있습니다.'; end if;
  if p_cutoff is null or p_cutoff > v_today then raise exception '기준일은 오늘 이전 날짜여야 합니다.'; end if;
  if v_prev is not null and p_cutoff <= v_prev then raise exception '이미 % 까지 정리돼 있습니다. 그보다 늦은 날짜를 고르세요.', to_char(v_prev, 'YYYY-MM-DD'); end if;
  if exists (select 1 from public.inventory_settlements where status = 'running' and undone_at is null) then
    raise exception '진행 중인 정리 기준일이 있습니다. 이어서 적용하거나 되돌린 뒤 다시 선언하세요.';
  end if;
  if p_fingerprint is null or p_fingerprint <> public.settlement_fingerprint() then
    raise exception '미리보기를 본 뒤 재고나 입고분이 바뀌었습니다. 미리보기를 다시 눌러 확인해 주세요.';
  end if;

  insert into public.inventory_settlements (cutoff_date, prev_settled_until, product_count, reduced_quantity, shortfall_lines, ack_rows, ack_reason, status)
  values (p_cutoff, v_prev, greatest(coalesce(p_products, 0), 0), greatest(coalesce(p_quantity, 0), 0), greatest(coalesce(p_shortfall_lines, 0), 0), 0, '정리 기준일 ' || to_char(p_cutoff, 'YYYY-MM-DD'), 'running')
  returning id into v_id;
  return v_id;
end;
$$;

-- 마무리: 정합이 다 끝났는지는 화면(서버 동작)이 후보를 나눠 확인한 뒤 부른다 — 여기서 전체를 한 번에 다시 계산하지 않는다(시간 제한).
create or replace function public.finish_settlement(p_id uuid)
returns integer
language plpgsql
as $$
declare
  v_s record;
  v_acks integer;
begin
  perform set_config('app.internal_write', 'on', true);
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다.'; end if;
  select * into v_s from public.inventory_settlements where id = p_id for update;
  if not found then raise exception '정리 기준일 기록을 찾을 수 없습니다.'; end if;
  if v_s.undone_at is not null then raise exception '이미 되돌린 기록입니다.'; end if;
  if v_s.status = 'done' then raise exception '이미 마무리된 기록입니다.'; end if;
  v_acks := public.settle_data_check_acks(v_s.ack_reason, true);
  update public.inventory_settlements set ack_rows = v_acks, status = 'done' where id = p_id;
  return v_acks;
end;
$$;

-- 322의 한 번에 계산하는 미리보기·정합 목록 함수는 더 쓰지 않는다.
drop function if exists public.settlement_preview(date);
drop function if exists public.list_fifo_reconcile_products(integer, date);

revoke all on function public.list_fifo_reconcile_candidates() from public;
revoke all on function public.settlement_excess_of(uuid[], date) from public;
revoke all on function public.settlement_fingerprint() from public;
revoke all on function public.begin_settlement(date, text, integer, numeric, integer) from public;
grant execute on function public.list_fifo_reconcile_candidates() to authenticated;
grant execute on function public.settlement_excess_of(uuid[], date) to authenticated;
grant execute on function public.settlement_fingerprint() to authenticated;
grant execute on function public.begin_settlement(date, text, integer, numeric, integer) to authenticated;
