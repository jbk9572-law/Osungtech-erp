import { describe, expect, it } from "vitest";
import {
  groupProductItemsByLabel,
  buildReportDay,
  stripFilterUnitsForCopy,
  shouldStripBoxCountForCopy,
  shouldShowBoxCountOnDashboard,
  type ItemRow,
  type ProductGroup,
} from "./dashboard-calendar";

let seq = 0;
function row(overrides: Partial<ItemRow> = {}): ItemRow {
  seq += 1;
  return {
    partnerName: "명진화학",
    productName: "크라프트지 98",
    categoryName: "Material",
    sku: null,
    spec: "788*1090",
    unit: "매",
    quantity: 100,
    basePackageQty: null,
    amount: 100000,
    orderId: `order-${seq}`,
    itemId: `item-${seq}`,
    remark: null,
    isCarryover: false,
    isReturn: false,
    realDestinations: [],
    stockConsumedQuantity: 0,
    ...overrides,
  };
}

function group(items: ItemRow[]): ProductGroup {
  return { productName: items[0].productName, items };
}

describe("groupProductItemsByLabel — 카테고리 게이트", () => {
  it("Filter 카테고리면 매입 쪽 목적지 매칭을 하지 않고 한 그룹으로 합친다", () => {
    const purchased = [
      row({
        categoryName: "Filter",
        quantity: 100,
        partnerName: "분필타셈유한산업",
        realDestinations: [{ partnerName: "명진화학", quantity: 60 }],
      }),
    ];
    const groups = groupProductItemsByLabel(group(purchased), "purchase");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
  });

  it("Filter 카테고리면 매출 쪽 재고분 체크도 하지 않는다", () => {
    const sold = [row({ categoryName: "Filter", quantity: 100, stockConsumedQuantity: 100 })];
    const groups = groupProductItemsByLabel(group(sold), "sale");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
  });

  it("카테고리가 아예 없으면(null) 안전하게 미추적으로 취급한다", () => {
    const purchased = [
      row({
        categoryName: null,
        quantity: 100,
        realDestinations: [{ partnerName: "명진화학", quantity: 60 }],
      }),
    ];
    const groups = groupProductItemsByLabel(group(purchased), "purchase");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
  });

  it.each(["Paper", "Material", "Tray", "Bobbin", "Etc"])(
    "%s 카테고리는 Filter가 아니므로 추적 대상이다",
    (categoryName) => {
      const purchased = [
        row({
          categoryName,
          quantity: 100,
          realDestinations: [{ partnerName: "명진화학", quantity: 100 }],
        }),
      ];
      const groups = groupProductItemsByLabel(group(purchased), "purchase");
      expect(groups[0].label).toBe("명진화학");
    },
  );
});

describe("groupProductItemsByLabel — 매입(원재료), fifo_consumptions 기준 목적지 추적", () => {
  it("전량 한 거래처로 나갔으면 그 거래처명이 라벨이 된다", () => {
    const purchased = [
      row({
        quantity: 100,
        realDestinations: [{ partnerName: "명진화학", quantity: 100 }],
      }),
    ];
    const groups = groupProductItemsByLabel(group(purchased), "purchase");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("명진화학");
  });

  it("일부만 나가고 나머지는 재고면 거래처 그룹 + 라벨 없는 나머지 그룹으로 나뉜다(안 사라진다)", () => {
    const purchased = [
      row({ quantity: 100, realDestinations: [{ partnerName: "명진화학", quantity: 30 }] }),
    ];
    const groups = groupProductItemsByLabel(group(purchased), "purchase");
    expect(groups.map((g) => g.label)).toEqual(["명진화학", null]);
    expect(groups[0].items[0].item.quantity).toBe(30);
    expect(groups[1].items[0].item.quantity).toBe(70);
    expect(groups.every((g) => g.items.every((i) => i.note === null))).toBe(true);
  });

  it("실제 소진 기록이 없으면(fifo 미소진) 라벨 없이 그대로 보인다(\"재고용 매입\" 표기 없음)", () => {
    const purchased = [row({ quantity: 100, realDestinations: [] })];
    const groups = groupProductItemsByLabel(group(purchased), "purchase");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
    expect(groups[0].items[0].item.quantity).toBe(100);
  });
});

