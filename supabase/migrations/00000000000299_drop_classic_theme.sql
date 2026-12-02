-- 299: 클래식 테마 삭제(사용자 결정 2026-12-01) — 모든 회사를 모던(grid-modern)으로 옮기고 기본값도 모던으로 바꾼다.
--   (1) 명세표 인쇄 서식: 클래식 회사는 '지정 안 함(NULL)'일 때 클래식 규칙(엔택스 회사 = B·A형, 그 외 = 엘보닉스 A형만)으로 인쇄하고 있었다.
--       모던으로 옮기면 기본 규칙이 달라져(기본 서식·선택지) 인쇄물이 바뀌므로, 옮기기 전에 지금 규칙 그대로 목록을 명시해 고정한다.
--       (엔택스 서식 회사 slug 목록은 src/lib/invoice-form.ts 의 ENTAX_FORM_TENANT_SLUGS 와 같다.)
--   (2) 테마: classic-light → grid-modern, 기본값·허용값·set_tenant_theme 허용 목록 정리.

update public.tenants
  set allowed_invoice_forms = case when slug = 'osungtech' then array['B', 'A']::text[] else array['N']::text[] end
  where theme = 'classic-light' and allowed_invoice_forms is null;

alter table public.tenants
  drop constraint if exists tenants_theme_check;

update public.tenants
  set theme = 'grid-modern'
  where theme = 'classic-light';

alter table public.tenants
  alter column theme set default 'grid-modern';

alter table public.tenants
  add constraint tenants_theme_check check (theme in ('grid-modern', 'grid-modern2'));

create or replace function public.set_tenant_theme(p_tenant_id uuid, p_theme text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception '플랫폼 운영자만 변경할 수 있습니다.';
  end if;
  if p_theme not in ('grid-modern', 'grid-modern2') then
    raise exception '알 수 없는 테마입니다.';
  end if;
  update public.tenants set theme = p_theme where id = p_tenant_id;
end;
$$;

revoke all on function public.set_tenant_theme(uuid, text) from public;
grant execute on function public.set_tenant_theme(uuid, text) to authenticated;
