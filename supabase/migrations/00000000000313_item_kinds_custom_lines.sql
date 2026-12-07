-- 313: 품목 없이 직접 입력한 매출 줄의 "구분"과 "원가"
--  · 지금은 이름만 적은 줄이 재고·원가에서 우연히 빠졌다(월별 리포트는 이름이 달라 갈라지고, 원가가 없어 이익이 부풀려 보였다).
--  · 구분(서비스·용역, 운송·기타 … 회사별로 추가 가능)을 줄에 달아 리포트가 구분 단위로 묶이게 하고, 원가는 선택으로 입력하게 한다(비우면 "원가 미입력").
--  · 구분·원가는 "품목 없는 줄"에만 붙는다. 상품(재고 대상)은 품목을 선택해야 하므로 구분 목록에 없다.
--  · 저장 함수(등록·수정)는 그대로 두고, 저장 직후 apply_sale_item_extras 로 입력 순서(line_no)에 맞춰 붙인다 — 실패해도 전표는 저장돼 있고 그 줄만 "미분류"로 남는다.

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

grant execute on function public.ensure_item_kinds() to authenticated;
grant execute on function public.add_item_kind(text) to authenticated;
grant execute on function public.apply_sale_item_extras(uuid, jsonb) to authenticated;
