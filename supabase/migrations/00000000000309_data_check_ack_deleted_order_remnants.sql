-- 데이터 점검 개선 2) "삭제된 전표에 기록이 남음"(order_net 중 삭제된 전표)은 재고가 이미 그 기록을 반영한 채 맞게 쓰이고 있을 수 있다 —
--    재고 수량은 그대로 두고 점검 목록에서만 빼는 [확인함]을 허용하되 "한꺼번에 무조건 숨김"이 아니다:
--      · 줄 단위 + 확인한 때의 남은 수량까지 기억 → 그 뒤 수량이 달라지면 다시 문제로 뜬다.  · 사유 필수(누가·언제·왜).
--      · 새로 생기는 건은 그대로 문제로 뜨고, "저장 재고 = 기록 합계" 점검(재고가 실제로 틀어지는 경우)은 그대로 살아 있다.
--    살아 있는 전표의 수량 불일치는 여전히 숨길 수 없다. 재고까지 되돌리는 정리(fix_orphan_order_transactions)는 화면에서 "고급" 선택으로 내린다.

create or replace function public.data_check_run_internal(p_kind text, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  v_start timestamptz := clock_timestamp();
  v_rows jsonb;
  v_all jsonb;
  v_hidden jsonb;
  v_targets jsonb;
  v_summary jsonb;
  v_details jsonb;
  v_problem integer;
  v_info integer;
  v_id uuid;
begin
  if v_tenant is null then
    raise exception '회사 정보를 확인할 수 없습니다.';
  end if;

  -- "확인함"(참고 항목만): 사람이 확인했다고 표시한 줄·끈 항목은 건수에서 뺀다. 빠진 개수는 항목별 acked 로 따로 보여 준다(숨긴 만큼이 보이게).
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('hidden',
           case
             when r.c_severity = 'info' then exists (
               select 1 from public.data_check_acks a
               where a.tenant_id = v_tenant and a.is_demo = v_demo and a.check_key = r.c_key
                 and (a.row_key is null or a.row_key = public.data_check_row_key(r.c_product_id, r.c_warehouse_id, r.c_ref_id)))
             -- 삭제된 전표에 남은 기록: 확인한 "그때의 남은 수량"까지 같아야 숨긴다 — 그 뒤 수량이 달라지면 다시 문제로 뜬다.
             when r.c_key = 'order_net' and r.c_detail like '삭제된 전표%' then exists (
               select 1 from public.data_check_acks a
               where a.tenant_id = v_tenant and a.is_demo = v_demo and a.check_key = 'order_net'
                 and a.row_key = public.data_check_row_key(r.c_product_id, r.c_warehouse_id, r.c_ref_id) || '|' || coalesce(r.c_actual, 0)::text)
             else false
           end)), '[]'::jsonb)
  into v_all
  from public.data_check_collect() r;
  select coalesce(jsonb_agg(e - 'hidden'), '[]'::jsonb) into v_rows from jsonb_array_elements(v_all) e where not (e ->> 'hidden')::boolean;
  select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) into v_hidden
  from (select e ->> 'c_key' as k, count(*) as n from jsonb_array_elements(v_all) e where (e ->> 'hidden')::boolean group by 1) h;

  -- "검사 대상 수" — 화면에 "무엇을 몇 개 봤는지" 보여 주려고 센다.
  select jsonb_build_object(
    'cache_vs_ledger', (select count(*) from public.inventory where tenant_id = v_tenant and is_demo = v_demo),
    'order_date', (select count(*) from public.inventory_transactions where tenant_id = v_tenant and is_demo = v_demo and reference ~ '^(sales|purchase)_order(_reversal)?:'),
    'order_net', (select (select count(*) from public.sales_orders where tenant_id = v_tenant and is_demo = v_demo)
                       + (select count(*) from public.purchase_orders where tenant_id = v_tenant and is_demo = v_demo)),
    'fifo_layer', (select count(*) from public.purchase_order_items where tenant_id = v_tenant and is_demo = v_demo),
    'fifo_overuse', (select count(*) from public.sales_order_items where tenant_id = v_tenant and is_demo = v_demo),
    'transfer_net', (select count(distinct reference) from public.inventory_transactions where tenant_id = v_tenant and is_demo = v_demo and reference like 'stock\_transfer%'),
    'negative_stock', (select count(*) from public.inventory where tenant_id = v_tenant and is_demo = v_demo),
    'pending_future', (select count(distinct product_id) from public.inventory_transactions where tenant_id = v_tenant and is_demo = v_demo),
    'tenant_mix', (select count(*) from public.inventory_transactions where tenant_id = v_tenant and is_demo = v_demo),
    'invoice_total', (select (select count(*) from public.tax_invoices where tenant_id = v_tenant and is_demo = v_demo)
                           + (select count(*) from public.purchase_received_invoices where tenant_id = v_tenant and is_demo = v_demo)),
    'invoice_items', (select count(*) from public.tax_invoices where tenant_id = v_tenant and is_demo = v_demo),
    'invoice_vs_order', (select count(*) from public.tax_invoices where tenant_id = v_tenant and is_demo = v_demo),
    'payment_sign', (select (select count(*) from public.customer_payments where tenant_id = v_tenant and is_demo = v_demo)
                          + (select count(*) from public.supplier_payments where tenant_id = v_tenant and is_demo = v_demo)),
    'future_adjustment', (select count(*) from public.inventory_transactions where tenant_id = v_tenant and is_demo = v_demo and type = 'adjustment'),
    'order_no_tx', (select (select count(*) from public.sales_orders where tenant_id = v_tenant and is_demo = v_demo) + (select count(*) from public.purchase_orders where tenant_id = v_tenant and is_demo = v_demo)),
    'fifo_layer_empty', (select count(*) from public.purchase_order_items where tenant_id = v_tenant and is_demo = v_demo),
    'stock_timeline_negative', (select count(*) from (select distinct product_id, warehouse_id from public.inventory_transactions where tenant_id = v_tenant and is_demo = v_demo) z),
    'cost_zero', (select count(distinct product_id) from public.sales_order_items where tenant_id = v_tenant and is_demo = v_demo and product_id is not null),
    'direct_group_orphan', (select (select count(*) from public.sales_orders where tenant_id = v_tenant and is_demo = v_demo and direct_group_id is not null) + (select count(*) from public.purchase_orders where tenant_id = v_tenant and is_demo = v_demo and direct_group_id is not null)),
    'item_quantity', (select (select count(*) from public.sales_order_items where tenant_id = v_tenant and is_demo = v_demo)
                           + (select count(*) from public.purchase_order_items where tenant_id = v_tenant and is_demo = v_demo))
  ) into v_targets;

  select coalesce(jsonb_agg(jsonb_build_object(
    'key', m.k, 'label', m.label, 'severity', m.sev,
    'target', coalesce((v_targets ->> m.k)::bigint, 0),
    'count', (select count(*) from jsonb_array_elements(v_rows) e where e ->> 'c_key' = m.k),
    'acked', coalesce((v_hidden ->> m.k)::int, 0),
    'off', exists (select 1 from public.data_check_acks a where a.tenant_id = v_tenant and a.is_demo = v_demo and a.check_key = m.k and a.row_key is null)
  ) order by m.ord), '[]'::jsonb)
  into v_summary
  from (values
    (1, 'cache_vs_ledger', 'error', '저장 재고 = 입출고 기록 합계'),
    (2, 'order_date', 'error', '한 전표에 딸린 입출고 기록의 날짜가 같음 (되돌림·수정 포함)'),
    (3, 'order_net', 'error', '전표 ↔ 입출고 기록 짝 (살아 있는 전표는 수량 그대로, 삭제된 전표는 합 0)'),
    (4, 'fifo_layer', 'error', '입고분 남은 수량 = 입고 수량 − 출고에 쓴 수량'),
    (5, 'fifo_overuse', 'error', '출고 줄이 쓴 입고분이 출고 수량을 넘지 않음'),
    (6, 'transfer_net', 'error', '창고 이동은 출발·도착 합이 0'),
    (7, 'negative_stock', 'info', '마이너스 재고 품목'),
    (8, 'pending_future', 'info', '날짜가 아직 안 된 예정분이 있는 품목'),
    (9, 'tenant_mix', 'error', '다른 회사 품목·거래처·창고가 섞이지 않음'),
    (10, 'invoice_total', 'error', '세금계산서 공급가액 + 세액 = 합계 (발행·받은 계산서)'),
    (11, 'invoice_items', 'error', '발행 세금계산서 금액 = 품목 줄 합계'),
    (12, 'invoice_vs_order', 'info', '발행 세금계산서 공급가액 = 매출 전표 금액'),
    (13, 'payment_sign', 'info', '0원 이하 수금·지급 기록'),
    (14, 'item_quantity', 'info', '수량이 0 이하인 품목 줄'),
    (15, 'future_adjustment', 'error', '수기 조정·실사 기록이 오늘 이후 날짜가 아님'),
    (16, 'order_no_tx', 'info', '입출고 기록이 하나도 없는 전표 (직납·재고 미사용 전표)'),
    (17, 'fifo_layer_empty', 'info', '원가 층이 비어 있는 입고분 (남은 수량 0 · 쓴 기록 0)'),
    (18, 'direct_group_orphan', 'info', '직납 묶음의 짝 전표가 한쪽만 남음 (한쪽만 지운 경우)'),
    (19, 'stock_timeline_negative', 'info', '오늘 이후 예상 재고가 0 미만이 되는 품목·창고 (입고 전 판매·입고 날짜 미룸)'),
    (20, 'cost_zero', 'info', '매출에 팔린 적이 있는데 원가가 0원인 품목 (이익 계산에 영향)')
  ) as m(ord, k, sev, label);

  select coalesce(sum((s ->> 'count')::int) filter (where s ->> 'severity' = 'error'), 0),
         coalesce(sum((s ->> 'count')::int) filter (where s ->> 'severity' = 'info'), 0)
  into v_problem, v_info
  from jsonb_array_elements(v_summary) s;

  -- 상세는 항목별 최대 200건(문제가 아주 많아도 이력 한 줄이 커지지 않게).
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', r.c_key, 'severity', r.c_severity, 'product_id', r.c_product_id, 'warehouse_id', r.c_warehouse_id,
    'ref_id', r.c_ref_id, 'label', r.c_label, 'expected', r.c_expected, 'actual', r.c_actual, 'detail', r.c_detail
  )), '[]'::jsonb)
  into v_details
  from (
    select x.*, row_number() over (partition by x.c_key order by x.c_label) as rn
    from jsonb_to_recordset(v_rows) as x(
      c_key text, c_severity text, c_product_id uuid, c_warehouse_id uuid, c_ref_id uuid,
      c_label text, c_expected numeric, c_actual numeric, c_detail text
    )
  ) r
  where r.rn <= 200;

  insert into public.data_check_runs
    (tenant_id, trigger_kind, run_by, duration_ms, check_count, problem_count, info_count, summary, details)
  values
    (v_tenant, p_kind, p_actor,
     (extract(epoch from (clock_timestamp() - v_start)) * 1000)::int,
     jsonb_array_length(v_summary), v_problem, v_info, v_summary, v_details)
  returning id into v_id;

  -- 이력은 최근 120건만 남긴다(자동 검사가 매일 돌아도 표가 무한히 커지지 않게).
  delete from public.data_check_runs
  where tenant_id = v_tenant
    and id in (
      select d.id from public.data_check_runs d
      where d.tenant_id = v_tenant
      order by d.run_at desc, d.id
      offset 120
    );

  return v_id;
