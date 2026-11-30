-- 292: 미리 입력한 전표가 날짜가 됐을 때 사람이 "실제 날짜가 맞는지" 확인하는 전용 함수.
--   · 맞으면 확인 기록만 남긴다(재고·금액 변화 없음).
--   · 실제 날짜가 다르면 그 전표의 날짜만 바꾼다(수량·금액·품목은 건드리지 못한다). 재고 기록(수불부) 날짜는 기존 연쇄 트리거(205/290)가 같이 옮긴다.
-- 날짜 변경은 아래 조건을 모두 통과할 때만 된다 — 하나라도 어긋나면 아무것도 바뀌지 않고 이유를 알려 준다:
--   본인이 쓴 전표(또는 관리자) · "확인 대상"(입력한 날보다 전표 날짜가 뒤였고 그 날짜가 오늘 이전) · 아직 확인 안 한 전표 ·
--   화면이 본 날짜 그대로(그 사이 다른 사람이 바꾸지 않음) · 오늘 이후로는 불가 · 원래 날짜 앞뒤 45일 이내 · 같은 달 안에서만 ·
--   (일반 사용자는) 마감일 이후 · 세금계산서 발행/수취된 전표 불가 · 매입은 이미 선입선출로 소진되면 불가 ·
--   같은 거래처의 다른 전표를 날짜 순서에서 넘어서면 불가(수금·지급 정산이 날짜 순서로 계산되므로 순서가 바뀌면 연체 일수가 달라진다).
-- security definer 라서 RLS 가 적용되지 않는다 — 회사(tenant)·데모(is_demo) 조건을 함수 안에서 직접 건다.
alter table public.future_order_checks add column if not exists previous_date date;
alter table public.future_order_checks add column if not exists actual_date date;

