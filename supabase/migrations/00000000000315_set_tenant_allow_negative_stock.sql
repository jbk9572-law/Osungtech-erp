-- 315: 회사별 "입고 전 판매 허용(음수 재고)" 스위치를 플랫폼 관리자 화면에서 켜고 끌 수 있게 한다.
--  · 266에서 만든 tenants.allow_negative_stock 은 지금까지 서비스 키·SQL 로만 바꿀 수 있었다. 재고 시간축 정책(set_tenant_stock_policy)과 같은 방식으로 화면에서 바꾼다.
--  · 플랫폼 운영자만. 바꾼 사실은 기존 tenants 감사 트리거(변경 이력)에 남는다(별도 기록 없음).
create or replace function public.set_tenant_allow_negative_stock(p_tenant_id uuid, p_allow boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception '플랫폼 운영자만 변경할 수 있습니다.';
  end if;
  if p_allow is null then
    raise exception '켜기/끄기 값이 필요합니다.';
  end if;
  update public.tenants set allow_negative_stock = p_allow where id = p_tenant_id;
  if not found then
    raise exception '회사를 찾을 수 없습니다.';
  end if;
end;
$$;

revoke all on function public.set_tenant_allow_negative_stock(uuid, boolean) from public, anon;
grant execute on function public.set_tenant_allow_negative_stock(uuid, boolean) to authenticated;
