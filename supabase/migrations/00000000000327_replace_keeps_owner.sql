-- 직납 묶음 수정(replace_direct_group): 관리자가 남의 묶음을 교체해도 두 전표의 등록자(created_by)를 원래 사람으로 유지한다. (마이그레이션 326 후속)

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
    raise exception '직납 묶음을 찾을 수 없습니다. 이미 삭제됐거나 해제됐을 수 있습니다.';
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
