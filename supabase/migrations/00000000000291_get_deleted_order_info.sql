-- 291: 삭제된 매출·매입 전표의 거래처·전표번호·삭제한 사람·삭제 시각 — 감사 로그(audit_logs)가 삭제 순간의 전표 내용을 통째로 저장해 두므로 거기서 읽는다.
--      수불부·재고 입출고내역이 "(삭제된 전표)" 대신 "11/27 김준법 삭제 · 에이플랜트 · 전표 4924"처럼 설명하려고 쓴다. 데이터는 바꾸지 않는다(읽기 전용).
--      audit_logs 는 관리자만 직접 조회할 수 있으므로 security definer 로 열되, 내 회사(tenant)·내 데모 구분의 기록만 돌려주고 필요한 필드만 뽑는다.
create or replace function public.get_deleted_order_info(p_kind text, p_ids uuid[])
returns table (
  order_id uuid,
  doc_no bigint,
  party_name text,
  order_date date,
  deleted_at timestamptz,
  deleted_by_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    a.record_id,
    nullif(a.old_data->>'doc_no', '')::bigint,
    case
      when p_kind = 'sale' then (select c.name from public.customers c where c.id = nullif(a.old_data->>'customer_id', '')::uuid and c.tenant_id = a.tenant_id)
      else (select s.name from public.suppliers s where s.id = nullif(a.old_data->>'supplier_id', '')::uuid and s.tenant_id = a.tenant_id)
    end,
    coalesce(nullif(a.old_data->>'order_date', '')::date, nullif(a.old_data->>'purchase_date', '')::date),
    a.created_at,
    (select pr.full_name from public.profiles pr where pr.id = a.actor)
  from public.audit_logs a
  where auth.uid() is not null
    and a.action = 'delete'
    and a.table_name = case when p_kind = 'sale' then 'sales_orders' else 'purchase_orders' end
    and a.record_id = any(p_ids)
    and a.tenant_id = public.current_tenant_id()
    and a.is_demo = public.is_demo_actor()
$$;

revoke all on function public.get_deleted_order_info(text, uuid[]) from public;
grant execute on function public.get_deleted_order_info(text, uuid[]) to authenticated;
