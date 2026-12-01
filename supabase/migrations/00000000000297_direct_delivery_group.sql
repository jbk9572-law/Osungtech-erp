-- 직납(매입+매출 동시등록) 1단계: 짝 표시 + 출처 입고분 기록 + 묶음 삭제 + 데이터 점검 항목.
-- 설계서(직납·원가표) B안. 옛 직납 데이터는 이 마이그레이션이 건드리지 않는다(운영 데이터 — 미리보기·관리자 확인 후 별도 단계).
--
--  1) purchase_orders / sales_orders 에 direct_group_id(없으면 null) — 직납으로 만든 두 전표가 같은 번호를 갖는다.
--  2) create_purchase_and_sale_with_items: 두 전표에 같은 묶음 번호를 달고, 매출 줄에 출처 입고분(source_purchase_item_id)을 기록한다.
--     (출처가 없으면 매출을 수정할 때 가장 오래된 다른 입고분에서 다시 차감되어 짝이 끊기고, 입고 불러오기에 이미 나간 직납 입고분이 남는다.)
--  3) delete_direct_group: 매출 → 매입 순서로 한 번의 DB 작업에서 지운다(매출이 입고분을 쓴 상태에서는 매입을 못 지우는 기존 규칙 때문에 순서가 중요).
--     기존 delete_sale_with_items / delete_purchase_with_items 를 그대로 불러 쓰므로 본인 전표·마감일·소진 검사가 똑같이 적용된다.
--  4) 데이터 점검 18번째 항목(참고): 묶음의 짝 전표가 한쪽만 남은 건.
alter table public.purchase_orders add column if not exists direct_group_id uuid;
alter table public.sales_orders add column if not exists direct_group_id uuid;
create index if not exists purchase_orders_direct_group_idx on public.purchase_orders (direct_group_id) where direct_group_id is not null;
create index if not exists sales_orders_direct_group_idx on public.sales_orders (direct_group_id) where direct_group_id is not null;

create or replace function public.create_purchase_and_sale_with_items(
  p_supplier_id uuid,
  p_customer_id uuid,
  p_warehouse_id uuid,
  p_purchase_date date,
  p_sale_date date,
  p_purchase_memo text,
  p_sale_memo text,
  p_created_by uuid,
  p_purchase_items jsonb,
  p_sale_items jsonb,
  p_payment_method text default null,
  p_delivery_method text default null,
  p_purchase_doc_no bigint default null,
  p_sale_doc_no bigint default null,
  p_sale_delivery_method text default null,
  p_tax_type text default '과세',
  p_evidence_type text default null
)
returns table (purchase_order_id uuid, sale_order_id uuid)
language plpgsql
as $$
declare
  v_purchase_id uuid;
  v_sale_id uuid;
  v_over_product_id uuid;
  v_actor uuid := auth.uid();
  v_sale_item jsonb;
  v_sale_item_id uuid;
  v_need numeric;
  v_take numeric;
  v_lot record;
  v_cost_total numeric;
  v_cost_qty numeric;
  v_group uuid := gen_random_uuid(); -- 직납 묶음 번호: 이 함수가 만든 매입·매출 전표가 같은 번호를 갖는다
  v_source_lot uuid;
  v_lots_used int;
