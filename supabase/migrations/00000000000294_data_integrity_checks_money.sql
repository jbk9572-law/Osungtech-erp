-- 데이터 점검 2단계(금액·세금계산서·수금/지급·회사 섞임). 1단계(293)의 두 함수를 같은 이름으로 다시 정의해 항목을 넓힌다.
--
-- 쓰기 경로 감사 결과: 미수금·미지급 잔액은 저장값이 없고 get_customer_balances/get_supplier_balances 가 매번
-- (전표 합계 − 수금/지급 합계)로 계산한다 — 그래서 "저장 잔액이 어긋나는" 일은 구조상 없다.
-- 돈 숫자가 따로 저장되는 곳은 세금계산서(발행·받은)뿐이라 그쪽 합계 일치를 점검하고,
-- 수금·지급 기록과 전표·거래처·창고의 회사 섞임, 이상 값(0원 이하 금액·수량)을 본다.
--   10 invoice_total      세금계산서 공급가액 + 세액 = 합계 (발행·받은)
--   11 invoice_items      발행 세금계산서 금액 = 품목 줄 합계
--   12 invoice_vs_order   (참고) 발행 세금계산서 공급가액 ≠ 매출 전표 금액(전표를 고친 뒤 수정발행 필요 가능)
--   13 payment_sign       (참고) 0원 이하 수금·지급
--   14 item_quantity      (참고) 수량 0 이하 품목 줄
--    9 tenant_mix         거래처·창고·수금·지급·세금계산서까지 넓힘
-- 못 하는 것: 하청 정산, 지급결의서, 급여 등은 아직 점검하지 않는다(화면 안내문에도 적는다).