end;
$$;


-- 줄 단위 [확인함] — 참고 항목 + 삭제된 전표 잔여 기록(order_net 의 '삭제된 전표' 줄). p_rows: [{product_id, warehouse_id, ref_id}]
-- order_net 은 사유가 필수이고, 확인한 시점의 남은 수량을 함께 저장한다(수량이 달라지면 다시 문제로 뜬다).
create or replace function public.ack_data_check_rows(p_key text, p_rows jsonb, p_reason text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  v_keys text[];
  v_n integer;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then raise exception '인증되지 않은 요청입니다.'; end if;
  if not public.is_admin() then raise exception '관리자만 확인함 처리를 할 수 있습니다.'; end if;
  if not (p_key = any (public.data_check_ackable_keys()) or p_key = 'order_net') then raise exception '이 항목은 오류 항목이라 확인함으로 숨길 수 없습니다.'; end if;
  if p_key = 'order_net' and (v_reason is null or length(v_reason) < 2) then raise exception '확인한 사유를 적어 주세요(예: 재고실사로 현재 재고가 맞음).'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception '확인함 처리할 줄을 선택해 주세요.'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception '한 번에 500줄까지 처리할 수 있습니다.'; end if;
  select array_agg(public.data_check_row_key(nullif(e ->> 'product_id', '')::uuid, nullif(e ->> 'warehouse_id', '')::uuid, nullif(e ->> 'ref_id', '')::uuid))
  into v_keys from jsonb_array_elements(p_rows) e;
  insert into public.data_check_acks (tenant_id, is_demo, check_key, row_key, reason)
  select v_tenant, v_demo, p_key,
         case when p_key = 'order_net' then c.k || '|' || coalesce(c.actual, 0)::text else c.k end,
         v_reason
  from (select distinct public.data_check_row_key(x.c_product_id, x.c_warehouse_id, x.c_ref_id) as k, x.c_actual as actual
        from public.data_check_collect() x
        where x.c_key = p_key and (p_key <> 'order_net' or x.c_detail like '삭제된 전표%')) c
  where c.k = any (v_keys)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.ack_data_check_rows(text, jsonb, text) from public, anon;
grant execute on function public.ack_data_check_rows(text, jsonb, text) to authenticated;

-- 항목 전체 끄기/켜기 + 확인함 취소. 끄기(p_off=true)는 참고 항목만, 취소(p_off=false: 그 항목의 확인함·끄기를 모두 풂)는 order_net 도 된다.
create or replace function public.set_data_check_item_off(p_key text, p_off boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
begin
  if auth.uid() is null then raise exception '인증되지 않은 요청입니다.'; end if;
  if not public.is_admin() then raise exception '관리자만 변경할 수 있습니다.'; end if;
  if not (p_key = any (public.data_check_ackable_keys()) or (p_key = 'order_net' and not p_off)) then raise exception '이 항목은 오류 항목이라 끌 수 없습니다.'; end if;
  if p_off then
    insert into public.data_check_acks (tenant_id, is_demo, check_key, row_key, reason)
    values (v_tenant, v_demo, p_key, null, nullif(trim(coalesce(p_reason, '')), ''))
    on conflict do nothing;
  else
    delete from public.data_check_acks where tenant_id = v_tenant and is_demo = v_demo and check_key = p_key;
  end if;
end;
$$;
revoke all on function public.set_data_check_item_off(text, boolean, text) from public, anon;
grant execute on function public.set_data_check_item_off(text, boolean, text) to authenticated;
