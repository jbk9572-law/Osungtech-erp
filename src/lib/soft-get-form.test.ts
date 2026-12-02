import { describe, expect, it } from "vitest";
import { buildGetFormUrl } from "./soft-get-form";

const HERE = "https://erp.example.com/inventory/item/abc?from=2026-10-01&to=2026-10-31";

describe("모달 안 GET 폼 주소", () => {
  it("action 이 없으면 현재 경로에, 쿼리는 폼 값으로 통째로 바꾼다(기본 제출과 같음)", () => {
    expect(buildGetFormUrl("get", null, [["from", "2026-11-01"], ["to", "2026-11-30"]], HERE)).toBe("/inventory/item/abc?from=2026-11-01&to=2026-11-30");
  });
  it("action 경로·한글·빈 값·같은 이름 여러 개를 그대로 싣는다", () => {
    expect(buildGetFormUrl("GET", "/sales", [["q", "필터 지"], ["x", ""], ["s", "a"], ["s", "b"]], HERE)).toBe("/sales?q=%ED%95%84%ED%84%B0+%EC%A7%80&x=&s=a&s=b");
  });
  it("값이 하나도 없으면 ? 없이 경로만", () => {
    expect(buildGetFormUrl("get", "/sales", [], HERE)).toBe("/sales");
  });
  it("파일 값은 싣지 않는다", () => {
    expect(buildGetFormUrl("get", "/s", [["f", { name: "x" }], ["a", "1"]], HERE)).toBe("/s?a=1");
  });
  it("POST 폼·다른 출처는 건드리지 않는다(null)", () => {
    expect(buildGetFormUrl("post", "/s", [], HERE)).toBeNull();
    expect(buildGetFormUrl(null, "/s", [], HERE)).toBeNull();
    expect(buildGetFormUrl("get", "https://evil.example.org/s", [["a", "1"]], HERE)).toBeNull();
  });
  it("action 의 # 부분은 유지한다", () => {
    expect(buildGetFormUrl("get", "/s#top", [["a", "1"]], HERE)).toBe("/s?a=1#top");
  });
});
