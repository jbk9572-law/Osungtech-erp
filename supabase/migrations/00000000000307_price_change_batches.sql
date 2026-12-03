-- 307: 단가 일괄 변경(품목 × 거래처/공급처) — 한 번에 저장(전부 성공 또는 전부 취소) + 묶음 번호 + 묶음 되돌리기.
--  · 매출(거래처별 판매단가 customer_product_prices / 품목 기본가 products.price)과 매입(공급처별 매입단가 supplier_product_prices)이 같은 함수를 쓴다(p_kind).
--  · 권한: 관리자·매니저만(is_manager_or_admin). 이 함수들은 RLS를 건너뛰는 security definer 라서, 넘어온 품목·거래처 id 가 내 회사 것인지 함수 안에서 직접 확인한다.
--  · 동시 수정 감지: 변경마다 "미리보기에서 본 현재 단가(expected)"를 같이 보내면, 그 사이 다른 사람이 바꾼 줄은 덮어쓰지 않고 건너뛰고 알려 준다.
--  · 변경 이력(누가·언제·무엇을)은 단가 표의 감사 트리거(audit_logs)가 줄마다 남기고, 여기 배치 표는 "한 번의 작업"을 묶어 되돌릴 수 있게 한다.
--  · 적용일이 없거나 오늘 이전이면 즉시 반영, 내일 이후면 단가 예약(price_change_schedules / purchase_price_change_schedules)으로 저장한다.
create table public.price_change_batches (
  id uuid primary key default gen_random_uuid(),
  batch_no bigint generated always as identity,
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  kind text not null check (kind in ('customer', 'supplier')),
  memo text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  applied_count int not null default 0,
  scheduled_count int not null default 0,
  base_count int not null default 0,
  undone_at timestamptz,
  undone_by uuid references public.profiles (id) on delete set null,
  undo_restored_count int,
  undo_skipped_count int
);
create index price_change_batches_tenant_idx on public.price_change_batches (tenant_id, created_at desc);

create table public.price_change_batch_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.price_change_batches (id) on delete cascade,
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  item_type text not null check (item_type in ('price', 'schedule', 'base')),
  product_id uuid not null,
  party_id uuid,
  record_id uuid not null,
  old_price numeric,
  new_price numeric not null,
  effective_date date,
  undo_status text check (undo_status in ('restored', 'skipped_changed', 'skipped_applied'))
);
create index price_change_batch_items_batch_idx on public.price_change_batch_items (batch_id);

alter table public.price_change_batches enable row level security;
alter table public.price_change_batch_items enable row level security;
create policy "price_change_batches_tenant_isolation" on public.price_change_batches
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "price_change_batches_demo_isolation" on public.price_change_batches
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "price_change_batches_select_authenticated" on public.price_change_batches
  for select using (auth.role() = 'authenticated');
create policy "price_change_batch_items_tenant_isolation" on public.price_change_batch_items
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "price_change_batch_items_demo_isolation" on public.price_change_batch_items
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "price_change_batch_items_select_authenticated" on public.price_change_batch_items
  for select using (auth.role() = 'authenticated');
-- 쓰기 정책은 일부러 없다 — 직접 insert/update/delete 는 막히고, 아래 두 함수로만 기록된다.

