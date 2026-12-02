-- 304: 음수 재고 가드(266)의 합계 검사를, 시간축 검사(301)가 block 인 회사에서는 시간축 쪽에 맡긴다. 다른 회사(off/warn)는 지금과 완전히 같다.
--      같은 규칙을 더 정확하게(날짜 포함) 트랜잭션 끝에서 한 번만 검사하므로, 거절 문구가 하나로 통일되고 전표 수정 중간 상태 때문에 거절되는 일이 없다.

create or replace function public.apply_inventory_transaction()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  delta numeric;
  v_new_qty numeric;
  v_name text;
  v_allow boolean;
  v_sandbox boolean;
  v_policy text;
begin
  delta := case
    when new.type = 'out' then -abs(new.quantity)
    else new.quantity
  end;

  update public.inventory
  set quantity = quantity + delta, updated_at = now()
  where product_id = new.product_id
    and warehouse_id = new.warehouse_id
    and is_demo = new.is_demo
    and tenant_id = new.tenant_id
  returning quantity into v_new_qty;

  if not found then
    insert into public.inventory (product_id, warehouse_id, quantity, is_demo, tenant_id, updated_at)
    values (new.product_id, new.warehouse_id, delta, new.is_demo, new.tenant_id, now())
    returning quantity into v_new_qty;
  end if;

  if delta < 0 and v_new_qty < 0 then
    select coalesce(allow_negative_stock, false), coalesce(is_sandbox, false), coalesce(stock_timeline_policy, 'off') into v_allow, v_sandbox, v_policy
    from public.tenants where id = new.tenant_id;
    -- 샌드박스 더미 데이터 생성 함수는 일부러 재고 부족 같은 경계 상황을 만든다 — 그 함수 안(app.seed_mode)에서만 샌드박스 회사에 한해 허용.
    if v_sandbox and current_setting('app.seed_mode', true) = 'on' then
      v_allow := true;
    end if;
    -- 재고 시간축 검사(301)가 block 인 회사는 같은 규칙(합계 포함)을 트랜잭션 끝에서 날짜까지 보고 더 정확한 안내 문구로 검사한다 — 전표 기록은 그쪽에 맡긴다.
    -- (전표 수정은 되돌림 → 새 기록 순서로 여러 번 쓰므로 중간 합계가 아니라 최종 상태를 보는 편이 맞다.) 재고실사·수기 조정은 시간축 검사에서 제외라 여기서 계속 합계로 막는다.
    if v_policy = 'block' and not public.stock_tx_is_exempt(new.type, new.reference) then
      return new;
    end if;
    if not coalesce(v_allow, false) then
      select name into v_name from public.products where id = new.product_id;
      raise exception '"%" 재고가 부족합니다. (이 창고 현재 %, 차감 %)',
        coalesce(v_name, '품목'), v_new_qty - delta, -delta;
    end if;
  end if;

  return new;
end;
$$;
