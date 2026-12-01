import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpecLotUnitCells } from "./order-form-row-cells";

type Props = Parameters<typeof SpecLotUnitCells>[0];
const base: Props = {
  spec: "1 * 500",
  manualSpec: false,
  hasProduct: true,
  productSpec: "1 * 500",
  lotNumber: "L-1",
  unit: "EA",
  onPatch: () => {},
};
const render = (props: Partial<Props>) =>
  renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement("tr", null, createElement(SpecLotUnitCells, { ...base, ...props })))));

// 클래식 테마가 삭제돼(2026-12-01) 기본 구조가 모던(voucherLayout)이다 — 단위 칸이 따로 없고 '직접입력' 체크는 줄 끝 [⚙ 행 옵션]으로 옮겨 가 있다.
describe("SpecLotUnitCells", () => {
  it("규격·관리번호 두 칸을 그린다(단위 칸은 없다)", () => {
    expect((render({}).match(/<td/g) ?? []).length).toBe(2);
    expect(render({ unit: "ROLL" })).not.toContain(">ROLL</td>");
  });
  it("'직접입력' 체크박스는 이 칸 안에 없다(줄 끝 행 옵션으로 이동)", () => {
    expect(render({ hasProduct: true })).not.toContain("직접입력");
    expect(render({ hasProduct: false })).not.toContain("직접입력");
  });
  it("직접입력이 꺼져 있으면 규격 입력칸이 잠긴다", () => {
    expect(render({ manualSpec: false })).toContain('disabled=""');
    expect(render({ manualSpec: true })).not.toContain('disabled=""');
  });
});

import { RemarkActionCells } from "./order-form-row-cells";

describe("RemarkActionCells", () => {
  const renderCells = (canRemove: boolean) =>
    renderToStaticMarkup(
      createElement(
        "table",
        null,
        createElement(
          "tbody",
          null,
          createElement(
            "tr",
            null,
            createElement(RemarkActionCells, { remark: "메모", onRemarkChange: () => {}, onInsert: () => {}, onRemove: () => {}, canRemove }),
          ),
        ),
      ),
    );
  it("비고는 줄 끝 [✎] 버튼으로 옮겨 가 칸은 버튼 묶음 하나이고, 삽입·삭제 버튼이 있다", () => {
    const html = renderCells(true);
    expect((html.match(/<td/g) ?? []).length).toBe(1);
    expect(html).toContain("이 줄 아래에 빈 줄 삽입");
    expect(html).toContain("이 줄 삭제");
  });
  it("줄이 하나뿐이면 삭제 버튼이 잠긴다", () => {
    expect(renderCells(false)).toContain('disabled=""');
    expect(renderCells(true)).not.toContain('disabled=""');
  });
});
