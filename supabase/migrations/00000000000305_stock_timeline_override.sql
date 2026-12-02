-- 305: 재고 시간축 검사의 "관리자 예외 승인". 차단(block) 정책인 회사에서도, 관리자가 사유를 적고 짧은 시간(기본 10분) 예외를 열면 그 시간 안의 저장은
--   거절되지 않고 통과하며, 통과한 건마다 stock_timeline_events 에 policy='override' + 사유가 남는다(누가·언제·왜 예외였는지 추적).
--   승인은 회사 전체에 걸리는 시간제 열쇠라서 짧게(최대 60분) 두고, 일반 직원은 열 수 없다(is_admin).
create table public.stock_timeline_overrides (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  reason text not null check (length(btrim(reason)) >= 2),
  expires_at timestamptz not null
);
create index stock_timeline_overrides_tenant_idx on public.stock_timeline_overrides (tenant_id, expires_at desc);
alter table public.stock_timeline_overrides enable row level security;
create policy "stock_timeline_overrides_tenant_isolation" on public.stock_timeline_overrides
  as restrictive for all using (tenant_id = public.current_tenant_id()) with check (tenant_id = public.current_tenant_id());
create policy "stock_timeline_overrides_demo_isolation" on public.stock_timeline_overrides
  as restrictive for all using (is_demo = public.is_demo_actor()) with check (is_demo = public.is_demo_actor());
create policy "stock_timeline_overrides_select_authenticated" on public.stock_timeline_overrides
  for select using (auth.role() = 'authenticated');

alter table public.stock_timeline_events add column if not exists override_id uuid;
alter table public.stock_timeline_events add column if not exists override_reason text;

create or replace function public.grant_stock_timeline_override(p_reason text, p_minutes int default 10)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires timestamptz;
begin
  if not public.is_admin() then
    raise exception '관리자만 예외 승인을 할 수 있습니다.';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 2 then
    raise exception '예외 승인 사유를 적어 주세요.';
  end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 60 then
    raise exception '예외 승인 시간은 1~60분 사이로 정해 주세요.';
  end if;
  v_expires := now() + make_interval(mins => p_minutes);
  insert into public.stock_timeline_overrides (reason, expires_at) values (btrim(p_reason), v_expires);
  return v_expires;
end;
$$;
revoke all on function public.grant_stock_timeline_override(text, int) from public, anon;
grant execute on function public.grant_stock_timeline_override(text, int) to authenticated;

create or replace function public.enforce_stock_timeline()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_policy text;
  v_allow_negative boolean;
  v_today date := public.kst_today();
  v_old_delta numeric;
  v_new_delta numeric := public.stock_tx_delta(new.type, new.quantity);
  v_pt record;
  v_min record;
  v_name text;
  v_next_in date;
  v_override public.stock_timeline_overrides;
