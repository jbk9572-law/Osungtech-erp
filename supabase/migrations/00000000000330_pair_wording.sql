-- 사용자에게 보이는 안내 문구에서 "직납"을 "매입·매출 묶음"으로 정리(입고 후 며칠 뒤 출고도 같은 기능이라 "직납"이 오해를 낳는다). 동작은 그대로, 문구만 바꾼다.

create or replace function public.update_sale_with_items(
  p_id uuid,
  p_customer_id uuid,
  p_warehouse_id uuid,
  p_order_date date,
  p_memo text,
  p_updated_by uuid,
  p_items jsonb,
  p_payment_method text default null,
  p_delivery_method text default null,
  p_doc_no bigint default null,
  p_is_return boolean default null,
  p_return_reason text default null,
  p_is_carryover boolean default null,
  p_tax_type text default null,
  p_evidence_type text default null,
  p_is_sample boolean default null
)
returns uuid
language plpgsql
as $$
declare
  v_old_warehouse_id uuid;
  v_owner uuid;
  v_old_is_return boolean;
  v_new_is_return boolean;
  v_old_is_carryover boolean;
  v_old_tax_type text;
  v_old_is_sample boolean;
  v_old_order_date date;
  v_closing_date date;
  v_actor uuid := auth.uid();
  v_old_item record;
  v_item jsonb;
  v_product_id uuid;
  v_parent_product_id uuid;
  v_quantity numeric;
  v_item_id uuid;
  v_unit_cost numeric;
  v_source_id uuid;
  v_mate_id uuid;
  v_mate_wh uuid;
  v_mate_date date;
