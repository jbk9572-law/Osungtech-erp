-- 313: 품목 없이 직접 입력한 매출 줄의 "구분"과 "원가"
--  · 지금은 이름만 적은 줄이 재고·원가에서 우연히 빠졌다(월별 리포트는 이름이 달라 갈라지고, 원가가 없어 이익이 부풀려 보였다).
--  · 구분(서비스·용역, 운송·기타 … 회사별로 추가 가능)을 줄에 달아 리포트가 구분 단위로 묶이게 하고, 원가는 선택으로 입력하게 한다(비우면 "원가 미입력").
--  · 구분·원가는 "품목 없는 줄"에만 붙는다. 상품(재고 대상)은 품목을 선택해야 하므로 구분 목록에 없다.
--  · 저장 함수(등록·수정)는 그대로 두고, sale_with_extras 가 저장 + 구분·원가 붙이기를 한 트랜잭션으로 묶는다(입력 순서 line_no 기준) — 중간에 실패하면 전표도 저장되지 않는다.

create table public.item_kinds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  name text not null check (length(btrim(name)) between 1 and 30),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index item_kinds_name_idx on public.item_kinds (tenant_id, is_demo, lower(btrim(name)));
alter table public.item_kinds enable row level security;
create policy "item_kinds_tenant_isolation" on public.item_kinds
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "item_kinds_demo_isolation" on public.item_kinds
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "item_kinds_select_authenticated" on public.item_kinds
  for select using (auth.role() = 'authenticated');
create policy "item_kinds_insert_authenticated" on public.item_kinds
  for insert with check (auth.role() = 'authenticated');
create policy "item_kinds_update_manager" on public.item_kinds
  for update using (public.is_manager_or_admin()) with check (public.is_manager_or_admin());
create policy "item_kinds_delete_manager" on public.item_kinds
  for delete using (public.is_manager_or_admin());

alter table public.sales_order_items add column if not exists item_kind_id uuid references public.item_kinds (id) on delete set null;
alter table public.sales_order_items add column if not exists custom_cost numeric check (custom_cost is null or custom_cost >= 0);

-- 구분 목록이 비어 있으면 기본 두 가지를 만든다(여러 번 불러도 한 번만). 화면이 열릴 때 부른다.
create or replace function public.ensure_item_kinds()
returns void
language plpgsql
as $$
begin
  if exists (select 1 from public.item_kinds) then
    return;
  end if;
  insert into public.item_kinds (name, sort_order) values ('서비스·용역', 1), ('운송·기타', 2)
  on conflict do nothing;
end;
$$;

-- 새 구분 추가(같은 이름이 이미 있으면 그 구분을 돌려준다).
create or replace function public.add_item_kind(p_name text)
returns uuid
language plpgsql
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  if length(v_name) < 1 or length(v_name) > 30 then
    raise exception '구분 이름은 1~30자로 적어 주세요.';
  end if;
  select id into v_id from public.item_kinds where lower(btrim(name)) = lower(v_name);
  if v_id is not null then
    return v_id;
  end if;
  insert into public.item_kinds (name, sort_order)
  values (v_name, coalesce((select max(sort_order) from public.item_kinds), 0) + 1)
  returning id into v_id;
  return v_id;
end;
$$;

-- 저장한 전표의 "품목 없는 줄"에 구분·원가를 붙인다. p_extras: [{ "lineNo": 1, "kindId": "...", "customCost": 800 }, ...]
-- 품목이 있는 줄은 건드리지 않는다. 원가를 적은 줄은 그 줄의 원가(unit_cost)도 같이 맞춘다 — 이익 계산이 이 값을 쓴다.
-- 비운 줄(원가 null)은 원가를 지우고 unit_cost 를 0으로 둔다(수정으로 원가를 지운 경우 포함).
create or replace function public.apply_sale_item_extras(p_order_id uuid, p_extras jsonb)
returns integer
language plpgsql
as $$
declare
  v_e jsonb;
  v_kind uuid;
  v_cost numeric;
  v_n integer := 0;
  v_rows integer;
begin
  if p_extras is null or jsonb_typeof(p_extras) <> 'array' then
    return 0;
  end if;
  for v_e in select * from jsonb_array_elements(p_extras) loop
    v_kind := nullif(v_e->>'kindId', '')::uuid;
    v_cost := nullif(v_e->>'customCost', '')::numeric;
    if v_cost is not null and v_cost < 0 then
      raise exception '원가는 0 이상으로 적어 주세요.';
    end if;
    if v_kind is not null and not exists (select 1 from public.item_kinds where id = v_kind) then
      raise exception '알 수 없는 구분입니다.';
    end if;
    update public.sales_order_items
       set item_kind_id = v_kind,
           custom_cost = v_cost,
           unit_cost = coalesce(v_cost, 0)
     where sales_order_id = p_order_id
       and line_no = (v_e->>'lineNo')::integer
       and product_id is null;
    get diagnostics v_rows = row_count;
    v_n := v_n + v_rows;
  end loop;
  return v_n;
end;
$$;

