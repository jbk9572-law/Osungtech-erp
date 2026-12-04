-- 보안 감사: 데이터 점검의 내부 함수(점검 본체·수집·날짜 묶음)는 revoke ... from public 만 해 두어 authenticated(일반 직원)가 PostgREST 로 직접 부를 수 있었다.
--  · data_check_run_internal(p_kind, p_actor): p_actor 를 위조한 점검 이력을 쌓아 120건 보관 한도로 관리자의 '바로잡기' 이력(되돌리기용 이전 값)을 밀어낼 수 있다.
--  · data_check_collect / data_check_order_date_groups: 점검 결과 상세를 그대로 돌려준다.
-- 화면이 쓰는 입구는 run_data_checks()(로그인 확인)와 관리자 전용 함수들이며, 이들은 SECURITY DEFINER 라 소유자 권한으로 내부 함수를 부르므로 이 회수에 영향이 없다.
revoke execute on function public.data_check_run_internal(text, uuid) from public, anon, authenticated;
revoke execute on function public.data_check_collect() from public, anon, authenticated;
revoke execute on function public.data_check_order_date_groups() from public, anon, authenticated;