begin
  if v_actor is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;

  select warehouse_id, created_by, is_return, is_carryover, tax_type, is_sample, order_date
    into v_old_warehouse_id, v_owner, v_old_is_return, v_old_is_carryover, v_old_tax_type, v_old_is_sample, v_old_order_date
  from public.sales_orders where id = p_id for update;
  if v_old_warehouse_id is null then
    raise exception '매출 거래를 찾을 수 없습니다.';
  end if;
  if v_owner is distinct from v_actor and not public.is_admin() then
    raise exception '본인이 등록한 매출만 수정할 수 있습니다.';
  end if;

  if not public.is_admin() then
    select closing_date into v_closing_date from public.tenants where id = public.current_tenant_id();
    if v_closing_date is not null and v_old_order_date <= v_closing_date then
      raise exception '마감일(%) 이전 거래는 관리자만 수정할 수 있습니다.', to_char(v_closing_date, 'YYYY-MM-DD');
    end if;
  end if;

  v_new_is_return := coalesce(p_is_return, v_old_is_return);

  -- 매입·매출 묶음 매출은 짝 매입의 품목·창고·수량 범위 안에서만 고친다(단가·출고처·결제·적요는 자유).
  -- 품목이나 수량을 크게 바꾸려면 "묶음 수정"(replace_direct_group)을 쓴다 — 그래야 매입과 매출이 서로 모순되지 않는다.
  -- 매입·매출 묶음 매출을 반품으로 바꾸면 범위 검사가 통째로 건너뛰어지고 짝 매입의 출고 기록이 풀려 묶음 정의가 깨진다 — 먼저 [묶음 해제]를 하게 한다.
  if v_new_is_return and not v_old_is_return
     and exists (select 1 from public.sales_orders where id = p_id and direct_group_id is not null) then
    raise exception '매입·매출 묶음 매출은 반품으로 바꿀 수 없습니다 — 먼저 [묶음 해제]를 한 뒤 바꿔 주세요.';
  end if;

  if not v_new_is_return then
    select po.id, po.warehouse_id, po.purchase_date into v_mate_id, v_mate_wh, v_mate_date
    from public.sales_orders so
    join public.purchase_orders po on po.direct_group_id = so.direct_group_id
    where so.id = p_id and so.direct_group_id is not null
    limit 1
    for update of po; -- 짝 매입이 동시에 지워지거나 바뀌는 사이에 검사하지 않도록 잠근다
    if v_mate_id is not null then
      if p_warehouse_id is distinct from v_mate_wh then
        raise exception '매입·매출 묶음 매출의 창고는 짝 매입과 같아야 합니다. 창고를 바꾸려면 묶음 수정을 이용해 주세요.';
      end if;
      if p_order_date < v_mate_date then
        raise exception '매입·매출 묶음 매출의 날짜는 짝 매입일(%)보다 앞설 수 없습니다.', to_char(v_mate_date, 'YYYY-MM-DD');
      end if;
      if exists (
        select 1
        from (
          select coalesce(pr.parent_product_id, nullif(i->>'productId', '')::uuid) as pid, sum((i->>'quantity')::numeric) as q
          from jsonb_array_elements(p_items) as i
          left join public.products pr on pr.id = nullif(i->>'productId', '')::uuid
          group by 1
        ) s
        left join (
          select product_id as pid, sum(quantity) as q from public.purchase_order_items where purchase_order_id = v_mate_id group by 1
        ) pq on pq.pid = s.pid
        where s.pid is null or s.q > coalesce(pq.q, 0)
      ) then
        raise exception '매입·매출 묶음 매출은 짝 매입에 있는 품목의, 매입 수량 이하로만 수정할 수 있습니다. 품목·수량을 바꾸려면 묶음 수정을 이용해 주세요.';
      end if;
    end if;
  end if;

  update public.sales_orders
  set customer_id = p_customer_id, warehouse_id = p_warehouse_id, order_date = p_order_date, memo = p_memo,
      payment_method = p_payment_method, delivery_method = p_delivery_method, doc_no = coalesce(p_doc_no, doc_no),
      is_return = v_new_is_return,
      return_reason = case when v_new_is_return then coalesce(p_return_reason, return_reason) else null end,
      is_carryover = coalesce(p_is_carryover, v_old_is_carryover), tax_type = coalesce(p_tax_type, v_old_tax_type),
      evidence_type = p_evidence_type, is_sample = coalesce(p_is_sample, v_old_is_sample)
  where id = p_id;

  insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, created_by, transaction_date)
  select coalesce(p.parent_product_id, i.product_id), v_old_warehouse_id, 'adjustment',
    case when v_old_is_return then -i.quantity else i.quantity end,
    'sales_order_reversal:' || p_id, v_actor, p_order_date
  from public.sales_order_items i
  left join public.products p on p.id = i.product_id
  where i.sales_order_id = p_id and i.product_id is not null;

  if not v_old_is_return then
    for v_old_item in select id from public.sales_order_items where sales_order_id = p_id loop
      perform public.release_fifo_consumption(v_old_item.id);
    end loop;
  end if;

  delete from public.sales_order_items where sales_order_id = p_id;

  if jsonb_array_length(p_items) > 0 then
    for v_item in select * from jsonb_array_elements(p_items) loop
      v_product_id := nullif(v_item->>'productId', '')::uuid;
      v_quantity := (v_item->>'quantity')::numeric;

      v_parent_product_id := null;
      v_source_id := null;
      if v_product_id is not null then
        v_parent_product_id := coalesce(
          (select parent_product_id from public.products where id = v_product_id), v_product_id);
        if not v_new_is_return then
          select poi.id into v_source_id
          from public.purchase_order_items poi
          where poi.id = nullif(v_item->>'sourcePurchaseItemId', '')::uuid
            and poi.product_id = v_parent_product_id;
        end if;
      end if;

      insert into public.sales_order_items
        (sales_order_id, product_id, custom_name, spec, quantity, unit_price, unit_cost, remark, lot_number, source_purchase_item_id)
      values (
        p_id, v_product_id, nullif(v_item->>'customName', ''), nullif(v_item->>'spec', ''),
        v_quantity, (v_item->>'unitPrice')::numeric,
        coalesce((select p.cost from public.products p where p.id = v_product_id), 0),
        nullif(v_item->>'remark', ''), nullif(v_item->>'lotNumber', ''), v_source_id
      )
      returning id into v_item_id;

      if v_product_id is not null then
        if v_new_is_return then
          insert into public.inventory_transactions
            (product_id, warehouse_id, type, quantity, reference, sales_order_id, created_by)
          values (v_parent_product_id, p_warehouse_id, 'in', v_quantity, 'sales_order:' || p_id, p_id, v_actor);
        else
          v_unit_cost := public.consume_fifo_layers(v_parent_product_id, v_quantity, 'sale', v_item_id, null, null, null, v_actor);
          update public.sales_order_items set unit_cost = v_unit_cost where id = v_item_id;

          insert into public.inventory_transactions
            (product_id, warehouse_id, type, quantity, reference, sales_order_id, created_by)
          values (v_parent_product_id, p_warehouse_id, 'out', v_quantity, 'sales_order:' || p_id, p_id, v_actor);
        end if;
      end if;
    end loop;
  end if;

  return p_id;
