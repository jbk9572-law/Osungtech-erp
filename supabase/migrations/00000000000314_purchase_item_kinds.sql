-- 314: 품목 없이 직접 입력한 "매입" 줄에도 구분(서비스·용역, 운송·기타 …)을 단다 — 313의 매출 줄과 같은 구분 목록(item_kinds)을 쓴다.
--  · 매입은 줄의 단가(unit_cost)가 곧 원가라서 원가 열은 없고 구분만 붙인다.
--  · 저장과 구분 붙이기를 한 트랜잭션으로 묶는 규칙도 매출과 같다. 이름 그대로 인수를 넘기는 부분은 공용 함수(call_save_function)로 빼서 매출·매입이 같이 쓴다.

alter table public.purchase_order_items add column if not exists item_kind_id uuid references public.item_kinds (id) on delete set null;

-- 저장 함수(허용 목록 4개)를 이름 그대로 인수를 넘겨 부른다. 인수 이름은 p_소문자_ 모양만, 값은 전부 quote_literal.
create or replace function public.call_save_function(p_fn text, p_args jsonb)
returns uuid
language plpgsql
as $$
declare
  v_key text;
  v_val jsonb;
  v_parts text[] := '{}';
  v_id uuid;
begin
  if p_fn is null or p_fn not in ('create_sale_with_items', 'update_sale_with_items', 'create_purchase_with_items', 'update_purchase_with_items') then
    raise exception '알 수 없는 저장 방식입니다.';
  end if;
  if p_args is null or jsonb_typeof(p_args) <> 'object' then raise exception '저장 인수가 올바르지 않습니다.'; end if;
  for v_key, v_val in select key, value from jsonb_each(p_args) loop
    if v_key !~ '^p_[a-z_]+$' then raise exception '잘못된 인수 이름입니다.'; end if;
    v_parts := v_parts || (quote_ident(v_key) || ' => ' || case when jsonb_typeof(v_val) = 'null' then 'null' else quote_literal(v_val #>> '{}') end);
  end loop;
  execute format('select public.%I(%s)', p_fn, array_to_string(v_parts, ', ')) into v_id;
  return coalesce(v_id, nullif(p_args->>'p_id', '')::uuid);
end;
$$;

-- 매출 저장 래퍼는 공용 함수를 쓰도록 바꾼다(동작은 313과 같다).
create or replace function public.sale_with_extras(p_mode text, p_args jsonb, p_extras jsonb)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  v_id := public.call_save_function(case p_mode when 'create' then 'create_sale_with_items' when 'update' then 'update_sale_with_items' else null end, p_args);
  if v_id is null then raise exception '저장 결과를 확인하지 못했습니다.'; end if;
  perform public.apply_sale_item_extras(v_id, p_extras);
  return v_id;
end;
$$;

-- 저장한 매입 전표의 "품목 없는 줄"에 구분을 붙인다. p_extras: [{ "lineNo": 1, "kindId": "..." }, ...] — 품목이 있는 줄은 건드리지 않는다.
create or replace function public.apply_purchase_item_extras(p_order_id uuid, p_extras jsonb)
returns integer
language plpgsql
as $$
declare
  v_e jsonb;
  v_kind uuid;
  v_n integer := 0;
  v_rows integer;
begin
  if p_extras is null or jsonb_typeof(p_extras) <> 'array' then
    return 0;
  end if;
  for v_e in select * from jsonb_array_elements(p_extras) loop
    v_kind := nullif(v_e->>'kindId', '')::uuid;
    if v_kind is not null and not exists (select 1 from public.item_kinds where id = v_kind) then
      raise exception '알 수 없는 구분입니다.';
    end if;
    update public.purchase_order_items
       set item_kind_id = v_kind
     where purchase_order_id = p_order_id
       and line_no = (v_e->>'lineNo')::integer
       and product_id is null;
    get diagnostics v_rows = row_count;
    v_n := v_n + v_rows;
  end loop;
  return v_n;
end;
$$;

create or replace function public.purchase_with_extras(p_mode text, p_args jsonb, p_extras jsonb)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  v_id := public.call_save_function(case p_mode when 'create' then 'create_purchase_with_items' when 'update' then 'update_purchase_with_items' else null end, p_args);
  if v_id is null then raise exception '저장 결과를 확인하지 못했습니다.'; end if;
  perform public.apply_purchase_item_extras(v_id, p_extras);
  return v_id;
end;
$$;

grant execute on function public.call_save_function(text, jsonb) to authenticated;
grant execute on function public.sale_with_extras(text, jsonb, jsonb) to authenticated;
grant execute on function public.apply_purchase_item_extras(uuid, jsonb) to authenticated;
grant execute on function public.purchase_with_extras(text, jsonb, jsonb) to authenticated;