create or replace function public.data_check_collect()
returns table (
  c_key text, c_severity text, c_product_id uuid, c_warehouse_id uuid, c_ref_id uuid,
  c_label text, c_expected numeric, c_actual numeric, c_detail text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  v_today_kst date := (now() at time zone 'Asia/Seoul')::date;
begin
  if v_tenant is null then
    raise exception '회사 정보를 확인할 수 없습니다.';
  end if;

  -- 1) 저장 재고 = 입출고 기록 합계 (기록은 있는데 저장 재고 행이 없는 (품목, 창고)도 본다)
  return query
  with pairs as (
    select inv.product_id as pid, inv.warehouse_id as wid, inv.quantity as cached
    from public.inventory inv
    where inv.tenant_id = v_tenant and inv.is_demo = v_demo
    union all
    select t.product_id, t.warehouse_id, 0::numeric
    from public.inventory_transactions t
    where t.tenant_id = v_tenant and t.is_demo = v_demo
      and not exists (
        select 1 from public.inventory i
        where i.product_id = t.product_id and i.warehouse_id is not distinct from t.warehouse_id
      )
    group by t.product_id, t.warehouse_id
  ),
  -- materialized: 비싼 재고 계산 함수를 (품목, 창고)마다 딱 한 번만 부르게 못 박는다. 이게 없으면 조인 계획에 따라 같은 함수가 여러 번 불려 시간 제한에 걸렸다.
  calc as materialized (
    select pr.pid, pr.wid, pr.cached,
      coalesce(public.get_ledger_opening_balance(pr.pid, pr.wid, 'infinity'::timestamptz), 0) as computed
    from pairs pr
  ),
  bad as materialized (
    select c.pid, c.wid, c.cached, c.computed from calc c where c.cached <> c.computed
  )
  select 'cache_vs_ledger'::text, 'error'::text, b.pid, b.wid, null::uuid,
    trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    b.computed, b.cached,
    '저장된 재고와 입출고 기록 합계가 다릅니다'::text
  from bad b
  join public.products p on p.id = b.pid;

  -- 2) 전표에 딸린 입출고 기록 날짜
  return query
  select 'order_date'::text, 'error'::text, g.g_product_id, null::uuid, g.g_oid,
    (case when g.g_kind = 'sales' then '매출' else '매입' end)
      || (case when g.g_alive then ' #' || coalesce(g.g_doc_no::text, '?') else ' (삭제된 전표)' end),
    null::numeric, null::numeric,
    ('기록 날짜 ' || g.g_dates || ' → 맞는 날짜 ' || to_char(g.g_right_date, 'YYYY-MM-DD'))::text
  from public.data_check_order_date_groups() g;

  -- 3) 전표 ↔ 입출고 기록 짝: 살아 있는 전표는 전표 수량 그대로, 삭제된 전표는 합이 0
  return query
  with ox as (
    select
      substring(t.reference from '^(sales|purchase)_order') as kind,
      substring(t.reference from ':([0-9a-f-]{36})$')::uuid as oid,
      t.product_id,
      sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) as net
    from public.inventory_transactions t
    where t.tenant_id = v_tenant and t.is_demo = v_demo
      and t.reference ~ '^(sales|purchase)_order(_reversal)?:[0-9a-f-]{36}$'
    group by 1, 2, 3
  ),
  ex as (
    select 'sales'::text as kind, so.id as oid, coalesce(pp.parent_product_id, i.product_id) as pid,
      sum(case when so.is_return then i.quantity else -i.quantity end) as q
    from public.sales_orders so
    join public.sales_order_items i on i.sales_order_id = so.id
    left join public.products pp on pp.id = i.product_id
    where so.tenant_id = v_tenant and so.is_demo = v_demo and i.product_id is not null
    group by so.id, coalesce(pp.parent_product_id, i.product_id)
    union all
    select 'purchase'::text, po.id, i.product_id, sum(i.quantity)
    from public.purchase_orders po
    join public.purchase_order_items i on i.purchase_order_id = po.id
    where po.tenant_id = v_tenant and po.is_demo = v_demo and i.product_id is not null
    group by po.id, i.product_id
  )
  select 'order_net'::text, 'error'::text, coalesce(o.product_id, e.pid), null::uuid, coalesce(o.oid, e.oid),
    (case when coalesce(o.kind, e.kind) = 'sales' then '매출' else '매입' end)
      || (case
            when coalesce(o.kind, e.kind) = 'sales' then
              coalesce((select ' #' || so2.doc_no from public.sales_orders so2 where so2.id = coalesce(o.oid, e.oid)), ' (삭제된 전표)')
            else
              coalesce((select ' #' || po2.doc_no from public.purchase_orders po2 where po2.id = coalesce(o.oid, e.oid)), ' (삭제된 전표)')
          end),
    coalesce(e.q, 0), coalesce(o.net, 0),
    (case
       when e.oid is null then '삭제된 전표인데 입출고 기록이 남아 있습니다'
       when o.oid is null then '전표는 있는데 입출고 기록이 없습니다'
       else '전표 수량과 입출고 기록 합계가 다릅니다'
     end)::text
  from ox o
  full join ex e on e.kind = o.kind and e.oid = o.oid and e.pid = o.product_id
  where coalesce(o.net, 0) <> coalesce(e.q, 0);

  -- 4) 입고분 남은 수량 = 입고 수량 − 출고에 쓴 수량
  return query
  select 'fifo_layer'::text, 'error'::text, poi.product_id, null::uuid, poi.id,
    '매입 #' || coalesce(po.doc_no::text, '?') || ' ' || trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, poi.custom_name, '')),
    poi.quantity - coalesce(sum(fc.consumed_quantity), 0), poi.remaining_quantity,
    '입고분 남은 수량이 (입고 수량 − 출고에 쓴 수량)과 다릅니다'::text
  from public.purchase_order_items poi
  join public.purchase_orders po on po.id = poi.purchase_order_id
  left join public.products p on p.id = poi.product_id
  left join public.fifo_consumptions fc on fc.purchase_order_item_id = poi.id
  where poi.tenant_id = v_tenant and poi.is_demo = v_demo
  group by poi.id, po.doc_no, p.sku, p.name
  having poi.remaining_quantity <> poi.quantity - coalesce(sum(fc.consumed_quantity), 0);

  -- 5) 한 출고 줄이 쓴 입고분 합이 그 줄의 출고 수량을 넘지 않음
  return query
  select 'fifo_overuse'::text, 'error'::text, soi.product_id, null::uuid, soi.id,
    '매출 #' || coalesce(so.doc_no::text, '?') || ' ' || trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, soi.custom_name, '')),
    soi.quantity, sum(fc.consumed_quantity),
    '출고 줄이 쓴 입고분이 출고 수량보다 많습니다'::text
  from public.sales_order_items soi
  join public.sales_orders so on so.id = soi.sales_order_id
  left join public.products p on p.id = soi.product_id
  join public.fifo_consumptions fc on fc.sales_order_item_id = soi.id
  where soi.tenant_id = v_tenant and soi.is_demo = v_demo
  group by soi.id, so.doc_no, p.sku, p.name
  having sum(fc.consumed_quantity) > soi.quantity;

  -- 6) 창고 이동은 (되돌림 포함) 출발·도착 합이 0
  return query
  select 'transfer_net'::text, 'error'::text, t.product_id, null::uuid,
    substring(t.reference from ':([0-9a-f-]{36})$')::uuid,
    '창고 이동 ' || trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    0::numeric,
    sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end),
    '출발·도착 창고의 입출고 합이 0이 아닙니다'::text
  from public.inventory_transactions t
  join public.products p on p.id = t.product_id
  where t.tenant_id = v_tenant and t.is_demo = v_demo
    and t.reference ~ '^stock_transfer(_reversal)?:[0-9a-f-]{36}$'
  group by t.product_id, substring(t.reference from ':([0-9a-f-]{36})$'), p.sku, p.name
  having sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) <> 0;

  -- 7) (참고) 마이너스 재고
  return query
  select 'negative_stock'::text, 'info'::text, inv.product_id, inv.warehouse_id, null::uuid,
    trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    0::numeric, inv.quantity,
    '재고가 0보다 작습니다'::text
  from public.inventory inv
  join public.products p on p.id = inv.product_id
  where inv.tenant_id = v_tenant and inv.is_demo = v_demo and inv.quantity < 0;

  -- 8) (참고) 날짜가 아직 안 된 예정분이 있는 품목 — 오류가 아니라 "재고수량"과 "실재고"가 다르게 보이는 품목
  return query
  select 'pending_future'::text, 'info'::text, t.product_id, null::uuid, null::uuid,
    trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    0::numeric,
    sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end),
    ('예정분 ' || count(*) || '건 (가장 먼 날짜 ' || to_char(max(t.transaction_date), 'YYYY-MM-DD') || ')')::text
  from public.inventory_transactions t
  join public.products p on p.id = t.product_id
  where t.tenant_id = v_tenant and t.is_demo = v_demo and t.transaction_date > v_today_kst
  group by t.product_id, p.sku, p.name;

  -- 9) 다른 회사 품목이 내 전표·입출고 기록에 섞이지 않음
  return query
  select 'tenant_mix'::text, 'error'::text, x.pid, null::uuid, x.rid, x.lbl, null::numeric, null::numeric,
    '다른 회사 품목이 연결돼 있습니다'::text
  from (
    select t.product_id as pid, t.id as rid, '입출고 기록'::text as lbl
    from public.inventory_transactions t
    join public.products p on p.id = t.product_id
    where t.tenant_id = v_tenant and p.tenant_id <> v_tenant
    union all
    select i.product_id, i.id, '매출 품목 줄'
    from public.sales_order_items i join public.products p on p.id = i.product_id
    where i.tenant_id = v_tenant and p.tenant_id <> v_tenant
    union all
    select i.product_id, i.id, '매입 품목 줄'
    from public.purchase_order_items i join public.products p on p.id = i.product_id
    where i.tenant_id = v_tenant and p.tenant_id <> v_tenant
  ) x;
  -- 10) 세금계산서(발행·받은): 공급가액 + 세액 = 합계
  return query
  select 'invoice_total'::text, 'error'::text, null::uuid, null::uuid, x.rid, x.lbl,
    x.supply + x.tax, x.total, '공급가액 + 세액이 합계와 다릅니다'::text
  from (
    select ti.id as rid, ('발행 세금계산서 ' || to_char(ti.issue_date, 'YYYY-MM-DD')) as lbl,
      ti.supply_amount as supply, ti.tax_amount as tax, ti.total_amount as total
    from public.tax_invoices ti
    where ti.tenant_id = v_tenant and ti.is_demo = v_demo
    union all
    select pri.id, ('받은 세금계산서 ' || to_char(pri.issue_date, 'YYYY-MM-DD') || ' ' || pri.supplier_name),
      pri.supply_amount, pri.tax_amount, pri.total_amount
    from public.purchase_received_invoices pri
    where pri.tenant_id = v_tenant and pri.is_demo = v_demo
  ) x
  where x.supply + x.tax <> x.total;

  -- 11) 발행 세금계산서: 공급가액·세액 = 품목 줄 합계 (줄이 있는 계산서만)
  return query
  select 'invoice_items'::text, 'error'::text, null::uuid, null::uuid, ti.id,
    '발행 세금계산서 ' || to_char(ti.issue_date, 'YYYY-MM-DD'),
    sum(it.supply_amount) + sum(it.tax_amount), ti.supply_amount + ti.tax_amount,
    ('품목 줄 합계(공급가 ' || sum(it.supply_amount) || ' / 세액 ' || sum(it.tax_amount) || ')가 계산서 금액(공급가 ' || ti.supply_amount || ' / 세액 ' || ti.tax_amount || ')과 다릅니다')::text
  from public.tax_invoices ti
  join public.tax_invoice_items it on it.tax_invoice_id = ti.id
  where ti.tenant_id = v_tenant and ti.is_demo = v_demo
  group by ti.id, ti.issue_date, ti.supply_amount, ti.tax_amount
  having sum(it.supply_amount) <> ti.supply_amount or sum(it.tax_amount) <> ti.tax_amount;

  -- 12) (참고) 발행한 세금계산서 공급가액 ≠ 그 매출 전표의 품목 합계 — 계산서 발행 뒤에 전표를 고쳤거나 수정발행이 필요한 경우
  return query
  select 'invoice_vs_order'::text, 'info'::text, null::uuid, null::uuid, ti.id,
    '매출 #' || coalesce(so.doc_no::text, '?') || ' 세금계산서 ' || to_char(ti.issue_date, 'YYYY-MM-DD'),
    sum(i.quantity * i.unit_price), ti.supply_amount,
    '발행한 세금계산서 공급가액이 매출 전표 금액과 다릅니다(전표를 고쳤다면 수정발행이 필요할 수 있습니다)'::text
  from public.tax_invoices ti
  join public.sales_orders so on so.id = ti.sales_order_id
  join public.sales_order_items i on i.sales_order_id = so.id
  where ti.tenant_id = v_tenant and ti.is_demo = v_demo and not so.is_return
  group by ti.id, ti.issue_date, ti.supply_amount, so.doc_no
  having abs(sum(i.quantity * i.unit_price) - ti.supply_amount) >= 1;

  -- 13) (참고) 0원 이하 수금·지급 기록 — 환불·정정이면 정상이지만 입력 실수일 수 있다
  return query
  select 'payment_sign'::text, 'info'::text, null::uuid, null::uuid, x.rid, x.lbl, null::numeric, x.amt,
    '금액이 0 이하입니다'::text
  from (
    select cp.id as rid, ('수금 ' || to_char(cp.paid_at, 'YYYY-MM-DD') || ' ' || coalesce(c.name, '')) as lbl, cp.amount as amt
    from public.customer_payments cp left join public.customers c on c.id = cp.customer_id
    where cp.tenant_id = v_tenant and cp.is_demo = v_demo and cp.amount <= 0
    union all
    select sp.id, ('지급 ' || to_char(sp.paid_at, 'YYYY-MM-DD') || ' ' || coalesce(s.name, '')), sp.amount
    from public.supplier_payments sp left join public.suppliers s on s.id = sp.supplier_id
    where sp.tenant_id = v_tenant and sp.is_demo = v_demo and sp.amount <= 0
  ) x;

  -- 14) (참고) 수량이 0 이하인 품목 줄
  return query
  select 'item_quantity'::text, 'info'::text, x.pid, null::uuid, x.rid, x.lbl, null::numeric, x.q,
    '수량이 0 이하입니다'::text
  from (
    select i.id as rid, i.product_id as pid, ('매출 #' || coalesce(so.doc_no::text, '?')) as lbl, i.quantity as q
    from public.sales_order_items i join public.sales_orders so on so.id = i.sales_order_id
    where i.tenant_id = v_tenant and i.is_demo = v_demo and i.product_id is not null and i.quantity <= 0
    union all
    select i.id, i.product_id, ('매입 #' || coalesce(po.doc_no::text, '?')), i.quantity
    from public.purchase_order_items i join public.purchase_orders po on po.id = i.purchase_order_id
    where i.tenant_id = v_tenant and i.is_demo = v_demo and i.product_id is not null and i.quantity <= 0
  ) x;

  -- 15) 다른 회사 거래처·창고가 내 전표·수금·지급·세금계산서에 섞이지 않음(9번의 품목 검사를 거래처·창고까지 넓힘)
  return query
  select 'tenant_mix'::text, 'error'::text, null::uuid, null::uuid, x.rid, x.lbl, null::numeric, null::numeric,
    '다른 회사 거래처·창고가 연결돼 있습니다'::text
  from (
    select so.id as rid, ('매출 #' || coalesce(so.doc_no::text, '?') || ' 출고처') as lbl
    from public.sales_orders so join public.customers c on c.id = so.customer_id
    where so.tenant_id = v_tenant and c.tenant_id <> v_tenant
    union all
    select so.id, ('매출 #' || coalesce(so.doc_no::text, '?') || ' 창고')
    from public.sales_orders so join public.warehouses w on w.id = so.warehouse_id
    where so.tenant_id = v_tenant and w.tenant_id <> v_tenant
    union all
    select po.id, ('매입 #' || coalesce(po.doc_no::text, '?') || ' 공급처')
    from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id
    where po.tenant_id = v_tenant and s.tenant_id <> v_tenant
    union all
    select po.id, ('매입 #' || coalesce(po.doc_no::text, '?') || ' 창고')
    from public.purchase_orders po join public.warehouses w on w.id = po.warehouse_id
    where po.tenant_id = v_tenant and w.tenant_id <> v_tenant
    union all
    select cp.id, '수금 기록'
    from public.customer_payments cp join public.customers c on c.id = cp.customer_id
    where cp.tenant_id = v_tenant and c.tenant_id <> v_tenant
    union all
    select sp.id, '지급 기록'
    from public.supplier_payments sp join public.suppliers s on s.id = sp.supplier_id
    where sp.tenant_id = v_tenant and s.tenant_id <> v_tenant
    union all
    select ti.id, '발행 세금계산서'
    from public.tax_invoices ti join public.customers c on c.id = ti.customer_id
    where ti.tenant_id = v_tenant and c.tenant_id <> v_tenant
  ) x;

