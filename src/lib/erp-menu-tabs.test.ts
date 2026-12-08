import { describe, expect, it } from "vitest";
import { MENU_GROUPS, menuTabsFor } from "./erp-menu";

// 재고관리 탭은 트리 메뉴 정의에서만 나온다 — 트리와 같은 이름·순서, 소속 화면 어디서나 같은 줄, 묶음 안 화면은 둘째 줄.
const inv = MENU_GROUPS.find((g) => g.label === "재고관리")!;

describe("메뉴 묶음 탭(menuTabsFor)", () => {
  it("첫째 줄은 트리의 보이는 항목과 이름·순서가 같다", () => {
    const tabs = menuTabsFor("/inventory")!;
    expect(tabs.top.map((t) => t.label)).toEqual(inv.items.filter((i) => !i.hidden).map((i) => i.label));
    expect(tabs.top.find((t) => t.active)?.label).toBe("재고현황");
    expect(tabs.sub).toBeNull();
  });
  it("재고 정리 묶음: 입고 전 출고 | 입고분 정합 | 데이터 점검 — 어느 화면이든 첫째 줄은 '재고 정리'가 켜진다", () => {
    for (const [path, sub] of [["/inventory/shortfalls", "입고 전 출고"], ["/inventory/reconcile", "입고분 정합"], ["/inventory/data-check", "데이터 점검"]] as const) {
      const tabs = menuTabsFor(path)!;
      expect(tabs.top.find((t) => t.active)?.label).toBe("재고 정리");
      expect(tabs.sub?.map((t) => t.label)).toEqual(["입고 전 출고", "입고분 정합", "데이터 점검"]);
      expect(tabs.sub?.find((t) => t.active)?.label).toBe(sub);
    }
  });
  it("재고 실사 묶음: QR 자동실사·QR 라벨 인쇄가 둘째 줄", () => {
    for (const [path, sub] of [["/inventory/count", "재고 실사"], ["/inventory/count/scan", "QR 자동실사"], ["/inventory/qr-labels", "QR 라벨 인쇄"]] as const) {
      const tabs = menuTabsFor(path)!;
      expect(tabs.top.find((t) => t.active)?.label).toBe("재고 실사");
      expect(tabs.sub?.find((t) => t.active)?.label).toBe(sub);
    }
  });
  it("묶음 소속 화면(품목관리·창고 이동 이력·상세)에서도 탭이 나오고 알맞은 탭이 켜진다", () => {
    expect(menuTabsFor("/products")!.top.find((t) => t.active)?.label).toBe("품목관리");
    expect(menuTabsFor("/inventory/transfers")!.top.find((t) => t.active)?.label).toBe("창고");
    expect(menuTabsFor("/inventory/item/abc")!.top.find((t) => t.active)?.label).toBe("재고현황");
  });
  it("인쇄 화면과 묶음 밖 화면에는 탭이 없다", () => {
    expect(menuTabsFor("/inventory/count/print")).toBeNull();
    expect(menuTabsFor("/sales")).toBeNull();
    expect(menuTabsFor("/dashboard")).toBeNull();
  });
  it("묶음 안 숨김 화면의 tabLabel 은 모두 보이는 대표 항목(subTabLabel 보유)을 가리킨다", () => {
    for (const g of MENU_GROUPS) {
      for (const i of g.items.filter((x) => x.tabLabel)) {
        const parent = g.items.find((p) => p.href === i.showAs);
        expect(parent && !parent.hidden && parent.subTabLabel, `${i.label} → ${i.showAs}`).toBeTruthy();
      }
    }
  });
});
