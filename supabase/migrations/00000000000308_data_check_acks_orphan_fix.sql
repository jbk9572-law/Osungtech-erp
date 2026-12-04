-- 데이터 점검 개선 1) 삭제된 전표에 남은 입출고 기록을 정리(되돌림 기록 추가) 2) "참고" 항목을 사람이 [확인함]/[끄기]로 건수에서 뺄 수 있게.
--  · 문제 항목(error)은 숨길 수 없다 — 확인함·끄기는 참고(info) 항목만(서버가 다시 막는다).
--  · 정리는 관리자만. 기록을 지우지 않고 "되돌림 기록"을 더해 합을 0으로 만든다(저장 재고 = 기록 합계 유지). 이미 재고가 쓰여 되돌릴 수 없는 건은 건너뛰고 알린다.

create table public.data_check_acks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  check_key text not null,
  row_key text, -- null = 이 항목 전체 끄기
  reason text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
create unique index data_check_acks_unique_idx on public.data_check_acks (tenant_id, is_demo, check_key, coalesce(row_key, ''));
alter table public.data_check_acks enable row level security;
create policy "data_check_acks_tenant_isolation" on public.data_check_acks
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "data_check_acks_demo_isolation" on public.data_check_acks
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "data_check_acks_select_authenticated" on public.data_check_acks
  for select using (auth.role() = 'authenticated');
-- 쓰기 정책은 일부러 없다 — 아래 함수로만 기록된다.

-- 점검 줄의 "같은 줄" 표식 — 품목·창고·전표 id 를 이어 붙인다.
create or replace function public.data_check_row_key(p_product uuid, p_warehouse uuid, p_ref uuid)
returns text
language sql
immutable
as $$ select coalesce(p_product::text, '') || '|' || coalesce(p_warehouse::text, '') || '|' || coalesce(p_ref::text, '') $$;

-- 숨길 수 있는(=오류가 아닌 "참고") 항목들.
create or replace function public.data_check_ackable_keys()
returns text[]
language sql
immutable
as $$ select array['negative_stock','pending_future','invoice_vs_order','payment_sign','item_quantity','order_no_tx','fifo_layer_empty','direct_group_orphan','stock_timeline_negative','cost_zero'] $$;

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
           r.c_severity = 'info' and exists (
             select 1 from public.data_check_acks a
             where a.tenant_id = v_tenant and a.is_demo = v_demo and a.check_key = r.c_key
               and (a.row_key is null or a.row_key = public.data_check_row_key(r.c_product_id, r.c_warehouse_id, r.c_ref_id))))), '[]'::jsonb)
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

-- 줄 단위 [확인함] — p_rows: [{product_id, warehouse_id, ref_id}] (지금 점검에 실제로 나오는 줄만 받는다).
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
begin
  if auth.uid() is null then raise exception '인증되지 않은 요청입니다.'; end if;
  if not public.is_admin() then raise exception '관리자만 확인함 처리를 할 수 있습니다.'; end if;
  if not (p_key = any (public.data_check_ackable_keys())) then raise exception '이 항목은 오류 항목이라 확인함으로 숨길 수 없습니다.'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception '확인함 처리할 줄을 선택해 주세요.'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception '한 번에 500줄까지 처리할 수 있습니다.'; end if;
  select array_agg(public.data_check_row_key(nullif(e ->> 'product_id', '')::uuid, nullif(e ->> 'warehouse_id', '')::uuid, nullif(e ->> 'ref_id', '')::uuid))
  into v_keys from jsonb_array_elements(p_rows) e;
  insert into public.data_check_acks (tenant_id, is_demo, check_key, row_key, reason)
  select v_tenant, v_demo, p_key, c.k, nullif(trim(coalesce(p_reason, '')), '')
  from (select distinct public.data_check_row_key(x.c_product_id, x.c_warehouse_id, x.c_ref_id) as k
        from public.data_check_collect() x where x.c_key = p_key) c
  where c.k = any (v_keys)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.ack_data_check_rows(text, jsonb, text) from public, anon;