describe("groupProductItemsByLabel — 매출(원재료), fifo_consumptions 기준 매입처 추적", () => {
  it("오늘 산 게 없어도(전량 재고에서 출고) 매출은 라벨 없이 그대로 보인다", () => {
    const sold = [row({ quantity: 50, stockConsumedQuantity: 50 })];
    const groups = groupProductItemsByLabel(group(sold), "sale");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
    expect(groups[0].items[0].item.quantity).toBe(50);
  });

  it("당일 매입 한 곳에서 전량 커버되면 라벨 없이(출고처는 상단에 이미 있음) 한 그룹이 된다", () => {
    const sold = [row({ partnerName: "명진화학", quantity: 50, stockConsumedQuantity: 0 })];
    const groups = groupProductItemsByLabel(group(sold), "sale");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
  });

  it("당일 매입 여러 공급처에서 나눠 커버돼도 매입처별로 안 쪼개고 한 그룹으로 합친다", () => {
    // 예전엔 어느 공급처에서 얼마씩 샀는지 라벨로 쪼개 보여줬는데, 매입
    // 쪽 화면/복사에 이미 나오는 정보라 매출 쪽에서 또 밝히는 게
    // 중복이라는 지적으로 없앴다 — 매칭된 몫은 공급처 구분 없이 합친다.
    // (fifo_consumptions는 공급처를 안 가리고 매출쪽 소진량만 알려준다.)
    const sold = [row({ partnerName: "명진화학", quantity: 100, stockConsumedQuantity: 0 })];
    const groups = groupProductItemsByLabel(group(sold), "sale");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
    expect(groups[0].items.reduce((s, i) => s + i.item.quantity, 0)).toBe(100);
  });

  it("일부는 당일 매입, 나머지는 재고여도 전량이 한 그룹으로 나온다", () => {
    const sold = [row({ partnerName: "명진화학", quantity: 100, stockConsumedQuantity: 60 })];
    const groups = groupProductItemsByLabel(group(sold), "sale");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
    expect(groups[0].items.reduce((s, i) => s + i.item.quantity, 0)).toBe(100);
  });

  it("반품 건은 매입처 매칭 대상에서 제외된다", () => {
    const sold = [row({ quantity: 20, isReturn: true, stockConsumedQuantity: 0 })];
    const groups = groupProductItemsByLabel(group(sold), "sale");
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBeNull();
  });
});

describe("오늘 리포트 — 규격 줄은 입력한 순서 그대로", () => {
  const day = (items: ItemRow[]) =>
    buildReportDay(
      {
        salesCount: 0, salesTotal: 0, salesItems: [], purchaseCount: 1, purchaseTotal: 0, purchaseItems: items,
        salesPaperCalcByPartner: {}, purchasePaperCalcByPartner: {}, carryoverInSales: [], carryoverInPurchases: [],
        notes: [], calendarItems: [], todoItems: [],
      } as never,
      "모조지",
    );
  const f = (spec: string, quantity: number, productName = "P.P depth filter") => row({ partnerName: "에스엔에스필텍(주)", productName, categoryName: "Filter", spec, unit: "EA", quantity });

  it("화면 박스와 복사 글 모두 크기순이 아니라 입력 순서(250 → 125 → 500)로 나온다", () => {
    const d = day([f("1㎛ * 250mm", 400), f("1㎛ * 125mm", 200), f("0.5㎛ * 500mm", 500)]);
    expect(d.purchases[0].products[0].rows.map((r) => r.spec)).toEqual(["1㎛ * 250mm", "1㎛ * 125mm", "0.5㎛ * 500mm"]);
    const specLines = d.purchaseLines.filter((l) => l.includes(" : ")).map((l) => l.trim().split(" : ")[0]);
    expect(specLines).toEqual(["1 * 250", "1 * 125", "0.5 * 500"]);
  });

  it("같은 품명은 거래처 아래 한 번만 쓰고 품명별 합계가 유지된다", () => {
    const d = day([f("1㎛ * 250mm", 400), f("750mm", 60, "SMC A/C Filter"), f("1㎛ * 125mm", 200)]);
    expect(d.purchaseLines.filter((l) => l.includes("P.P depth filter"))).toHaveLength(1);
    expect(d.purchaseLines.some((l) => l.includes("합계 - 600"))).toBe(true);
  });
});

describe("오늘 리포트 복사 글 — 이월·반품 딱지는 그 전표 수량에만 붙는다", () => {
  const day = (items: ItemRow[]) =>
    buildReportDay(
      {
        salesCount: 2, salesTotal: 0, salesItems: items, purchaseCount: 0, purchaseTotal: 0, purchaseItems: [],
        salesPaperCalcByPartner: {}, purchasePaperCalcByPartner: {}, carryoverInSales: [], carryoverInPurchases: [],
        notes: [], calendarItems: [], todoItems: [],
      } as never,
      "모조지",
    );
  const m = (quantity: number, o: Partial<ItemRow> = {}) =>
    row({ partnerName: "케이아이솔루션(주)", productName: "Micro Filter", categoryName: "Filter", spec: "1㎛ * 250mm", unit: "EA", quantity, ...o });

  it("같은 규격이라도 이월 전표와 오늘 전표는 따로 적고, 이월 딱지는 이월 쪽에만 붙는다", () => {
    const d = day([m(450, { isCarryover: true }), m(150)]);
    const lines = d.salesLines.filter((l) => l.includes(" : "));
    expect(lines).toHaveLength(2);
    expect(lines.find((l) => l.includes("450"))).toContain("(이월)");
    expect(lines.find((l) => l.includes("150"))).not.toContain("(이월)");
    expect(d.salesLines.some((l) => l.includes("합계 - 600"))).toBe(true);
  });

  it("같은 규격의 반품은 정상 건과 합치지 않는다", () => {
    const d = day([m(10), m(3, { isReturn: true })]);
    const lines = d.salesLines.filter((l) => l.includes(" : "));
    expect(lines).toHaveLength(2);
    expect(lines.find((l) => l.includes(" 3 "))).toContain("(반품)");
  });
});