create or replace function public.apply_price_batch(p_kind text, p_changes jsonb, p_memo text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_price_table text; v_party_table text; v_sched_table text;
  v_party_col text; v_price_col text; v_sched_col text;
  v_batch_id uuid; v_batch_no bigint;
  c jsonb;
  v_product uuid; v_party uuid; v_price numeric; v_date date; v_expected numeric;
  v_row_id uuid; v_cur numeric; v_cur_at timestamptz; v_sched_id uuid; v_sched_old numeric; v_actor text;
  v_applied int := 0; v_scheduled int := 0; v_base int := 0; v_unchanged int := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_n int;
  v_bad int;
begin
  if auth.uid() is null or v_tenant is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if not public.is_manager_or_admin() then
    raise exception '단가 변경은 관리자·매니저만 할 수 있습니다.';
  end if;
  if p_kind not in ('customer', 'supplier') then
    raise exception '잘못된 구분입니다.';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception '바꿀 단가가 없습니다.';
  end if;
  v_n := jsonb_array_length(p_changes);
  if v_n > 2000 then
    raise exception '한 번에 2000줄까지 저장할 수 있습니다.';
  end if;
  if p_memo is not null and length(p_memo) > 200 then
    raise exception '메모는 200자까지 쓸 수 있습니다.';
  end if;

  if p_kind = 'customer' then
    v_price_table := 'customer_product_prices'; v_party_table := 'customers'; v_sched_table := 'price_change_schedules';
    v_party_col := 'customer_id'; v_price_col := 'unit_price'; v_sched_col := 'new_unit_price';
  else
    v_price_table := 'supplier_product_prices'; v_party_table := 'suppliers'; v_sched_table := 'purchase_price_change_schedules';
    v_party_col := 'supplier_id'; v_price_col := 'unit_cost'; v_sched_col := 'new_unit_cost';
  end if;

  -- 검증 1: 모든 줄의 모양(품목 id·단가 범위·날짜 형식) — 하나라도 어긋나면 전체를 저장하지 않는다.
  select count(*) into v_bad from jsonb_array_elements(p_changes) e
   where jsonb_typeof(e.value) <> 'object'
      or (e.value->>'product_id') is null
      or (e.value->>'product_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or ((e.value->>'party_id') is not null and (e.value->>'party_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      or (e.value->>'price') is null
      or (e.value->>'price') !~ '^[0-9]+(\.[0-9]+)?$'
      or ((e.value->>'date') is not null and (e.value->>'date') !~ '^\d{4}-\d{2}-\d{2}$')
      or ((e.value->>'expected') is not null and (e.value->>'expected') !~ '^[0-9]+(\.[0-9]+)?$');
  if v_bad > 0 then
    raise exception '단가·품목·날짜 형식이 올바르지 않은 줄이 %개 있습니다.', v_bad;
  end if;
  select count(*) into v_bad from jsonb_array_elements(p_changes) e where (e.value->>'price')::numeric > 9999999999.99;
  if v_bad > 0 then
    raise exception '단가가 너무 큰 줄이 있습니다.';
  end if;
  if p_kind = 'supplier' and exists (select 1 from jsonb_array_elements(p_changes) e where (e.value->>'party_id') is null) then
    raise exception '기본 판매가 변경은 판매단가(거래처)에서만 할 수 있습니다.';
  end if;
  -- 검증 2: 같은 (품목, 거래처, 적용일) 이 두 번 들어 있으면 거절(어느 값이 맞는지 알 수 없다)
  select count(*) - count(distinct (e.value->>'product_id') || '|' || coalesce(e.value->>'party_id', '') || '|' || coalesce(e.value->>'date', ''))
    into v_bad from jsonb_array_elements(p_changes) e;
  if v_bad > 0 then
    raise exception '같은 항목이 두 번 들어 있습니다.';
  end if;
  -- 검증 3: 내 회사의 품목·거래처(공급처)인가 — security definer 는 RLS 를 건너뛰므로 여기서 직접 확인한다.
  select count(*) into v_bad from jsonb_array_elements(p_changes) e
   where not exists (select 1 from public.products p where p.id = (e.value->>'product_id')::uuid and p.tenant_id = v_tenant and p.is_demo = public.is_demo_actor());
  if v_bad > 0 then
    raise exception '내 회사의 품목이 아닌 줄이 있습니다.';
  end if;
  execute format(
    'select count(*) from jsonb_array_elements($1) e where (e.value->>''party_id'') is not null and not exists (select 1 from public.%I p where p.id = (e.value->>''party_id'')::uuid and p.tenant_id = $2 and p.is_demo = public.is_demo_actor())',
    v_party_table) into v_bad using p_changes, v_tenant;
  if v_bad > 0 then
    raise exception '내 회사의 거래처(공급처)가 아닌 줄이 있습니다.';
  end if;

  -- 날짜가 된 예약을 먼저 반영해 둔다 — 안 그러면 지금 저장한 즉시 단가를, 이미 도래한 옛 예약이 다음 화면 열 때 덮어쓴다.
  if p_kind = 'customer' then
    perform public.apply_due_price_schedules(null);
  else
    perform public.apply_due_purchase_price_schedules(null);
  end if;

  insert into public.price_change_batches (kind, memo) values (p_kind, nullif(btrim(p_memo), ''))
    returning id, batch_no into v_batch_id, v_batch_no;

  for c in select e.value from jsonb_array_elements(p_changes) e order by (e.value->>'product_id'), (e.value->>'party_id') loop
    v_product := (c->>'product_id')::uuid;
    v_party := nullif(c->>'party_id', '')::uuid;
    v_price := round((c->>'price')::numeric, 2); -- 저장 칸(numeric(12,2))과 같은 자리까지 맞춘다(안 맞으면 되돌리기 때 같은 값으로 인식하지 못한다)
    v_date := nullif(c->>'date', '')::date;
    v_expected := round(nullif(c->>'expected', '')::numeric, 2);
    v_row_id := null; v_cur := null; v_cur_at := null; v_actor := null;

    if v_party is null then
      -- 기본 판매가(products.price)
      select price, updated_at into v_cur, v_cur_at from public.products where id = v_product and tenant_id = v_tenant and is_demo = public.is_demo_actor() for update;
      v_row_id := v_product;
    else
      execute format('select id, %I, updated_at from public.%I where %I = $1 and product_id = $2 and tenant_id = $3 and is_demo = public.is_demo_actor() for update', v_price_col, v_price_table, v_party_col)
        into v_row_id, v_cur, v_cur_at using v_party, v_product, v_tenant;
    end if;

    -- 동시 수정 감지: 미리보기에서 본 현재 단가와 지금 단가가 다르면 이 줄은 건너뛴다.
    if c ? 'expected' and v_cur is distinct from v_expected then
      if v_row_id is not null and to_regclass('public.audit_logs') is not null then
        begin
          execute format('select p.full_name from public.audit_logs al left join public.profiles p on p.id = al.actor where al.table_name = %L and al.record_id = $1 order by al.created_at desc limit 1',
            case when v_party is null then 'products' else v_price_table end) into v_actor using v_row_id;
        exception when others then v_actor := null;
        end;
      end if;
      v_skipped := v_skipped || jsonb_build_object('product_id', v_product, 'party_id', v_party, 'reason', 'changed',
        'expected', v_expected, 'current', v_cur, 'updated_at', v_cur_at, 'actor', v_actor);
      continue;
    end if;

    if v_party is null then
      if v_cur = v_price then v_unchanged := v_unchanged + 1; continue; end if;
      update public.products set price = v_price where id = v_product and tenant_id = v_tenant and is_demo = public.is_demo_actor();
      insert into public.price_change_batch_items (batch_id, item_type, product_id, party_id, record_id, old_price, new_price)
        values (v_batch_id, 'base', v_product, null, v_product, v_cur, v_price);
      v_base := v_base + 1;
    elsif v_date is not null and v_date > v_today then
      -- 예약(미래 적용일): 같은 거래처·품목·적용일의 대기 예약이 이미 있으면 그 예약의 단가를 고친다(중복 예약 방지).
      execute format('select id, %I from public.%I where %I = $1 and product_id = $2 and effective_date = $3 and applied_at is null and tenant_id = $4 and is_demo = public.is_demo_actor() for update', v_sched_col, v_sched_table, v_party_col)
        into v_sched_id, v_sched_old using v_party, v_product, v_date, v_tenant;
      if v_sched_id is null then
        execute format('insert into public.%I (%I, product_id, %I, effective_date, created_by) values ($1, $2, $3, $4, auth.uid()) returning id', v_sched_table, v_party_col, v_sched_col)
          into v_sched_id using v_party, v_product, v_price, v_date;
        v_sched_old := null;
      else
        if v_sched_old = v_price then v_unchanged := v_unchanged + 1; continue; end if;
        execute format('update public.%I set %I = $1 where id = $2', v_sched_table, v_sched_col) using v_price, v_sched_id;
      end if;
      insert into public.price_change_batch_items (batch_id, item_type, product_id, party_id, record_id, old_price, new_price, effective_date)
        values (v_batch_id, 'schedule', v_product, v_party, v_sched_id, v_sched_old, v_price, v_date);
      v_scheduled := v_scheduled + 1;
    else
      if v_row_id is null then
        execute format('insert into public.%I (%I, product_id, %I) values ($1, $2, $3) returning id', v_price_table, v_party_col, v_price_col)
          into v_row_id using v_party, v_product, v_price;
      else
        if v_cur = v_price then v_unchanged := v_unchanged + 1; continue; end if;
        execute format('update public.%I set %I = $1 where id = $2', v_price_table, v_price_col) using v_price, v_row_id;
      end if;
      insert into public.price_change_batch_items (batch_id, item_type, product_id, party_id, record_id, old_price, new_price)
        values (v_batch_id, 'price', v_product, v_party, v_row_id, v_cur, v_price);
      v_applied := v_applied + 1;
    end if;
  end loop;

  if v_applied + v_scheduled + v_base = 0 then
    delete from public.price_change_batches where id = v_batch_id; -- 바뀐 줄이 없으면 빈 이력을 남기지 않는다.
    return jsonb_build_object('batch_id', null, 'batch_no', null, 'applied', 0, 'scheduled', 0, 'base', 0, 'unchanged', v_unchanged, 'skipped', v_skipped);
  end if;
  update public.price_change_batches set applied_count = v_applied, scheduled_count = v_scheduled, base_count = v_base where id = v_batch_id;
  return jsonb_build_object('batch_id', v_batch_id, 'batch_no', v_batch_no, 'applied', v_applied, 'scheduled', v_scheduled, 'base', v_base, 'unchanged', v_unchanged, 'skipped', v_skipped);
end;
$$;

revoke all on function public.apply_price_batch(text, jsonb, text) from public;
grant execute on function public.apply_price_batch(text, jsonb, text) to authenticated;

-- 되돌리기: "그 뒤 다른 변경이 없는 줄"만 원래 단가로 복구하고, 그 뒤에 바뀐 줄은 건드리지 않고 알려 준다. 한 번만 할 수 있다.
create or replace function public.undo_price_batch(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  b record;
  it record;
  v_price_table text; v_sched_table text; v_price_col text; v_sched_col text;
  v_cur numeric; v_applied_at timestamptz; v_exists boolean;
  v_restored int := 0; v_skipped int := 0;
  v_status text;
  v_skipped_items jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or v_tenant is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if not public.is_manager_or_admin() then
    raise exception '단가 되돌리기는 관리자·매니저만 할 수 있습니다.';
  end if;
  select * into b from public.price_change_batches where id = p_batch_id and tenant_id = v_tenant and is_demo = public.is_demo_actor() for update;
  if not found then
    raise exception '일괄 변경 기록을 찾을 수 없습니다.';
  end if;
  if b.undone_at is not null then
    raise exception '이미 되돌린 변경입니다.';
  end if;
  if b.kind = 'customer' then
    v_price_table := 'customer_product_prices'; v_sched_table := 'price_change_schedules'; v_price_col := 'unit_price'; v_sched_col := 'new_unit_price';
  else
    v_price_table := 'supplier_product_prices'; v_sched_table := 'purchase_price_change_schedules'; v_price_col := 'unit_cost'; v_sched_col := 'new_unit_cost';
  end if;

  for it in select * from public.price_change_batch_items where batch_id = p_batch_id and tenant_id = v_tenant and is_demo = public.is_demo_actor() order by id loop
    v_status := null; v_cur := null; v_exists := false;
    if it.item_type = 'base' then
      select price, true into v_cur, v_exists from public.products where id = it.product_id and tenant_id = v_tenant and is_demo = public.is_demo_actor() for update;
      if v_exists and v_cur is not distinct from it.new_price then
        update public.products set price = it.old_price where id = it.product_id and tenant_id = v_tenant and is_demo = public.is_demo_actor();
        v_status := 'restored';
      else
        v_status := 'skipped_changed';
      end if;
    elsif it.item_type = 'price' then
      execute format('select %I, true from public.%I where id = $1 and tenant_id = $2 and is_demo = public.is_demo_actor() for update', v_price_col, v_price_table) into v_cur, v_exists using it.record_id, v_tenant;
      if v_exists and v_cur is not distinct from it.new_price then
        if it.old_price is null then
          execute format('delete from public.%I where id = $1', v_price_table) using it.record_id; -- 이 변경이 처음 만든 줄은 지운다
        else
          execute format('update public.%I set %I = $1 where id = $2', v_price_table, v_price_col) using it.old_price, it.record_id;
        end if;
        v_status := 'restored';
      else
        v_status := 'skipped_changed';
      end if;
    else
      execute format('select %I, applied_at, true from public.%I where id = $1 and tenant_id = $2 and is_demo = public.is_demo_actor() for update', v_sched_col, v_sched_table) into v_cur, v_applied_at, v_exists using it.record_id, v_tenant;
      if not v_exists then
        v_status := 'skipped_changed';          -- 예약이 이미 지워졌다(취소 등)
      elsif v_applied_at is not null then
        v_status := 'skipped_applied';          -- 날짜가 되어 이미 단가로 반영됐다 — 그 단가는 건드리지 않는다
      elsif v_cur is distinct from it.new_price then
        v_status := 'skipped_changed';
      elsif it.old_price is null then
        execute format('delete from public.%I where id = $1', v_sched_table) using it.record_id;
        v_status := 'restored';
      else
        execute format('update public.%I set %I = $1 where id = $2', v_sched_table, v_sched_col) using it.old_price, it.record_id;
        v_status := 'restored';
      end if;
    end if;
    update public.price_change_batch_items set undo_status = v_status where id = it.id;
    if v_status = 'restored' then
      v_restored := v_restored + 1;
    else
      v_skipped := v_skipped + 1;
      v_skipped_items := v_skipped_items || jsonb_build_object('product_id', it.product_id, 'party_id', it.party_id, 'item_type', it.item_type, 'reason', v_status);
    end if;
  end loop;

  update public.price_change_batches
     set undone_at = now(), undone_by = auth.uid(), undo_restored_count = v_restored, undo_skipped_count = v_skipped
   where id = p_batch_id;
  return jsonb_build_object('restored', v_restored, 'skipped', v_skipped, 'skipped_items', v_skipped_items);
end;
$$;

revoke all on function public.undo_price_batch(uuid) from public;
grant execute on function public.undo_price_batch(uuid) to authenticated;