grant execute on function public.ack_data_check_rows(text, jsonb, text) to authenticated;

-- 항목 전체 끄기/켜기 + 확인함 취소(p_off=false 면 그 항목의 확인함·끄기를 모두 푼다).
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
  if not (p_key = any (public.data_check_ackable_keys())) then raise exception '이 항목은 오류 항목이라 끌 수 없습니다.'; end if;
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

-- 삭제된 전표에 남은 입출고 기록 정리: 전표는 없는데 (품목·창고)별 기록 합이 0이 아닌 것에 "되돌림 기록"을 더해 합을 0으로 만든다.
-- 날짜는 원래 기록 날짜. 이미 그 재고가 쓰여 되돌리면 마이너스가 되는 건은 건너뛰고 건수로 알린다. 결과 {fixed, skipped}.
create or replace function public.fix_orphan_order_transactions()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  v_g record;
  v_fixed integer := 0;
  v_skipped integer := 0;
  v_details jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception '인증되지 않은 요청입니다.'; end if;
  if not public.is_admin() then raise exception '관리자만 실행할 수 있습니다.'; end if;
  perform pg_advisory_xact_lock(hashtext('orphan_fix:' || v_tenant::text));
  begin
    set constraints stock_timeline_enforce immediate;
  exception when undefined_object then null;
  end;

  for v_g in
    with ox as (
      select
        coalesce(substring(t.reference from '^(sales|purchase)_order'),
                 case when t.sales_order_id is not null then 'sales' when t.purchase_order_id is not null then 'purchase' end) as kind,
        coalesce(substring(t.reference from ':([0-9a-f-]{36})$')::uuid, t.sales_order_id, t.purchase_order_id) as oid,
        t.product_id, t.warehouse_id,
        sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) as net,
        min(t.transaction_date) as d
      from public.inventory_transactions t
      where t.tenant_id = v_tenant and t.is_demo = v_demo
        and (t.reference ~ '^(sales|purchase)_order(_reversal)?:[0-9a-f-]{36}$' or t.sales_order_id is not null or t.purchase_order_id is not null)
      group by 1, 2, 3, 4
    )
    select o.* from ox o
    where o.kind is not null and o.oid is not null and o.net <> 0
      and not exists (select 1 from public.sales_orders so where so.id = o.oid)
      and not exists (select 1 from public.purchase_orders po where po.id = o.oid)
    order by o.d, o.oid
  loop
    begin
      insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, created_by, transaction_date)
      values (v_g.product_id, v_g.warehouse_id, 'adjustment', -v_g.net, v_g.kind || '_order_reversal:' || v_g.oid, auth.uid(), v_g.d);
      v_fixed := v_fixed + 1;
      v_details := v_details || jsonb_build_object('key', 'order_net', 'ref_id', v_g.oid, 'product_id', v_g.product_id, 'warehouse_id', v_g.warehouse_id,
        'label', v_g.kind || ' (삭제된 전표)', 'detail', '남은 기록 합 ' || trim_scale(v_g.net) || ' → 되돌림 ' || trim_scale(-v_g.net));
    exception when others then
      v_skipped := v_skipped + 1;
    end;
  end loop;

  begin
    set constraints stock_timeline_enforce deferred;
  exception when undefined_object then null;
  end;

  insert into public.data_check_runs (tenant_id, trigger_kind, run_by, check_count, summary, details, note)
  values (v_tenant, 'fix', auth.uid(), 0, '[]'::jsonb, v_details,
    '삭제된 전표 잔여 기록 ' || v_fixed || '건 정리' || case when v_skipped > 0 then ' (재고가 이미 쓰여 ' || v_skipped || '건은 건너뜀)' else '' end);

  return jsonb_build_object('fixed', v_fixed, 'skipped', v_skipped);
end;
$$;
revoke all on function public.fix_orphan_order_transactions() from public, anon;
grant execute on function public.fix_orphan_order_transactions() to authenticated;
