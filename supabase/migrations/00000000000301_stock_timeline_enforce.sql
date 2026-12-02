-- 301: 재고 시간축 검사(저장 단계) — 회사별 정책으로 켜고 끈다. 기본값 'off' = 지금 동작 그대로(아무것도 바뀌지 않는다).
--   규칙: "이 기록이 재고를 줄이는 것이라면, 그 날짜(오늘보다 이전이면 오늘) 이후 어느 날도 예상 재고가 0 아래로 내려가면 안 된다."
--     · 미래 날짜 입고는 그날이 되어야 재고다(입고 예정분으로 오늘 판매를 저장할 수 없다). 약속된 미래 판매는 이미 기록이라 그 뒤의 예상 재고를 줄인다.
--     · 과거 날짜 기록은 '오늘 이후'의 재고만 본다 — 늦게 입력한 과거 전표의 순서 문제(입고를 나중에 적음)로 막히지 않게.
--   정책(tenants.stock_timeline_policy): off(검사 안 함) / warn(저장은 허용, 걸린 건을 기록) / block(저장 거절).
--     tenants.allow_negative_stock = true 인 회사(입고 전 판매 업종)는 정책과 상관없이 검사하지 않는다(기존 스위치와 호환).
--   검사 시점: 트랜잭션이 끝날 때(DEFERRABLE INITIALLY DEFERRED 제약 트리거) — 전표 수정은 "되돌림 기록 → 새 기록" 순서로 여러 번 쓰므로, 중간 상태가 아니라 최종 상태만 본다.
--   제외: 수기 재고조정('재고조정')·재고실사(stock_count:…)는 실제 수량을 알리는 기록이라 막지 않는다. 전표 되돌림·창고 이동·반출·생산은 검사한다.
--   샌드박스 더미 생성(app.seed_mode)에서는 검사하지 않는다(266과 같다).
--   알려진 한계(뒤 단계에서 다룬다):
--     · 백업 복원(settings/backup)은 500행씩 따로 저장하므로, 정책이 block 이면 입고보다 출고가 먼저 들어간 묶음이 일시적으로 걸릴 수 있다 → 복원 때는 검사를 건너뛰는 경로가 필요하다.
--     · 두 전표가 서로 다른 순서로 같은 재고 행들을 잠그면 교착(deadlock)이 날 수 있다(한쪽은 오류로 끝난다). 기존 합계 가드도 같은 성질이다.
--     · (기존 문제) 재고실사의 확정 수량 counted_absolute_quantity 는 정수 열이라 소수 수량(kg 등) 실사 기준값이 반올림된다 — 시험(소수 실사)으로 먼저 재현한 뒤 고친다.

alter table public.tenants add column if not exists stock_timeline_policy text not null default 'off';
alter table public.tenants drop constraint if exists tenants_stock_timeline_policy_check;
alter table public.tenants add constraint tenants_stock_timeline_policy_check check (stock_timeline_policy in ('off', 'warn', 'block'));

-- 걸린 건의 기록(warn 정책의 '막았다면 걸렸을 건' + block 정책의 거절 기록은 예외로 사라지므로 warn 전용). 운영 영향 측정·통계의 원자료.
create table public.stock_timeline_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  is_demo boolean not null default public.is_demo_actor(),
  created_at timestamptz not null default now(),
  policy text not null,
  product_id uuid,
  warehouse_id uuid,
  transaction_id uuid,
  reference text,
  transaction_date date,
  min_quantity numeric not null,
  min_date date not null
);
create index stock_timeline_events_tenant_created_idx on public.stock_timeline_events (tenant_id, created_at desc);

alter table public.stock_timeline_events enable row level security;
create policy "stock_timeline_events_tenant_isolation" on public.stock_timeline_events
  as restrictive for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());
create policy "stock_timeline_events_demo_isolation" on public.stock_timeline_events
  as restrictive for all
  using (is_demo = public.is_demo_actor())
  with check (is_demo = public.is_demo_actor());
-- 읽기만 열어 둔다(쓰기는 아래 security definer 트리거 함수로만).
create policy "stock_timeline_events_select_authenticated" on public.stock_timeline_events
  for select using (auth.role() = 'authenticated');

-- 기록 하나(입출고 한 줄)가 재고에 더하는 값 — apply_inventory_transaction, get_stock_as_of 와 같은 규칙.
create or replace function public.stock_tx_delta(p_type text, p_quantity numeric)
returns numeric
language sql
immutable
as $$ select case when p_type = 'out' then -abs(p_quantity) else p_quantity end $$;

-- 이 기록이 시간축 검사에서 제외되는 '실제 수량을 알리는' 기록인가(수기 재고조정·재고실사).
create or replace function public.stock_tx_is_exempt(p_type text, p_reference text)
returns boolean
language sql
immutable
as $$ select p_type = 'adjustment' and (p_reference is null or p_reference = '재고조정' or p_reference like 'stock_count:%') $$;

-- 변경이 어느 시점의 재고를 줄이는가 — (품목·창고·날짜) 구간 목록으로 돌려준다. 줄이지 않는 변경은 행이 없다.
--   삽입: 새 기록이 음수면 (새 키, 새 날짜~).  수정: 같은 키면 f(t) = 새값×[t≥새날짜] − 옛값×[t≥옛날짜] 가 어디서든 음수가 될 때만, 키가 바뀌면 옛 키(옛값이 양수였다면)와 새 키(새값이 음수라면) 각각.
create or replace function public.stock_change_check_points(
  p_old_product uuid, p_old_warehouse uuid, p_old_date date, p_old_delta numeric,
  p_new_product uuid, p_new_warehouse uuid, p_new_date date, p_new_delta numeric,
  p_is_insert boolean
)
returns table (product_id uuid, warehouse_id uuid, from_date date)
language plpgsql
immutable
as $$
begin
  if p_is_insert then
    if p_new_delta < 0 then
      return query select p_new_product, p_new_warehouse, p_new_date;
    end if;
    return;
  end if;

  if p_old_product is not distinct from p_new_product and p_old_warehouse is not distinct from p_new_warehouse then
    -- 같은 품목·창고: 날짜·수량만 바뀜
    if p_new_date = p_old_date then
      if p_new_delta < p_old_delta then return query select p_new_product, p_new_warehouse, p_new_date; end if;
    elsif p_new_date < p_old_date then
      -- [새날짜, 옛날짜) 구간은 +새값, 그 뒤는 새값−옛값
      if p_new_delta < 0 or p_new_delta < p_old_delta then return query select p_new_product, p_new_warehouse, p_new_date; end if;
    else
      -- [옛날짜, 새날짜) 구간은 −옛값, 그 뒤는 새값−옛값
      if p_old_delta > 0 or p_new_delta < p_old_delta then return query select p_new_product, p_new_warehouse, p_old_date; end if;
    end if;
  else
    if p_old_delta > 0 then return query select p_old_product, p_old_warehouse, p_old_date; end if;
    if p_new_delta < 0 then return query select p_new_product, p_new_warehouse, p_new_date; end if;
  end if;
end;
$$;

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
      if v_policy = 'block' then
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
               else '다음 입고 예정일은 ' || to_char(v_next_in, 'YYYY-MM-DD') || '입니다. 입고가 이미 도착했다면 입고 날짜를 실제 날짜로 고쳐 주세요.' end;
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

revoke all on function public.enforce_stock_timeline() from public, anon, authenticated;

drop trigger if exists stock_timeline_enforce on public.inventory_transactions;
create constraint trigger stock_timeline_enforce
  after insert or update on public.inventory_transactions
  deferrable initially deferred
  for each row execute function public.enforce_stock_timeline();