begin
  -- 정책 조회가 실패해도 재고 저장 자체를 막지 않는다(검사는 부가 안전장치).
  begin
    select coalesce(t.stock_timeline_policy, 'off'), coalesce(t.allow_negative_stock, false)
      into v_policy, v_allow_negative
    from public.tenants t where t.id = new.tenant_id;
  exception when others then
    return null;
  end;
  if v_policy is null or v_policy = 'off' or v_allow_negative then return null; end if;
  if current_setting('app.seed_mode', true) = 'on' then return null; end if;
  if public.stock_tx_is_exempt(new.type, new.reference) then return null; end if;

  if tg_op = 'UPDATE' then
    v_old_delta := public.stock_tx_delta(old.type, old.quantity);
  end if;

  for v_pt in
    select * from public.stock_change_check_points(
      case when tg_op = 'UPDATE' then old.product_id end, case when tg_op = 'UPDATE' then old.warehouse_id end,
      case when tg_op = 'UPDATE' then old.transaction_date end, v_old_delta,
      new.product_id, new.warehouse_id, new.transaction_date, v_new_delta,
      tg_op = 'INSERT'
    )
  loop
    -- 두 사람이 같은 순간에 마지막 재고를 판매하는 경우를 막는다: 이 품목·창고의 재고 행을 잠근 뒤에 계산한다(기록을 넣을 때 apply_inventory_transaction 이 이미 잠근 행이지만,
    -- 날짜만 바꾸는 수정은 재고 행을 건드리지 않으므로 여기서 한 번 더 잠근다). 잠금을 기다린 쪽은 먼저 끝난 쪽의 기록을 본 뒤에 계산한다.
    perform 1 from public.inventory i
      where i.product_id = v_pt.product_id and i.warehouse_id is not distinct from v_pt.warehouse_id
        and i.tenant_id = new.tenant_id and i.is_demo = new.is_demo
      for update;
    select * into v_min from public.stock_timeline_min(new.tenant_id, new.is_demo, v_pt.product_id, v_pt.warehouse_id, greatest(v_pt.from_date, v_today));
    if v_min.min_quantity < 0 then
      -- 관리자 예외 승인(사유 기록): 유효한 승인이 있으면 거절 대신 '예외 통과' 기록을 남기고 저장을 허용한다.
      v_override := null;
      if v_policy = 'block' then
        select * into v_override from public.stock_timeline_overrides o
          where o.tenant_id = new.tenant_id and o.is_demo = new.is_demo and o.expires_at > now()
          order by o.created_at desc limit 1;
      end if;
      if v_override.id is not null then
        insert into public.stock_timeline_events
          (tenant_id, is_demo, policy, product_id, warehouse_id, transaction_id, reference, transaction_date, min_quantity, min_date, override_id, override_reason)
        values (new.tenant_id, new.is_demo, 'override', v_pt.product_id, v_pt.warehouse_id, new.id, new.reference, new.transaction_date, v_min.min_quantity, v_min.min_date, v_override.id, v_override.reason);
      elsif v_policy = 'block' then
        select name into v_name from public.products where id = v_pt.product_id;
        -- 다음 입고 예정일 — 부족한 시점 이후 처음 들어오는 입고(수량이 늘어나는 기록)의 날짜. 없으면 입고 예정이 없다는 뜻이다.
        select min(t.transaction_date) into v_next_in
        from public.inventory_transactions t
        where t.tenant_id = new.tenant_id and t.is_demo = new.is_demo
          and t.product_id = v_pt.product_id and t.warehouse_id is not distinct from v_pt.warehouse_id
          and t.transaction_date > v_min.min_date and public.stock_tx_delta(t.type, t.quantity) > 0;
        -- 일반 raise(P0001): 이 문구가 그대로 화면에 보인다(check_violation 코드는 앱이 '허용 범위를 벗어났습니다'로 바꿔 버린다).
        raise exception '"%" 재고가 모자랍니다 (%개 부족) — %에 예상 재고가 %개가 됩니다. %',
          coalesce(v_name, '품목'), trim_scale(-v_min.min_quantity), to_char(v_min.min_date, 'YYYY-MM-DD'), trim_scale(v_min.min_quantity),
          case when v_next_in is null
               then '앞으로 들어올 입고 예정이 없습니다 — 입고 전표를 먼저 등록하거나 판매 날짜·수량을 조정해 주세요.'
               else '다음 입고 예정일은 ' || to_char(v_next_in, 'YYYY-MM-DD') || '입니다. 입고가 이미 도착했다면 입고 날짜를 실제 날짜로 고쳐 주세요.' end || ' (급하면 관리자가 예외 승인을 할 수 있습니다.)';
      else
        insert into public.stock_timeline_events
          (tenant_id, is_demo, policy, product_id, warehouse_id, transaction_id, reference, transaction_date, min_quantity, min_date)
        values (new.tenant_id, new.is_demo, v_policy, v_pt.product_id, v_pt.warehouse_id, new.id, new.reference, new.transaction_date, v_min.min_quantity, v_min.min_date);
      end if;
    end if;
  end loop;
  return null;
end;
$$;