end;
$$;

create or replace function public.update_purchase_with_items(
  p_id uuid,
  p_supplier_id uuid,
  p_warehouse_id uuid,
  p_purchase_date date,
  p_memo text,
  p_updated_by uuid,
  p_items jsonb,
  p_payment_method text default null,
  p_delivery_method text default null,
  p_doc_no bigint default null,
  p_is_carryover boolean default null,
  p_tax_type text default null,
  p_evidence_type text default null
)
returns uuid
language plpgsql
as $$
declare
  v_old_warehouse_id uuid;
  v_owner uuid;
  v_old_is_carryover boolean;
  v_old_tax_type text;
  v_old_purchase_date date;
  v_closing_date date;
  v_actor uuid := auth.uid();
  v_mate_sale uuid;
  v_mate_sale_date date;
  v_mate_sale_wh uuid;
begin
  if v_actor is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;

  select warehouse_id, created_by, is_carryover, tax_type, purchase_date
    into v_old_warehouse_id, v_owner, v_old_is_carryover, v_old_tax_type, v_old_purchase_date
  from public.purchase_orders where id = p_id for update;
  if v_old_warehouse_id is null then
    raise exception '매입 거래를 찾을 수 없습니다.';
  end if;

  -- 이 매입에 달린 입고 품목 행도 먼저 잠근다 — 동시에 출고가 이 입고분을 소진하면 아래 \"소진 여부\" 확인과 삭제 사이에 끼어들어
  -- DB 내부 제약 오류가 그대로 보였다. 잠그면 먼저 끝난 쪽이 이기고 다른 쪽은 친절한 안내 문구로 끝난다.
  perform 1 from public.purchase_order_items where purchase_order_id = p_id for update;
  if v_owner is distinct from v_actor and not public.is_admin() then
    raise exception '본인이 등록한 매입만 수정할 수 있습니다.';
  end if;

  if not public.is_admin() then
    select closing_date into v_closing_date from public.tenants where id = public.current_tenant_id();
    if v_closing_date is not null and v_old_purchase_date <= v_closing_date then
      raise exception '마감일(%) 이전 거래는 관리자만 수정할 수 있습니다.', to_char(v_closing_date, 'YYYY-MM-DD');
    end if;
  end if;

  -- 매입·매출 묶음 매입은 짝 매출과 모순되지 않는 범위에서만 고친다(매입 수량 ≥ 매출 수량, 매입일 ≤ 매출일, 같은 창고) — 매출 수정 쪽 규칙(325)의 반대편.
  -- 짝 매출이 다른 입고분에서 소진돼 이 매입이 "안 쓰인 상태"여도 이 규칙은 그대로 지킨다(무작위 탐색에서 발견한 구멍).
  select so.id, so.order_date, so.warehouse_id into v_mate_sale, v_mate_sale_date, v_mate_sale_wh
  from public.purchase_orders po
  join public.sales_orders so on so.direct_group_id = po.direct_group_id and not so.is_return
  where po.id = p_id and po.direct_group_id is not null
  limit 1
  for update of so;
  if v_mate_sale is not null then
    if p_warehouse_id is distinct from v_mate_sale_wh then
      raise exception '매입·매출 묶음 매입의 창고는 짝 매출과 같아야 합니다. 창고를 바꾸려면 [묶음 수정]을 이용해 주세요.';
    end if;
    if p_purchase_date > v_mate_sale_date then
      raise exception '매입·매출 묶음 매입일은 짝 매출일(%)보다 늦을 수 없습니다.', to_char(v_mate_sale_date, 'YYYY-MM-DD');
    end if;
    if exists (
      select 1
      from (
        select coalesce(pr.parent_product_id, si.product_id) as pid, sum(si.quantity) as q
        from public.sales_order_items si
        left join public.products pr on pr.id = si.product_id
        where si.sales_order_id = v_mate_sale and si.product_id is not null
        group by 1
      ) s
      left join (
        select nullif(i->>'productId', '')::uuid as pid, sum((i->>'quantity')::numeric) as q
        from jsonb_array_elements(p_items) as i group by 1
      ) pq on pq.pid = s.pid
      where coalesce(pq.q, 0) < s.q
    ) then
      raise exception '매입·매출 묶음 매입 수량은 짝 매출의 출고 수량보다 적게 줄일 수 없습니다. 매출을 먼저 줄이거나 [묶음 수정]을 이용해 주세요.';
    end if;
  end if;

  if exists (
    select 1 from public.purchase_order_items poi
    where poi.purchase_order_id = p_id and poi.remaining_quantity < poi.quantity
      and exists (select 1 from public.fifo_consumptions fc where fc.purchase_order_item_id = poi.id)
  ) then
    -- 이미 출고에 쓰인 입고분이 있어도, 품목·수량·단가·창고·날짜가 그대로이면 머리글(공급처·결제·적요·증빙 등)만 고칠 수 있다.
    -- 재고·원가 계산에 영향이 없는 수정이라 막을 이유가 없다(잘못 적은 공급처·적요를 고치려고 매출을 지웠다 다시 만드는 일을 없앤다).
    if p_warehouse_id is not distinct from v_old_warehouse_id
       and p_purchase_date = v_old_purchase_date
       and (select count(*) from public.purchase_order_items where purchase_order_id = p_id) = jsonb_array_length(p_items)
       and not exists (
         (select product_id, custom_name, spec, quantity, unit_cost, remark, lot_number
            from public.purchase_order_items where purchase_order_id = p_id
          except all
          select nullif(i->>'productId', '')::uuid, nullif(i->>'customName', ''), nullif(i->>'spec', ''),
                 (i->>'quantity')::numeric, (i->>'unitCost')::numeric, nullif(i->>'remark', ''), nullif(i->>'lotNumber', '')
            from jsonb_array_elements(p_items) as i)
         union all
         (select nullif(i->>'productId', '')::uuid, nullif(i->>'customName', ''), nullif(i->>'spec', ''),
                 (i->>'quantity')::numeric, (i->>'unitCost')::numeric, nullif(i->>'remark', ''), nullif(i->>'lotNumber', '')
            from jsonb_array_elements(p_items) as i
          except all
          select product_id, custom_name, spec, quantity, unit_cost, remark, lot_number
            from public.purchase_order_items where purchase_order_id = p_id)
       )
    then
      update public.purchase_orders
      set supplier_id = p_supplier_id, memo = p_memo, payment_method = p_payment_method, delivery_method = p_delivery_method,
          doc_no = coalesce(p_doc_no, doc_no), is_carryover = coalesce(p_is_carryover, v_old_is_carryover),
          tax_type = coalesce(p_tax_type, v_old_tax_type), evidence_type = p_evidence_type
      where id = p_id;
      return p_id;
    end if;
    if exists (select 1 from public.purchase_orders where id = p_id and direct_group_id is not null) then
      raise exception '이 매입은 매출과 묶인 전표이고 이미 출고돼 품목·수량·단가·날짜는 바꿀 수 없습니다 — 상세 화면의 [묶음 수정]을 이용해 주세요. (공급처·결제·적요 등은 그대로 수정할 수 있습니다)';
    end if;
    raise exception '이미 매출/로스 처리로 일부 소진된 매입 품목이 있어 이 전표는 수정할 수 없습니다 — 먼저 해당 매출을 취소하거나, 부족분은 새 매입 전표로 등록해주세요.';
  end if;

  update public.purchase_orders
  set supplier_id = p_supplier_id, warehouse_id = p_warehouse_id, purchase_date = p_purchase_date, memo = p_memo,
      payment_method = p_payment_method, delivery_method = p_delivery_method, doc_no = coalesce(p_doc_no, doc_no),
      is_carryover = coalesce(p_is_carryover, v_old_is_carryover), tax_type = coalesce(p_tax_type, v_old_tax_type),
      evidence_type = p_evidence_type
  where id = p_id;

  insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, created_by, transaction_date)
  select product_id, v_old_warehouse_id, 'adjustment', -quantity, 'purchase_order_reversal:' || p_id, v_actor, p_purchase_date
  from public.purchase_order_items where purchase_order_id = p_id and product_id is not null;

  delete from public.purchase_order_items where purchase_order_id = p_id;

  if jsonb_array_length(p_items) > 0 then
    insert into public.purchase_order_items
      (purchase_order_id, product_id, custom_name, spec, quantity, unit_cost, remark, lot_number, remaining_quantity)
    select
      p_id, nullif(item->>'productId', '')::uuid, nullif(item->>'customName', ''),
      nullif(item->>'spec', ''), (item->>'quantity')::numeric, (item->>'unitCost')::numeric,
      nullif(item->>'remark', ''), nullif(item->>'lotNumber', ''), (item->>'quantity')::numeric
    from jsonb_array_elements(p_items) as item;

    insert into public.inventory_transactions (product_id, warehouse_id, type, quantity, reference, purchase_order_id, created_by)
    select
      (item->>'productId')::uuid, p_warehouse_id, 'in', (item->>'quantity')::numeric,
      'purchase_order:' || p_id, p_id, v_actor
    from jsonb_array_elements(p_items) as item
    where nullif(item->>'productId', '') is not null;
  end if;

  return p_id;
