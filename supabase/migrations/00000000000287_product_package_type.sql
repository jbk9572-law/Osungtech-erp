-- 287: 품목마다 포장 종류(박스·포·파렛트·봉지 등)를 따로 지정할 수 있게 한다.
--      같은 KG 품목도 박스로 포장하는 것과 포로 포장하는 것이 있어서, 지금까지는 단위(리터 계열이면 포, 아니면 박스)로만 자동 결정했다.
--      null = 지정 안 함(예전 자동 규칙 그대로) — 기존 품목·기존 데이터는 하나도 바뀌지 않는다. 한 품목에 하나의 포장 종류만 둔다.
alter table public.products
  add column if not exists package_type text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_package_type_len') then
    alter table public.products
      add constraint products_package_type_len check (package_type is null or (char_length(btrim(package_type)) between 1 and 8));
  end if;
end $$;

comment on column public.products.package_type is '포장 종류(박스·포·파렛트·봉지 등, 최대 8자). null이면 단위로 자동(리터 계열 포, 그 외 박스).';
