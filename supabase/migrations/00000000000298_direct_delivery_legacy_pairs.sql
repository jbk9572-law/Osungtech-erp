-- 298: 옛 직납(묶음 번호가 생기기 전 '매입+매출 동시등록')의 짝 전표를 찾아 묶음 번호를 붙인다.
--   옛 직납은 한 거래(트랜잭션)에서 두 전표를 만들어서 두 전표의 created_at이 마이크로초까지 같다.
--   작성자·창고가 같고, 매출 품목이 모두 그 매입 품목에 들어 있으며, 서로 1:1일 때만 '확실'로 본다.
--   한쪽이 둘 이상과 맞으면(일괄 가져오기 등) '애매'로 남기고 건드리지 않는다.
--   미리보기(읽기 전용)와 적용(관리자 전용, 이력 남김)을 나눈다. 재고·금액·원가는 바꾸지 않고 묶음 번호만 붙인다.

create or replace function public.direct_group_legacy_candidates()
returns table (
  c_purchase_id uuid, c_sale_id uuid, c_purchase_doc_no bigint, c_sale_doc_no bigint,
  c_created_at timestamptz, c_status text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
begin
  if auth.uid() is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  if not public.is_admin() then
    raise exception '관리자만 볼 수 있습니다.';
  end if;

  return query
  with pairs as (
    select po.id as pid, so.id as sid, po.doc_no as pdoc, so.doc_no as sdoc, po.created_at as at
    from public.purchase_orders po
    join public.sales_orders so
      on so.tenant_id = po.tenant_id
     and so.created_at = po.created_at
     and so.created_by is not distinct from po.created_by
     and so.warehouse_id is not distinct from po.warehouse_id
    where po.tenant_id = v_tenant and po.is_demo = v_demo and so.is_demo = v_demo
      and po.direct_group_id is null and so.direct_group_id is null
      and not so.is_return and not so.is_carryover and not po.is_carryover
      and exists (select 1 from public.sales_order_items si where si.sales_order_id = so.id)
      and exists (select 1 from public.purchase_order_items pi where pi.purchase_order_id = po.id)
      -- 매출 품목이 모두 그 매입 품목에 들어 있어야 한다(이름만 적은 줄은 품목 비교가 안 되므로 '없음'으로 본다).
      and not exists (
        select 1 from public.sales_order_items si
        where si.sales_order_id = so.id
          and (si.product_id is null
               or not exists (select 1 from public.purchase_order_items pi
                              where pi.purchase_order_id = po.id and pi.product_id = si.product_id))
      )
  ), counted as (
    select p.*,
           count(*) over (partition by p.pid) as pc,
           count(*) over (partition by p.sid) as sc
    from pairs p
  )
  select c.pid, c.sid, c.pdoc, c.sdoc, c.at,
         case when c.pc = 1 and c.sc = 1 then 'match' else 'ambiguous' end
  from counted c
  order by c.at, c.pdoc;
end;
$$;

create or replace function public.apply_direct_group_legacy()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_demo boolean := public.is_demo_actor();
  r record;
  v_group uuid;
  v_n integer;
  v_done integer := 0;
  v_details jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception '인증되지 않은 요청입니다.';
  end if;
  if not public.is_admin() then
    raise exception '관리자만 실행할 수 있습니다.';
  end if;

  for r in select * from public.direct_group_legacy_candidates() where c_status = 'match' loop
    v_group := gen_random_uuid();
    -- 그 사이 한쪽이 바뀌었으면(이미 묶였거나 지워짐) 둘 다 붙은 경우에만 센다.
    update public.purchase_orders set direct_group_id = v_group
      where id = r.c_purchase_id and tenant_id = v_tenant and is_demo = v_demo and direct_group_id is null;
    get diagnostics v_n = row_count;
    if v_n = 1 then
      update public.sales_orders set direct_group_id = v_group
        where id = r.c_sale_id and tenant_id = v_tenant and is_demo = v_demo and direct_group_id is null;
      get diagnostics v_n = row_count;
      if v_n = 0 then
        update public.purchase_orders set direct_group_id = null where id = r.c_purchase_id;
      else
        v_done := v_done + 1;
        v_details := v_details || jsonb_build_object(
          'key', 'direct_group_legacy', 'ref_id', r.c_sale_id, 'label', '매입 #' || coalesce(r.c_purchase_doc_no::text, '?') || ' ↔ 매출 #' || coalesce(r.c_sale_doc_no::text, '?'),
          'detail', '옛 직납 짝 묶음 번호 부여', 'rows', 2
        );
      end if;
    end if;
  end loop;

  insert into public.data_check_runs (tenant_id, trigger_kind, run_by, check_count, summary, details, note)
  values (v_tenant, 'fix', auth.uid(), 0, '[]'::jsonb, v_details, '옛 직납 짝 ' || v_done || '쌍에 묶음 번호 부여');

  return v_done;
end;
$$;

revoke all on function public.direct_group_legacy_candidates() from public, anon;
revoke all on function public.apply_direct_group_legacy() from public, anon;
grant execute on function public.direct_group_legacy_candidates() to authenticated;
grant execute on function public.apply_direct_group_legacy() to authenticated;