end;
$$;

create or replace function public.unlink_direct_group(p_group_id uuid)
returns void
language plpgsql
as $$
declare
  v_actor uuid := auth.uid();
  v_closing date;
begin
  if v_actor is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  if not exists (select 1 from public.sales_orders where direct_group_id = p_group_id)
     and not exists (select 1 from public.purchase_orders where direct_group_id = p_group_id) then
    raise exception '매입·매출 묶음을 찾을 수 없습니다. 이미 해제됐거나 삭제됐을 수 있습니다.';
  end if;
  if not public.is_admin() then
    if exists (select 1 from public.sales_orders where direct_group_id = p_group_id and created_by is distinct from v_actor)
       or exists (select 1 from public.purchase_orders where direct_group_id = p_group_id and created_by is distinct from v_actor) then
      raise exception '본인이 등록한 매입·매출 묶음만 해제할 수 있습니다.';
    end if;
    select closing_date into v_closing from public.tenants where id = public.current_tenant_id();
    if v_closing is not null and (
      exists (select 1 from public.sales_orders where direct_group_id = p_group_id and order_date <= v_closing)
      or exists (select 1 from public.purchase_orders where direct_group_id = p_group_id and purchase_date <= v_closing)
    ) then
      raise exception '마감일(%) 이전 거래는 관리자만 해제할 수 있습니다.', to_char(v_closing, 'YYYY-MM-DD');
    end if;
  end if;
  perform 1 from public.sales_orders where direct_group_id = p_group_id for update;
  perform 1 from public.purchase_orders where direct_group_id = p_group_id for update;
  update public.sales_orders set direct_group_id = null where direct_group_id = p_group_id;
  update public.purchase_orders set direct_group_id = null where direct_group_id = p_group_id;
