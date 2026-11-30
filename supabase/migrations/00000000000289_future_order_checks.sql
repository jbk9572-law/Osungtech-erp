-- 289: "미리 입력한 전표"가 날짜가 되면 사람이 확인했다는 기록. 재고·원가 계산은 건드리지 않는다(기록만 남김).
--      목록(재고현황 위쪽)에는 "입력한 날보다 전표 날짜가 뒤였고, 그 날짜가 지났는데 아직 확인 안 된 전표"만 나온다.
create table public.future_order_checks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  order_kind text not null check (order_kind in ('sale', 'purchase')),
  order_id uuid not null,
  checked_by uuid default auth.uid(),
  checked_at timestamptz not null default now(),
  is_demo boolean not null default public.is_demo_actor(),
  unique (tenant_id, order_kind, order_id)
);
create index future_order_checks_tenant_id_idx on public.future_order_checks (tenant_id);

alter table public.future_order_checks enable row level security;

create policy "future_order_checks_tenant_isolation" on public.future_order_checks
  as restrictive for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());
create policy "future_order_checks_demo_isolation" on public.future_order_checks
  as restrictive for all
  using (is_demo = public.is_demo_actor())
  with check (is_demo = public.is_demo_actor());
create policy "future_order_checks_select_authenticated" on public.future_order_checks for select using (auth.role() = 'authenticated');
create policy "future_order_checks_insert_authenticated" on public.future_order_checks for insert with check (auth.role() = 'authenticated');
