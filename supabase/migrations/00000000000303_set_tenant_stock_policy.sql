-- 303: 회사별 재고 시간축 검사 정책(off/warn/block)을 플랫폼 운영자가 바꾸는 함수 — set_tenant_theme 과 같은 방식(운영자만, 회사 관리자는 tenants 를 직접 못 고친다).
--   off = 지금 동작 그대로 / warn = 저장은 허용하고 걸린 건을 stock_timeline_events 에 기록(섀도) / block = 저장 거절.
--   바꾼 사실은 변경 이력(audit)에 남도록 기존 tenants 감사 트리거에 맡긴다(별도 기록 없음).
create or replace function public.set_tenant_stock_policy(p_tenant_id uuid, p_policy text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception '플랫폼 운영자만 변경할 수 있습니다.';
  end if;
  if p_policy not in ('off', 'warn', 'block') then
    raise exception '알 수 없는 정책입니다.';
  end if;
  update public.tenants set stock_timeline_policy = p_policy where id = p_tenant_id;
  if not found then
    raise exception '회사를 찾을 수 없습니다.';
  end if;
end;
$$;

revoke all on function public.set_tenant_stock_policy(uuid, text) from public, anon;
grant execute on function public.set_tenant_stock_policy(uuid, text) to authenticated;