begin
  perform set_config('app.internal_write', 'on', true);
  if v_actor is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;

  with sale_totals as (
    select (item->>'productId')::uuid as product_id,
           sum((item->>'quantity')::numeric) as qty
    from jsonb_array_elements(p_sale_items) as item
    group by (item->>'productId')::uuid
  ),
  purchase_totals as (
    select (item->>'productId')::uuid as product_id,
           sum((item->>'quantity')::numeric) as qty
    from jsonb_array_elements(p_purchase_items) as item
    group by (item->>'productId')::uuid
  )
  select s.product_id into v_over_product_id
  from sale_totals s
  left join purchase_totals p on p.product_id = s.product_id
  where s.qty > coalesce(p.qty, 0)
  limit 1;

  if v_over_product_id is not null then
    raise exception '출고 수량이 매입 수량보다 많은 품목이 있습니다 (product_id: %)', v_over_product_id;
  end if;

  insert into public.purchase_orders
    (supplier_id, warehouse_id, purchase_date, memo, created_by, payment_method, delivery_method, doc_no, tax_type, evidence_type, direct_group_id)
  values (
    p_supplier_id, p_warehouse_id, p_purchase_date, p_purchase_memo, v_actor, p_payment_method, p_delivery_method,
    coalesce(p_purchase_doc_no, nextval('public.purchase_orders_doc_no_seq')), p_tax_type, p_evidence_type, v_group
  )
  returning id into v_purchase_id;

  if jsonb_array_length(p_purchase_items) > 0 then
    insert into public.purchase_order_items (purchase_order_id, product_id, spec, quantity, unit_cost, remark, lot_number, remaining_quantity)
    select
      v_purchase_id,
      (item->>'productId')::uuid,
      nullif(item->>'spec', ''),
      (item->>'quantity')::numeric,
      (item->>'unitCost')::numeric,
      nullif(item->>'remark', ''),
      nullif(item->>'lotNumber', ''),
      (item->>'quantity')::numeric
    from jsonb_array_elements(p_purchase_items) as item;

    insert into public.inventory_transactions
      (product_id, warehouse_id, type, quantity, reference, purchase_order_id, created_by)
    select
      (item->>'productId')::uuid,
      p_warehouse_id,
      'in',
      (item->>'quantity')::numeric,
      'purchase_order:' || v_purchase_id,
      v_purchase_id,
      v_actor
    from jsonb_array_elements(p_purchase_items) as item;
  end if;

  insert into public.sales_orders
    (customer_id, warehouse_id, order_date, memo, created_by, payment_method, delivery_method, doc_no, tax_type, evidence_type, direct_group_id)
  values (
    p_customer_id, p_warehouse_id, p_sale_date, p_sale_memo, v_actor, p_payment_method,
    coalesce(p_sale_delivery_method, p_delivery_method),
    coalesce(p_sale_doc_no, nextval('public.sales_orders_doc_no_seq')), p_tax_type, p_evidence_type, v_group
  )
  returning id into v_sale_id;

  if jsonb_array_length(p_sale_items) > 0 then
    -- 매출 줄마다 방금 만든 이 매입 로트에서 직접 소진한다(FIFO 이력 기록).
    -- 예전에는 매입 품목의 remaining_quantity를 채우지 않아(기본값 0) 이
    -- 기능으로 등록한 매입은 영구히 "이미 소진됨"으로 남아 매출을 지워도
    -- 매입을 삭제/수정할 수 없었고, 매출 쪽엔 소진 기록이 없어 매출을
    -- 지워도 되돌릴 게 없었다.
    for v_sale_item in select * from jsonb_array_elements(p_sale_items) loop
      insert into public.sales_order_items
        (sales_order_id, product_id, spec, quantity, unit_price, unit_cost, remark, lot_number)
      values (
        v_sale_id,
        (v_sale_item->>'productId')::uuid,
        nullif(v_sale_item->>'spec', ''),
        (v_sale_item->>'quantity')::numeric,
        (v_sale_item->>'unitPrice')::numeric,
        0,
        nullif(v_sale_item->>'remark', ''),
        nullif(v_sale_item->>'lotNumber', '')
      )
      returning id into v_sale_item_id;

      v_need := (v_sale_item->>'quantity')::numeric;
      v_cost_total := 0;
      v_cost_qty := 0;
      v_source_lot := null;
      v_lots_used := 0;
      for v_lot in
        select poi.id, poi.remaining_quantity, poi.unit_cost
        from public.purchase_order_items poi
        where poi.purchase_order_id = v_purchase_id
          and poi.product_id = (v_sale_item->>'productId')::uuid
          and poi.remaining_quantity > 0
        order by poi.created_at asc, poi.id asc
        for update of poi
      loop
        exit when v_need <= 0;
        v_take := least(v_need, v_lot.remaining_quantity);
        v_lots_used := v_lots_used + 1;
        if v_lots_used = 1 then v_source_lot := v_lot.id; end if;

        update public.purchase_order_items
        set remaining_quantity = remaining_quantity - v_take
        where id = v_lot.id;

        insert into public.fifo_consumptions
          (purchase_order_item_id, consumed_quantity, consumed_unit_cost, consumed_by_type,
           sales_order_item_id, created_by)
        values (v_lot.id, v_take, v_lot.unit_cost, 'sale', v_sale_item_id, v_actor);

        v_cost_total := v_cost_total + v_take * v_lot.unit_cost;
        v_cost_qty := v_cost_qty + v_take;
        v_need := v_need - v_take;
      end loop;

      -- 출처 입고분 기록 — 이 매출 줄이 입고분 한 줄에서 전부 나간 경우에만 남긴다(입고분 연결 수량 가드는 한 입고분에 줄 전체를 묶는다).
      -- 이 기록이 있어야 매출을 나중에 수정해도 같은 입고분에서 다시 차감되고, 입고 불러오기에 이미 나간 직납 입고분이 남지 않는다.
      -- 입고분 여러 줄에 걸친 줄은 출처를 하나로 못 정해 비워 둔다(묶음 번호는 그대로 남음).
      update public.sales_order_items
      set source_purchase_item_id = case
            when v_lots_used = 1 and v_cost_qty = (v_sale_item->>'quantity')::numeric then v_source_lot
            else null
          end,
          unit_cost = coalesce(
        round(v_cost_total / nullif(v_cost_qty, 0), 2),
        (select pr.cost from public.products pr where pr.id = (v_sale_item->>'productId')::uuid),
        0
      )
      where id = v_sale_item_id;
    end loop;

    insert into public.inventory_transactions
      (product_id, warehouse_id, type, quantity, reference, sales_order_id, created_by)
    select
      (item->>'productId')::uuid,
      p_warehouse_id,
      'out',
      (item->>'quantity')::numeric,
      'sales_order:' || v_sale_id,
      v_sale_id,
      v_actor
    from jsonb_array_elements(p_sale_items) as item;
  end if;

  return query select v_purchase_id, v_sale_id;
