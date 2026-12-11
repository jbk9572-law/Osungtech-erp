-- 직납 묶음 매입 수정에도 "매입 수량 ≥ 매출 수량 · 매입일 ≤ 매출일 · 같은 창고" 규칙 적용(무작위 탐색에서 발견: 짝 매출이 다른 입고분에서 소진되면 매입이 자유롭게 수정돼 D2·D3 가 깨짐).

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

  -- 직납 묶음 매입은 짝 매출과 모순되지 않는 범위에서만 고친다(매입 수량 ≥ 매출 수량, 매입일 ≤ 매출일, 같은 창고) — 매출 수정 쪽 규칙(325)의 반대편.
  -- 짝 매출이 다른 입고분에서 소진돼 이 매입이 "안 쓰인 상태"여도 이 규칙은 그대로 지킨다(무작위 탐색에서 발견한 구멍).
  select so.id, so.order_date, so.warehouse_id into v_mate_sale, v_mate_sale_date, v_mate_sale_wh
  from public.purchase_orders po
  join public.sales_orders so on so.direct_group_id = po.direct_group_id and not so.is_return
  where po.id = p_id and po.direct_group_id is not null
  limit 1
  for update of so;
  if v_mate_sale is not null then
    if p_warehouse_id is distinct from v_mate_sale_wh then
      raise exception '직납 묶음 매입의 창고는 짝 매출과 같아야 합니다. 창고를 바꾸려면 [묶음 수정]을 이용해 주세요.';
    end if;
    if p_purchase_date > v_mate_sale_date then
      raise exception '직납 묶음 매입일은 짝 매출일(%)보다 늦을 수 없습니다.', to_char(v_mate_sale_date, 'YYYY-MM-DD');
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
      raise exception '직납 묶음 매입 수량은 짝 매출의 출고 수량보다 적게 줄일 수 없습니다. 매출을 먼저 줄이거나 [묶음 수정]을 이용해 주세요.';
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
      raise exception '이 매입은 매출과 묶인 직납 전표이고 이미 출고돼 품목·수량·단가·날짜는 바꿀 수 없습니다 — 상세 화면의 [묶음 수정]을 이용해 주세요. (공급처·결제·적요 등은 그대로 수정할 수 있습니다)';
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
