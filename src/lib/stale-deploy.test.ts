import { describe, expect, it } from "vitest";
import { isStaleDeployError } from "@/lib/stale-deploy";

describe("옛 화면(배포 뒤) 오류 판별", () => {
  it("서버 동작을 찾지 못한 오류만 해당한다", () => {
    expect(isStaleDeployError(new Error('Server Action "70ad004f" was not found on the server. Read more: https://nextjs.org/docs/messages/failed-to-find-server-action'))).toBe(true);
    expect(isStaleDeployError(new Error("Failed to find Server Action \"abc\". This request might be from an older or newer deployment."))).toBe(true);
    expect(isStaleDeployError(new Error("연결하지 못했습니다: 부족 수량보다 많습니다"))).toBe(false);
    expect(isStaleDeployError(null)).toBe(false);
  });
});
