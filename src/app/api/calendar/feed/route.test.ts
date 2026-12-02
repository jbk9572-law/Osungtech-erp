import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// 구독 링크(토큰 → 그 회사 달력)가 토큰이 틀렸을 때·회사가 비활성화됐을 때 열리지 않는지 확인한다.
let tokenRow: { tenant_id: string; is_demo: boolean } | null = null;
let tenantRow: { name: string; disabled_at: string | null } | null = null;

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: table === "calendar_feed_tokens" ? tokenRow : tenantRow }) }),
      }),
    }),
  }),
}));
vi.mock("@/lib/calendar-data", () => ({ getCalendarItems: async () => [] }));
vi.mock("@/lib/ics", () => ({ buildIcsFeed: (_items: unknown[], name: string) => `BEGIN:VCALENDAR\nX-WR-CALNAME:${name}\nEND:VCALENDAR` }));

import { GET } from "./route";

const TOKEN = "123e4567-e89b-12d3-a456-426614174000";
const call = (token: string | null) =>
  GET(new NextRequest(`http://localhost/api/calendar/feed${token ? `?token=${token}` : ""}`));

beforeEach(() => {
  tokenRow = { tenant_id: "t1", is_demo: false };
  tenantRow = { name: "테스트회사", disabled_at: null };
});

describe("달력 구독 링크", () => {
  it("토큰이 없거나 형식이 틀리면 400", async () => {
    expect((await call(null)).status).toBe(400);
    expect((await call("abc")).status).toBe(400);
  });
  it("없는 토큰이면 404", async () => {
    tokenRow = null;
    expect((await call(TOKEN)).status).toBe(404);
  });
  it("비활성화된 회사의 링크는 열리지 않는다(404)", async () => {
    tenantRow = { name: "테스트회사", disabled_at: "2026-11-01T00:00:00Z" };
    expect((await call(TOKEN)).status).toBe(404);
  });
  it("정상 회사는 달력을 돌려준다", async () => {
    const res = await call(TOKEN);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("테스트회사 캘린더");
  });
});
