import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, latestFunctionSql, type Harness } from "./pg-harness";

// 마이그레이션 315 — 회사별 "입고 전 판매 허용" 스위치는 플랫폼 운영자만 바꾼다. 회사 관리자·직원, 다른 회사 사람은 못 바꾼다.
let h: Harness;
let operator: string;

beforeEach(async () => {
  h = await createHarness();
  operator = crypto.randomUUID();
  await h.db.exec(`
    alter table public.tenants add column if not exists allow_negative_stock boolean not null default false;
    create table public.platform_admins (user_id uuid primary key);
    create or replace function public.is_platform_admin() returns boolean language sql stable as $$ select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;
    insert into public.platform_admins (user_id) values ('${operator}');
  `);
  await h.db.exec(latestFunctionSql("set_tenant_allow_negative_stock"));
}, 60000);

const flag = async () => (await h.db.query<{ v: boolean }>(`select allow_negative_stock as v from public.tenants where id = $1`, [h.ids.tenant])).rows[0].v;
const setFlag = (tenant: string, allow: boolean | null) => h.db.query(`select public.set_tenant_allow_negative_stock($1, $2)`, [tenant, allow]);

describe("입고 전 판매 허용 스위치(315)", () => {
  it("플랫폼 운영자는 켜고 끌 수 있다", async () => {
    await h.as(operator);
    await setFlag(h.ids.tenant, true);
    expect(await flag()).toBe(true);
    await setFlag(h.ids.tenant, false);
    expect(await flag()).toBe(false);
  });
  it("회사 직원·회사 관리자는 못 바꾼다(자기 회사여도)", async () => {
    await h.as(h.ids.staff);
    await expect(setFlag(h.ids.tenant, true)).rejects.toThrow(/플랫폼 운영자만/);
    await h.as(h.ids.admin);
    await expect(setFlag(h.ids.tenant, true)).rejects.toThrow(/플랫폼 운영자만/);
    expect(await flag()).toBe(false);
  });
  it("없는 회사·빈 값은 거절한다", async () => {
    await h.as(operator);
    await expect(setFlag("00000000-0000-0000-0000-000000000009", true)).rejects.toThrow(/회사를 찾을 수 없습니다/);
    await expect(setFlag(h.ids.tenant, null)).rejects.toThrow(/켜기\/끄기/);
  });
  it("한 회사만 바뀌고 다른 회사는 그대로다", async () => {
    const other = crypto.randomUUID();
    await h.db.exec(`insert into public.tenants (id) values ('${other}')`);
    await h.as(operator);
    await setFlag(h.ids.tenant, true);
    expect((await h.db.query<{ v: boolean }>(`select allow_negative_stock as v from public.tenants where id = $1`, [other])).rows[0].v).toBe(false);
  });
});