create or replace function public.confirm_future_order(
  p_kind text,
  p_id uuid,
  p_actual_date date default null,
  p_expected_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_old date;
  v_created date;
  v_owner uuid;
  v_party uuid;
  v_closing date;
  v_warn text[] := '{}';
begin
  if v_actor is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  if p_kind is null or p_kind not in ('sale', 'purchase') or p_id is null then
    raise exception '잘못된 요청입니다.';
  end if;

  if p_kind = 'sale' then
    select order_date, (created_at at time zone 'Asia/Seoul')::date, created_by, customer_id
      into v_old, v_created, v_owner, v_party
    from public.sales_orders
    where id = p_id and tenant_id = v_tenant and is_demo = public.is_demo_actor()
    for update;
  else
    select purchase_date, (created_at at time zone 'Asia/Seoul')::date, created_by, supplier_id
      into v_old, v_created, v_owner, v_party
    from public.purchase_orders
    where id = p_id and tenant_id = v_tenant and is_demo = public.is_demo_actor()
    for update;
  end if;
  if not found then
    raise exception '전표를 찾을 수 없습니다.';
  end if;

  if v_owner is distinct from v_actor and not public.is_admin() then
    raise exception '본인이 등록한 전표만 확인할 수 있습니다.';
  end if;

  -- 이미 확인된 전표(동시에 두 명이 눌렀을 때 뒤 사람 포함) — 아무것도 바꾸지 않는다.
  if exists (select 1 from public.future_order_checks where tenant_id = v_tenant and order_kind = p_kind and order_id = p_id) then
    return jsonb_build_object('status', 'already_checked');
  end if;

  if not (v_created < v_old and v_old <= v_today) then
    raise exception '확인할 전표가 아닙니다(미리 입력한 전표가 날짜가 된 경우만 확인합니다).';
  end if;
  if p_expected_date is not null and p_expected_date is distinct from v_old then
    raise exception '그 사이 전표 날짜가 바뀌었습니다. 화면을 새로고침한 뒤 다시 확인해 주세요.';
  end if;

  -- "맞음" — 날짜는 그대로, 확인 기록만.
  if p_actual_date is null or p_actual_date = v_old then
    insert into public.future_order_checks (order_kind, order_id) values (p_kind, p_id)
    on conflict (tenant_id, order_kind, order_id) do nothing;
    return jsonb_build_object('status', 'confirmed');
  end if;

  -- 날짜 변경 — 아래 조건을 모두 통과해야 한다.
  if p_actual_date > v_today then
    raise exception '오늘 이후 날짜로는 바꿀 수 없습니다.';
  end if;
  if abs(p_actual_date - v_old) > 45 then
    raise exception '원래 날짜에서 45일 넘게 벗어난 날짜로는 바꿀 수 없습니다. 전표 수정에서 변경해 주세요.';
  end if;
  if to_char(p_actual_date, 'YYYY-MM') <> to_char(v_old, 'YYYY-MM') then
    raise exception '다른 달로 넘어가는 날짜는 여기서 바꿀 수 없습니다(월 실적이 달라집니다). 전표 수정에서 변경해 주세요.';
  end if;
  if not public.is_admin() then
    select closing_date into v_closing from public.tenants where id = v_tenant;
    if v_closing is not null and (v_old <= v_closing or p_actual_date <= v_closing) then
      raise exception '마감일(%) 이전 거래는 관리자만 바꿀 수 있습니다.', to_char(v_closing, 'YYYY-MM-DD');
    end if;
  end if;

  if p_kind = 'sale' then
    if exists (select 1 from public.tax_invoices where sales_order_id = p_id) then
      raise exception '세금계산서가 발행된 전표는 여기서 날짜를 바꿀 수 없습니다.';
    end if;
  else
    if exists (select 1 from public.purchase_received_invoices where purchase_order_id = p_id) then
      raise exception '세금계산서를 받은 전표는 여기서 날짜를 바꿀 수 없습니다.';
    end if;
    if exists (select 1 from public.purchase_order_items where purchase_order_id = p_id and remaining_quantity < quantity) then
      raise exception '이미 출고에 사용된 입고분이 있어 날짜를 바꿀 수 없습니다.';
    end if;
  end if;

  -- 같은 거래처의 다른 전표를 날짜 순서(날짜, id)에서 넘어서면 수금·지급 정산 순서가 바뀐다.
  if v_party is not null then
    if p_kind = 'sale' then
      if exists (
        select 1 from public.sales_orders o
        where o.customer_id = v_party and o.id <> p_id and o.tenant_id = v_tenant and o.is_demo = public.is_demo_actor()
          and case when p_actual_date > v_old
                   then (o.order_date, o.id) > (v_old, p_id) and (o.order_date, o.id) < (p_actual_date, p_id)
                   else (o.order_date, o.id) < (v_old, p_id) and (o.order_date, o.id) > (p_actual_date, p_id) end
      ) then
        raise exception '같은 거래처의 다른 전표 사이로 날짜가 옮겨져 정산 순서가 바뀝니다. 전표 수정에서 변경해 주세요.';
      end if;
    else
      if exists (
        select 1 from public.purchase_orders o
        where o.supplier_id = v_party and o.id <> p_id and o.tenant_id = v_tenant and o.is_demo = public.is_demo_actor()
          and case when p_actual_date > v_old
                   then (o.purchase_date, o.id) > (v_old, p_id) and (o.purchase_date, o.id) < (p_actual_date, p_id)
                   else (o.purchase_date, o.id) < (v_old, p_id) and (o.purchase_date, o.id) > (p_actual_date, p_id) end
      ) then
        raise exception '같은 공급처의 다른 전표 사이로 날짜가 옮겨져 정산 순서가 바뀝니다. 전표 수정에서 변경해 주세요.';
      end if;
    end if;
  end if;

  -- 날짜만 바꾼다 — 재고 기록 날짜는 연쇄 트리거가 같이 옮긴다.
  if p_kind = 'sale' then
    update public.sales_orders set order_date = p_actual_date where id = p_id;
  else
    update public.purchase_orders set purchase_date = p_actual_date where id = p_id;
  end if;
  insert into public.future_order_checks (order_kind, order_id, previous_date, actual_date)
  values (p_kind, p_id, v_old, p_actual_date)
  on conflict (tenant_id, order_kind, order_id) do nothing;

  -- 바꾼 날짜 기준으로 이 전표의 품목 재고가 마이너스가 되는 경우 알려 준다(직송은 정상 기능이라 막지는 않는다).
  select coalesce(array_agg(x.name order by x.name), '{}') into v_warn
  from (
    select coalesce(p.name, p.sku, '품목') as name
    from (select distinct product_id from public.inventory_transactions
          where tenant_id = v_tenant and (case when p_kind = 'sale' then sales_order_id else purchase_order_id end) = p_id) pr
    join public.products p on p.id = pr.product_id
    where (select coalesce(sum(case when t.type = 'out' then -abs(t.quantity) else t.quantity end), 0)
           from public.inventory_transactions t
           where t.tenant_id = v_tenant and t.product_id = pr.product_id and t.transaction_date <= p_actual_date) < 0
    limit 5
  ) x;

  return jsonb_build_object('status', 'changed', 'warnings', to_jsonb(v_warn));
end;
$$;

revoke all on function public.confirm_future_order(text, uuid, date, date) from public;
grant execute on function public.confirm_future_order(text, uuid, date, date) to authenticated;