-- 저장과 구분·원가 붙이기를 한 번에(하나의 트랜잭션) 처리한다 — 중간에 실패하면 전표도 저장되지 않는다(반쪽 저장 없음).
-- 기존 저장 함수(create_sale_with_items / update_sale_with_items)의 인수 목록을 베끼지 않고, 넘어온 인수를 이름 그대로 전달한다
-- (그래서 저장 함수의 인수가 앞으로 바뀌어도 이 함수는 고칠 필요가 없다). 부를 수 있는 함수는 둘뿐이고, 인수 이름은 p_소문자_ 모양만 받으며 값은 전부 quote_literal 로 넘긴다.
create or replace function public.sale_with_extras(p_mode text, p_args jsonb, p_extras jsonb)
returns uuid
language plpgsql
as $$
declare
  v_fn text;
  v_key text;
  v_val jsonb;
  v_parts text[] := '{}';
  v_id uuid;
begin
  v_fn := case p_mode when 'create' then 'create_sale_with_items' when 'update' then 'update_sale_with_items' else null end;
  if v_fn is null then raise exception '알 수 없는 저장 방식입니다.'; end if;
  if p_args is null or jsonb_typeof(p_args) <> 'object' then raise exception '저장 인수가 올바르지 않습니다.'; end if;
  for v_key, v_val in select key, value from jsonb_each(p_args) loop
    if v_key !~ '^p_[a-z_]+$' then raise exception '잘못된 인수 이름입니다.'; end if;
    v_parts := v_parts || (quote_ident(v_key) || ' => ' || case when jsonb_typeof(v_val) = 'null' then 'null' else quote_literal(v_val #>> '{}') end);
  end loop;
  execute format('select public.%I(%s)', v_fn, array_to_string(v_parts, ', ')) into v_id;
  v_id := coalesce(v_id, nullif(p_args->>'p_id', '')::uuid);
  if v_id is null then raise exception '저장 결과를 확인하지 못했습니다.'; end if;
  perform public.apply_sale_item_extras(v_id, p_extras);
  return v_id;
end;
$$;

-- 정리가 필요한 직접입력 줄(구분이 없거나 원가가 비어 있는 줄) 목록 — 반품·이월·샘플 전표는 제외한다. 최근 전표부터.
create or replace function public.list_custom_line_cleanup(p_limit integer default 300)
returns table (
  item_id uuid, order_id uuid, order_date date, doc_no bigint, customer_name text, custom_name text,
  quantity numeric, unit_price numeric, item_kind_id uuid, custom_cost numeric
)
language sql
stable
as $$
  select soi.id, so.id, so.order_date, so.doc_no, c.name::text, soi.custom_name::text,
         soi.quantity, soi.unit_price, soi.item_kind_id, soi.custom_cost
  from public.sales_order_items soi
  join public.sales_orders so on so.id = soi.sales_order_id
  left join public.customers c on c.id = so.customer_id
  where soi.product_id is null and soi.custom_name is not null
    and not so.is_return and not so.is_carryover and not so.is_sample
    and (soi.item_kind_id is null or soi.custom_cost is null)
  order by so.order_date desc, soi.id asc
  limit greatest(coalesce(p_limit, 300), 1)
$$;

-- 고른 줄에 구분(·원가)을 한꺼번에 붙인다. p_set_cost 가 true 일 때만 원가를 바꾼다(p_cost 가 null 이면 "원가 미입력"으로 되돌림).
-- 구분을 안 고르면(null) 원가만 바꾼다. 관리자·매니저만, 마감일 이전 전표는 관리자만. 품목이 있는 줄은 건드리지 않는다.
create or replace function public.bulk_set_custom_lines(p_item_ids uuid[], p_kind uuid, p_set_cost boolean, p_cost numeric)
returns integer
language plpgsql
as $$
declare
  v_closing date;
  v_n integer;
begin
  if not public.is_manager_or_admin() then
    raise exception '관리자·매니저만 정리할 수 있습니다.';
  end if;
  if p_item_ids is null or coalesce(array_length(p_item_ids, 1), 0) = 0 then
    return 0;
  end if;
  if array_length(p_item_ids, 1) > 500 then
    raise exception '한 번에 500줄까지 정리할 수 있습니다.';
  end if;
  if p_kind is not null and not exists (select 1 from public.item_kinds where id = p_kind) then
    raise exception '알 수 없는 구분입니다.';
  end if;
  if p_set_cost and p_cost is not null and p_cost < 0 then
    raise exception '원가는 0 이상으로 적어 주세요.';
  end if;
  if not public.is_admin() then
    select closing_date into v_closing from public.tenants where id = public.current_tenant_id();
    if v_closing is not null and exists (
      select 1 from public.sales_order_items soi join public.sales_orders so on so.id = soi.sales_order_id
      where soi.id = any (p_item_ids) and so.order_date <= v_closing
    ) then
      raise exception '마감일(%) 이전 전표의 줄이 포함돼 있어 관리자만 정리할 수 있습니다.', to_char(v_closing, 'YYYY-MM-DD');
    end if;
  end if;
  update public.sales_order_items
     set item_kind_id = coalesce(p_kind, item_kind_id),
         custom_cost = case when p_set_cost then p_cost else custom_cost end,
         unit_cost = case when p_set_cost then coalesce(p_cost, 0) else unit_cost end
   where id = any (p_item_ids) and product_id is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

grant execute on function public.ensure_item_kinds() to authenticated;
grant execute on function public.add_item_kind(text) to authenticated;
grant execute on function public.apply_sale_item_extras(uuid, jsonb) to authenticated;
grant execute on function public.sale_with_extras(text, jsonb, jsonb) to authenticated;
grant execute on function public.list_custom_line_cleanup(integer) to authenticated;
grant execute on function public.bulk_set_custom_lines(uuid[], uuid, boolean, numeric) to authenticated;