end;
$$;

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

  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_rows from public.data_check_collect() r;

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
    'item_quantity', (select (select count(*) from public.sales_order_items where tenant_id = v_tenant and is_demo = v_demo)
                           + (select count(*) from public.purchase_order_items where tenant_id = v_tenant and is_demo = v_demo))
  ) into v_targets;

  select coalesce(jsonb_agg(jsonb_build_object(
    'key', m.k, 'label', m.label, 'severity', m.sev,
    'target', coalesce((v_targets ->> m.k)::bigint, 0),
    'count', (select count(*) from jsonb_array_elements(v_rows) e where e ->> 'c_key' = m.k)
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
    (14, 'item_quantity', 'info', '수량이 0 이하인 품목 줄')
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

revoke all on function public.data_check_collect() from public;
revoke all on function public.data_check_run_internal(text, uuid) from public;


-- ── 속도 수정 ──
-- 운영에서 "canceling statement due to statement timeout"(약 8초 제한)이 났다. 원인(코드로 추정): "내 회사/데모 여부"를 돌려주는
-- current_tenant_id()/is_demo_actor() 는 매번 표를 조회하는 함수라서, WHERE 에 그대로 쓰면 행마다 호출된다. 점검이 품목·창고마다 부르는
-- get_ledger_opening_balance 와 날짜 묶음 함수에서 이 호출이 기록 행 수만큼 반복됐다. (select 함수()) 로 감싸면 한 번만 계산한다(결과 동일).
-- get_ledger_opening_balance 는 재고 화면·원장도 쓰므로 같이 빨라진다.
create or replace function public.get_ledger_opening_balance(
  p_product_id uuid,
  p_warehouse_id uuid default null,
  p_before timestamptz default now()
)
returns numeric
language sql
stable
as $$
  with scope as (
    select
      t.warehouse_id, t.counted_absolute_quantity, t.transaction_date, t.created_at,
      case when t.type = 'out' then -abs(t.quantity) else t.quantity end as signed_qty
    from public.inventory_transactions t
    where t.product_id = p_product_id
      and (p_warehouse_id is null or t.warehouse_id = p_warehouse_id)
      and t.transaction_date < p_before::date
      -- get_product_ledger_rows와 같은 이유로 RLS에만 맡기지 않고 명시
      -- 필터를 둔다(이 함수가 security definer 함수 안에서 중첩 호출될
      -- 때도 안전하도록).
      and t.is_demo = (select public.is_demo_actor())
      and t.tenant_id = (select public.current_tenant_id())
  ),
  anchored as (
    select *,
      count(counted_absolute_quantity) over (
        partition by warehouse_id order by transaction_date, created_at
      ) as anchor_group
    from scope
  ),
  grouped as (
    select warehouse_id, anchor_group,
      coalesce(max(counted_absolute_quantity), 0) as group_base,
      sum(case when counted_absolute_quantity is not null then 0 else signed_qty end) as group_delta
    from anchored
    group by warehouse_id, anchor_group
  ),
  latest as (
    select warehouse_id, group_base + group_delta as warehouse_balance,
      row_number() over (partition by warehouse_id order by anchor_group desc) as rn
    from grouped
  )
  select coalesce(sum(warehouse_balance), 0) from latest where rn = 1;
$$;

create or replace function public.data_check_order_date_groups()
returns table (g_kind text, g_oid uuid, g_alive boolean, g_doc_no bigint, g_product_id uuid, g_dates text, g_right_date date)
language sql
stable
security definer
set search_path = public
as $$
  with ox as (
    select
      substring(t.reference from '^(sales|purchase)_order') as kind,
      substring(t.reference from ':([0-9a-f-]{36})$')::uuid as oid,
      (t.reference like '%\_reversal:%') as is_reversal,
      t.product_id, t.transaction_date
    from public.inventory_transactions t
    where t.tenant_id = (select public.current_tenant_id())
      and t.is_demo = (select public.is_demo_actor())
      and t.reference ~ '^(sales|purchase)_order(_reversal)?:[0-9a-f-]{36}$'
  ),
  od as (
    select 'sales'::text as kind, so.id as oid, so.order_date as d, so.doc_no
    from public.sales_orders so
    where so.tenant_id = (select public.current_tenant_id()) and so.is_demo = (select public.is_demo_actor())
    union all
    select 'purchase'::text, po.id, po.purchase_date, po.doc_no
    from public.purchase_orders po
    where po.tenant_id = (select public.current_tenant_id()) and po.is_demo = (select public.is_demo_actor())
  )
  select
    ox.kind, ox.oid, (od.oid is not null), od.doc_no,
    (array_agg(ox.product_id))[1],
    string_agg(distinct to_char(ox.transaction_date, 'YYYY-MM-DD'), ', ' order by to_char(ox.transaction_date, 'YYYY-MM-DD')),
    coalesce(od.d, min(ox.transaction_date) filter (where not ox.is_reversal), min(ox.transaction_date))
  from ox
  left join od on od.kind = ox.kind and od.oid = ox.oid
  group by ox.kind, ox.oid, od.oid, od.d, od.doc_no
  having count(distinct ox.transaction_date) > 1
      or (od.oid is not null and bool_or(ox.transaction_date <> od.d));
$$;

create or replace function public.fix_order_date_mismatches()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  v_g record;
  v_changed integer := 0;
  v_n integer;
  v_details jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  if not public.is_admin() then
    raise exception '관리자만 실행할 수 있습니다.';
  end if;

  for v_g in select * from public.data_check_order_date_groups() loop
    update public.inventory_transactions t
    set transaction_date = v_g.g_right_date
    where t.tenant_id = v_tenant
      and t.is_demo = v_demo
      and t.transaction_date <> v_g.g_right_date
      and t.reference in (v_g.g_kind || '_order:' || v_g.g_oid, v_g.g_kind || '_order_reversal:' || v_g.g_oid);
    get diagnostics v_n = row_count;
    v_changed := v_changed + v_n;
    v_details := v_details || jsonb_build_object(
      'key', 'order_date', 'ref_id', v_g.g_oid, 'label', v_g.g_kind || ' order',
      'detail', '기록 날짜 ' || v_g.g_dates || ' → ' || to_char(v_g.g_right_date, 'YYYY-MM-DD'), 'rows', v_n
    );
  end loop;

  insert into public.data_check_runs (tenant_id, trigger_kind, run_by, check_count, summary, details, note)
  values (v_tenant, 'fix', auth.uid(), 0, '[]'::jsonb, v_details, '입출고 기록 날짜 ' || v_changed || '건 바로잡음');

  return v_changed;
end;
$$;