describe("stripFilterUnitsForCopy", () => {
  it("Filter 카테고리 규격에서 단위 기호(㎛/mm)를 뺀다", () => {
    expect(stripFilterUnitsForCopy("1㎛ * 250mm", "Filter")).toBe("1 * 250");
    expect(stripFilterUnitsForCopy("G1㎛ * 250mm", "Filter")).toBe("G1 * 250");
  });

  it("Filter가 아닌 카테고리는 그대로 둔다", () => {
    expect(stripFilterUnitsForCopy("1㎛ * 250mm", "Material")).toBe("1㎛ * 250mm");
    expect(stripFilterUnitsForCopy("1㎛ * 250mm", null)).toBe("1㎛ * 250mm");
  });
});

describe("shouldStripBoxCountForCopy", () => {
  it("신일베스텍/(주)에이티씨/(주)타이거일렉/WOTE/이온하이텍/태창은 품목/카테고리 상관없이 항상 뺀다", () => {
    expect(shouldStripBoxCountForCopy("신일베스텍", "ANYTHING", "Paper")).toBe(true);
    expect(shouldStripBoxCountForCopy("신일베스텍", null, null)).toBe(true);
    expect(shouldStripBoxCountForCopy("(주)에이티씨", "ANYTHING", "Paper")).toBe(true);
    expect(shouldStripBoxCountForCopy("(주)타이거일렉", null, null)).toBe(true);
    expect(shouldStripBoxCountForCopy("WOTE", null, null)).toBe(true);
    expect(shouldStripBoxCountForCopy("이온하이텍", null, null)).toBe(true);
    expect(shouldStripBoxCountForCopy("태창", null, null)).toBe(true);
  });

  it("품목명에 크라프트지/모조지/아트지/무진지가 들어가면 거래처 상관없이 항상 뺀다", () => {
    expect(shouldStripBoxCountForCopy("명진화학", null, null, "크라프트지 120g")).toBe(true);
    expect(shouldStripBoxCountForCopy("명진화학", null, null, "모조지 100")).toBe(true);
    expect(shouldStripBoxCountForCopy("명진화학", null, null, "아트지")).toBe(true);
    expect(shouldStripBoxCountForCopy("명진화학", null, null, "무진지")).toBe(true);
    expect(shouldStripBoxCountForCopy("명진화학", null, null, "필터원단")).toBe(false);
    expect(shouldStripBoxCountForCopy("명진화학", null, null, null)).toBe(false);
  });

  it("나영식테크는 SKU가 ST1/FM이거나 카테고리가 Bobbin일 때만 뺀다", () => {
    expect(shouldStripBoxCountForCopy("나영식테크", "ST1", "Paper")).toBe(true);
    expect(shouldStripBoxCountForCopy("나영식테크", "fm", "Paper")).toBe(true); // 대소문자 무관
    expect(shouldStripBoxCountForCopy("나영식테크", "OTHER", "Bobbin")).toBe(true);
    expect(shouldStripBoxCountForCopy("나영식테크", "OTHER", "bobbin")).toBe(true); // 카테고리 대소문자 무관
    expect(shouldStripBoxCountForCopy("나영식테크", "OTHER", "Paper")).toBe(false);
  });

  it("다른 거래처는 항상 그대로 둔다", () => {
    expect(shouldStripBoxCountForCopy("명진화학", "ST1", "Bobbin")).toBe(false);
  });
});

describe("shouldShowBoxCountOnDashboard", () => {
  it("품목명에 크라프트지/모조지/아트지/무진지/내층간지가 들어가면 뺀다", () => {
    expect(shouldShowBoxCountOnDashboard("크라프트지 98", "Paper")).toBe(false);
    expect(shouldShowBoxCountOnDashboard("모조지 100", "Paper")).toBe(false);
    expect(shouldShowBoxCountOnDashboard("아트지", "Paper")).toBe(false);
    expect(shouldShowBoxCountOnDashboard("무진지", "Paper")).toBe(false);
    expect(shouldShowBoxCountOnDashboard("내층 무진지", "Paper")).toBe(false);
    expect(shouldShowBoxCountOnDashboard("내층간지", "Paper")).toBe(false);
  });

  it("카테고리가 Material이면 품목명과 무관하게 뺀다(대소문자 무관)", () => {
    expect(shouldShowBoxCountOnDashboard("Micro Filter", "Material")).toBe(false);
    expect(shouldShowBoxCountOnDashboard("Micro Filter", "MATERIAL")).toBe(false);
  });

  it("그 외 품목/카테고리는 그대로 보여준다", () => {
    expect(shouldShowBoxCountOnDashboard("Cover tape", "Tray")).toBe(true);
    expect(shouldShowBoxCountOnDashboard("KD240BI", null)).toBe(true);
  });
});