end;
$$;

create or replace function public.delete_direct_group(p_group_id uuid, p_deleted_by uuid)
returns void
language plpgsql
as $$
declare
  v_sale uuid;
  v_purchase uuid;
begin
  if auth.uid() is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  select id into v_sale from public.sales_orders where direct_group_id = p_group_id limit 1;
  select id into v_purchase from public.purchase_orders where direct_group_id = p_group_id limit 1;
  if v_sale is null and v_purchase is null then
    raise exception '직납 묶음을 찾을 수 없습니다.';
  end if;
  -- 매출을 먼저(입고분에서 쓴 수량을 되돌려야 매입을 지울 수 있다), 매입을 나중에. 어느 한쪽이 실패하면 둘 다 그대로다(한 트랜잭션).
  if v_sale is not null then
    perform public.delete_sale_with_items(v_sale, p_deleted_by);
  end if;
  if v_purchase is not null then
    perform public.delete_purchase_with_items(v_purchase, p_deleted_by);
  end if;
end;
$$;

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

  -- 3) 전표 ↔ 입출고 기록 짝: 입출고 기록이 있는데 수량이 다르거나, 삭제된 전표에 기록이 남은 경우는 오류.
  --    예전 방식으로 쌓인 기록(reference 표시 없이 전표 id 로만 연결)도 같은 전표의 기록으로 센다.
  --    기록이 아예 없는 전표(직납·재고를 안 쓰는 전표일 수 있음)는 오류가 아니라 15번 아래의 '참고'(order_no_tx)로 따로 본다.
  return query
  with ox as (
    select
      coalesce(
        substring(t.reference from '^(sales|purchase)_order'),
        case when t.sales_order_id is not null then 'sales' when t.purchase_order_id is not null then 'purchase' end
      ) as kind,
      coalesce(
        substring(t.reference from ':([0-9a-f-]{36})$')::uuid,
        t.sales_order_id, t.purchase_order_id
      ) as oid,
      t.product_id,
      sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end) as net
    from public.inventory_transactions t
    where t.tenant_id = v_tenant and t.is_demo = v_demo
      and (t.reference ~ '^(sales|purchase)_order(_reversal)?:[0-9a-f-]{36}$' or t.sales_order_id is not null or t.purchase_order_id is not null)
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
  ),
  has_tx as (select distinct kind, oid from ox)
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
       else '전표 수량과 입출고 기록 합계가 다릅니다'
     end)::text
  from ox o
  full join ex e on e.kind = o.kind and e.oid = o.oid and e.pid = o.product_id
  where coalesce(o.net, 0) <> coalesce(e.q, 0)
    -- 전표에 기록이 하나도 없으면(전표 쪽만 있으면) 여기서는 제외 — '참고'로 따로 센다.
    and (o.oid is not null or exists (select 1 from has_tx h where h.kind = e.kind and h.oid = e.oid));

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
  having poi.remaining_quantity <> poi.quantity - coalesce(sum(fc.consumed_quantity), 0)
     -- 남은 수량 0 + 쓴 기록 0 (원가 층이 비어 있는 입고분)은 오류가 아니라 아래 '참고'(fifo_layer_empty)로 따로 본다
     and not (poi.remaining_quantity = 0 and coalesce(sum(fc.consumed_quantity), 0) = 0);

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

  -- 16) 수기 재고조정·실사·모조지 자동반영(전표에 직접 딸리지 않는 조정 기록)이 오늘 이후 날짜 — 이런 기록은 입력한 날짜로만 생기며 "예정"이 될 수 없다.
  --     미래 날짜가 있으면 "예정 입고/출고" 표시와 재고 합계가 어긋나므로 오류로 본다.
  return query
  select 'future_adjustment'::text, 'error'::text, t.product_id, t.warehouse_id, t.id,
    trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, '')),
    null::numeric, t.quantity,
    ('조정 기록의 날짜가 오늘 이후입니다 (' || to_char(t.transaction_date, 'YYYY-MM-DD') || ')')::text
  from public.inventory_transactions t
  join public.products p on p.id = t.product_id
  where t.tenant_id = v_tenant and t.is_demo = v_demo
    and t.type = 'adjustment'
    and t.transaction_date > v_today_kst
    and (t.reference is null or t.reference !~ '^((sales_order|purchase_order|stock_transfer|stock_loan)(_reversal|_cancel)?:|work_order|process_step)');

  -- 17) (참고) 기록이 하나도 없는 전표 — 직납처럼 재고를 거치지 않는 전표이거나, 재고를 안 쓰는 회사의 전표이면 정상이다. 아니라면 입출고 기록이 빠진 것이다.
  --     (기록이 있는 전표 id 를 한 번만 모아 두고 비교한다 — 전표마다 기록 표를 다시 훑으면 느려져 시간 제한에 걸린다)
  return query
  with linked as (
    select distinct coalesce(substring(t.reference from ':([0-9a-f-]{36})$')::uuid, t.sales_order_id, t.purchase_order_id) as oid
    from public.inventory_transactions t
    where t.tenant_id = v_tenant and t.is_demo = v_demo
      and (t.reference ~ '^(sales|purchase)_order(_reversal)?:[0-9a-f-]{36}$' or t.sales_order_id is not null or t.purchase_order_id is not null)
  )
  select 'order_no_tx'::text, 'info'::text, null::uuid, null::uuid, x.oid, x.lbl, null::numeric, null::numeric,
    '이 전표에는 입출고 기록이 없습니다 (직납·재고를 안 쓰는 전표라면 정상)'::text
  from (
    select so.id as oid, ('매출 #' || coalesce(so.doc_no::text, '?')) as lbl
    from public.sales_orders so
    where so.tenant_id = v_tenant and so.is_demo = v_demo
      and exists (select 1 from public.sales_order_items i where i.sales_order_id = so.id and i.product_id is not null)
      and not exists (select 1 from linked l where l.oid = so.id)
    union all
    select po.id, ('매입 #' || coalesce(po.doc_no::text, '?'))
    from public.purchase_orders po
    where po.tenant_id = v_tenant and po.is_demo = v_demo
      and exists (select 1 from public.purchase_order_items i where i.purchase_order_id = po.id and i.product_id is not null)
      and not exists (select 1 from linked l where l.oid = po.id)
  ) x;

  -- 18) (참고) 원가 층이 비어 있는 입고분 — 남은 수량 0, 출고에 쓴 기록 0. 직납(입고 즉시 출고)·이관 등으로 남은 수량이 0으로 들어온 입고분일 수 있다.
  --     나중에 단가를 넣으려고 이 전표를 수정하면 "이미 소진됨"으로 막힐 수 있으므로 알려 둔다(원가를 안 쓰는 회사는 무시해도 된다).
  return query
  select 'fifo_layer_empty'::text, 'info'::text, poi.product_id, null::uuid, poi.id,
    '매입 #' || coalesce(po.doc_no::text, '?') || ' ' || trim(coalesce(p.sku, '') || ' ' || coalesce(p.name, poi.custom_name, '')),
    poi.quantity, poi.remaining_quantity,
    '남은 수량이 0이고 출고에 쓴 기록도 없습니다 (직납·이관분이면 정상, 단가를 나중에 넣으려면 수정이 막힐 수 있음)'::text
  from public.purchase_order_items poi
  join public.purchase_orders po on po.id = poi.purchase_order_id
  left join public.products p on p.id = poi.product_id
  where poi.tenant_id = v_tenant and poi.is_demo = v_demo
    and poi.product_id is not null and poi.quantity > 0
    and poi.remaining_quantity = 0
    and not exists (select 1 from public.fifo_consumptions fc where fc.purchase_order_item_id = poi.id);

  -- 18번째 항목(참고) 직납 묶음의 짝 전표가 한쪽만 남은 건 — 직납(매입+매출 동시등록)으로 만든 두 전표 중 하나만 지운 경우.
  --     일부러 "이것만 삭제"를 고른 것이면 정상이다. 아니라면 짝 전표를 같이 지워야 재고·원가가 맞는다.
  return query
  select 'direct_group_orphan'::text, 'info'::text, null::uuid, null::uuid, x.oid, x.lbl, null::numeric, null::numeric,
    '직납 묶음의 짝 전표가 없습니다 (한쪽만 지운 경우 — 일부러 그랬다면 정상)'::text
  from (
    select so.id as oid, ('매출 #' || coalesce(so.doc_no::text, '?')) as lbl
    from public.sales_orders so
    where so.tenant_id = v_tenant and so.is_demo = v_demo and so.direct_group_id is not null
      and not exists (select 1 from public.purchase_orders po where po.direct_group_id = so.direct_group_id and po.tenant_id = v_tenant)
    union all
    select po.id, ('매입 #' || coalesce(po.doc_no::text, '?'))
    from public.purchase_orders po
    where po.tenant_id = v_tenant and po.is_demo = v_demo and po.direct_group_id is not null
      and not exists (select 1 from public.sales_orders so where so.direct_group_id = po.direct_group_id and so.tenant_id = v_tenant)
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
    'future_adjustment', (select count(*) from public.inventory_transactions where tenant_id = v_tenant and is_demo = v_demo and type = 'adjustment'),
    'order_no_tx', (select (select count(*) from public.sales_orders where tenant_id = v_tenant and is_demo = v_demo) + (select count(*) from public.purchase_orders where tenant_id = v_tenant and is_demo = v_demo)),
    'fifo_layer_empty', (select count(*) from public.purchase_order_items where tenant_id = v_tenant and is_demo = v_demo),
    'direct_group_orphan', (select (select count(*) from public.sales_orders where tenant_id = v_tenant and is_demo = v_demo and direct_group_id is not null) + (select count(*) from public.purchase_orders where tenant_id = v_tenant and is_demo = v_demo and direct_group_id is not null)),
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
    (14, 'item_quantity', 'info', '수량이 0 이하인 품목 줄'),
    (15, 'future_adjustment', 'error', '수기 조정·실사 기록이 오늘 이후 날짜가 아님'),
    (16, 'order_no_tx', 'info', '입출고 기록이 하나도 없는 전표 (직납·재고 미사용 전표)'),
    (17, 'fifo_layer_empty', 'info', '원가 층이 비어 있는 입고분 (남은 수량 0 · 쓴 기록 0)'),
    (18, 'direct_group_orphan', 'info', '직납 묶음의 짝 전표가 한쪽만 남음 (한쪽만 지운 경우)')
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