end;
$$;

create or replace function public.replace_direct_group(
  p_group_id uuid,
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
  v_old_purchase_doc bigint;
  v_old_sale_doc bigint;
  v_closing date;
  v_old_purchase_owner uuid;
  v_old_sale_owner uuid;
  v_new record;
begin
  if auth.uid() is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  select doc_no, created_by into v_old_purchase_doc, v_old_purchase_owner from public.purchase_orders where direct_group_id = p_group_id limit 1;
  select doc_no, created_by into v_old_sale_doc, v_old_sale_owner from public.sales_orders where direct_group_id = p_group_id limit 1;
  if v_old_purchase_doc is null and v_old_sale_doc is null then
    raise exception '매입·매출 묶음을 찾을 수 없습니다. 이미 삭제됐거나 해제됐을 수 있습니다.';
  end if;
  -- 지우는 쪽(옛 전표)의 마감일 검사는 삭제 함수가 하지만, 새로 만드는 전표의 날짜가 마감일 이전이면 일반 사용자가 마감 구간으로 옮겨 놓을 수 있다 — 여기서도 막는다.
  if not public.is_admin() then
    select closing_date into v_closing from public.tenants where id = public.current_tenant_id();
    if v_closing is not null and (p_purchase_date <= v_closing or p_sale_date <= v_closing) then
      raise exception '마감일(%) 이전 날짜로는 관리자만 등록·수정할 수 있습니다.', to_char(v_closing, 'YYYY-MM-DD');
    end if;
  end if;
  perform public.delete_direct_group(p_group_id, p_created_by);
  select * into v_new from public.create_purchase_and_sale_with_items(
    p_supplier_id => p_supplier_id, p_customer_id => p_customer_id, p_warehouse_id => p_warehouse_id,
    p_purchase_date => p_purchase_date, p_sale_date => p_sale_date,
    p_purchase_memo => p_purchase_memo, p_sale_memo => p_sale_memo, p_created_by => p_created_by,
    p_purchase_items => p_purchase_items, p_sale_items => p_sale_items,
    p_payment_method => p_payment_method, p_delivery_method => p_delivery_method,
    p_purchase_doc_no => coalesce(p_purchase_doc_no, v_old_purchase_doc),
    p_sale_doc_no => coalesce(p_sale_doc_no, v_old_sale_doc),
    p_sale_delivery_method => p_sale_delivery_method, p_tax_type => p_tax_type, p_evidence_type => p_evidence_type);
  -- 관리자가 남의 묶음을 교체해도 "등록자"는 원래 사람으로 유지한다(관리자가 소유자로 바뀌면 원래 담당자가 자기 전표를 못 고치게 된다).
  if v_old_purchase_owner is not null then
    update public.purchase_orders set created_by = v_old_purchase_owner where id = v_new.purchase_order_id;
  end if;
  if v_old_sale_owner is not null then
    update public.sales_orders set created_by = v_old_sale_owner where id = v_new.sale_order_id;
  end if;
  return query select v_new.purchase_order_id, v_new.sale_order_id;
end;
$$;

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
  v_group uuid := gen_random_uuid(); -- 매입·매출 묶음 번호: 이 함수가 만든 매입·매출 전표가 같은 번호를 갖는다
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

  -- 매출일이 매입일보다 앞서면 "사기 전에 판" 기록이 된다 — 수정 때 이미 막는 규칙(325)과 등록 때도 같게 맞춘다(무작위 탐색에서 발견한 불일치).
  if p_sale_date is not null and p_purchase_date is not null and p_sale_date < p_purchase_date then
    raise exception '매출일(%)이 매입일(%)보다 앞설 수 없습니다. 날짜를 확인해 주세요.', to_char(p_sale_date, 'YYYY-MM-DD'), to_char(p_purchase_date, 'YYYY-MM-DD');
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
