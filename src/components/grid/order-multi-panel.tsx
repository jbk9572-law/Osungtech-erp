"use client";

import { GridBadge } from "@/components/grid/badge";
import { formatNumOrDash } from "@/lib/format-num-or-dash";
import { formatNumber } from "@/lib/format-number";
import { quantityLabelByUnit } from "@/lib/quantity-by-unit";
import type { OrderDetailSelection } from "@/components/grid/order-detail-panel";

// 전표형 목록(매출·매입)에서 체크를 2건 이상 했을 때 아래 패널이 보여 주는 "선택 전체" 요약.
// 한 건만 고르면 OrderBottomPanel이 그 전표 상세를 보여 주고, 여러 건을 체크하면 같은 패널 틀(erp-detail-bottom)에서
// 선택한 전표들의 품목을 한 표로 모아 보이고 합계도 선택 전체로 낸다. 반품 전표는 금액을 빼서 합산한다(전표 합계 줄과 같은 규칙).
// 매출/매입이 같이 쓴다 — 접힘 상태 기억은 OrderBottomPanel과 같은 값을 쓰도록 props로 받는다.

const MAX_DOC_NOS = 4;

function signOf(s: OrderDetailSelection): 1 | -1 {
  return s.isReturn ? -1 : 1;
}
function sumOf(s: OrderDetailSelection, key: "supplyAmount" | "taxAmount"): number {
  return signOf(s) * s.items.reduce((acc, i) => acc + i[key], 0);
}

export function OrderMultiPanel({
  selections,
  priceLabel,
  open,
  onToggle,
  onClear,
}: {
  selections: OrderDetailSelection[];
  priceLabel: string;
  open: boolean;
  onToggle: () => void;
  onClear: () => void;
}) {
  const allItems = selections.flatMap((s) => s.items);
  const supply = selections.reduce((acc, s) => acc + sumOf(s, "supplyAmount"), 0);
  const tax = selections.reduce((acc, s) => acc + sumOf(s, "taxAmount"), 0);
  const hasRemark = allItems.some((it) => !!it.remark);
  const labels = new Set(selections.map((s) => s.label));
  const partyLabel = labels.size === 1 ? selections[0].label : `거래처 ${labels.size}곳`;
  const docNos = selections.map((s) => s.docNo).filter((d): d is string | number => d != null);
  const docNoLabel =
    docNos.length > MAX_DOC_NOS ? `${docNos.slice(0, MAX_DOC_NOS).join(" · ")} 외 ${docNos.length - MAX_DOC_NOS}건` : docNos.join(" · ");
  const lineCount = allItems.length;

  return (
    <section className={`erp-detail-bottom${open ? "" : " is-collapsed"}`} aria-label="선택한 전표 합산">
      <div className="erp-detail-bottom-head">
        <div className="erp-detail-bottom-title">
          <GridBadge tone="info">선택 {selections.length}건</GridBadge>
          <b>{partyLabel}</b>
          <span className="erp-u-muted">
            {docNoLabel ? `${docNoLabel} · ` : ""}품목 {lineCount}줄 · 수량 {quantityLabelByUnit(allItems)}
          </span>
        </div>
        {!open && (
          <div className="erp-detail-bottom-sum" aria-label="금액 요약">
            <span>
              공급가 <b>{formatNumber(supply)}</b>
            </span>
            <span>
              세액 <b>{formatNumber(tax)}</b>
            </span>
            <span className="erp-detail-bottom-sum-total">
              합계 <b>{formatNumber(supply + tax)}</b>
            </span>
          </div>
        )}
        <div className="erp-detail-bottom-actions">
          <button type="button" className="erp-btn" aria-expanded={open} onClick={onToggle}>
            {open ? "접기 ▾" : "펼치기 ▴"}
          </button>
          <button type="button" className="erp-btn" onClick={onClear}>
            선택 해제
          </button>
        </div>
      </div>
      {open && (
        <div className="erp-detail-bottom-body">
          <div className="erp-grid-wrap erp-detail-bottom-items">
            <table className="erp-grid">
              <thead>
                <tr>
                  <th className="erp-col-s">전표</th>
                  <th>품목명</th>
                  <th className="erp-col-l">규격</th>
                  <th className="num erp-col-s">수량</th>
                  <th className="num erp-col-m">{priceLabel}</th>
                  <th className="num erp-col-l">금액</th>
                  {hasRemark && <th className="erp-col-l">비고</th>}
                </tr>
              </thead>
              <tbody>
                {selections.flatMap((s, si) => {
                  const sign = s.isReturn ? "-" : "";
                  const docCell = (
                    <>
                      <b>{s.docNo ?? "-"}</b>
                      {s.isReturn ? <GridBadge tone="danger">반품</GridBadge> : null}
                    </>
                  );
                  if (s.items.length === 0) {
                    return [
                      <tr key={`${si}-empty`}>
                        <td>{docCell}</td>
                        <td colSpan={hasRemark ? 6 : 5} className="erp-u-muted">
                          품목내역이 없습니다.
                        </td>
                      </tr>,
                    ];
                  }
                  return s.items.map((item, i) => (
                    <tr key={`${si}-${i}`}>
                      <td>{i === 0 ? docCell : null}</td>
                      <td>
                        {item.productLabel}
                        {item.lotNumber ? (
                          <GridBadge tone="muted" className="erp-detail-side-lot">
                            {item.lotNumber}
                          </GridBadge>
                        ) : null}
                      </td>
                      <td>{item.spec}</td>
                      <td className="num">
                        {formatNumber(item.quantity)} {item.unit ?? ""}
                      </td>
                      <td className="num">{formatNumOrDash(item.unitPrice)}</td>
                      <td className="num">
                        {sign}
                        {formatNumber(item.supplyAmount)}
                      </td>
                      {hasRemark && (
                        <td className="erp-detail-bottom-remark" title={item.remark ?? undefined}>
                          {item.remark}
                        </td>
                      )}
                    </tr>
                  ));
                })}
              </tbody>
            </table>
          </div>
          <div className="erp-detail-bottom-side">
            <div className="erp-detail-side-total">
              <div>
                <span>공급가액</span>
                <span>{formatNumber(supply)}</span>
              </div>
              <div>
                <span>세액</span>
                <span>{formatNumber(tax)}</span>
              </div>
              <div className="erp-detail-side-total-sum">
                <span>합계 ({selections.length}건)</span>
                <span>{formatNumber(supply + tax)}</span>
              </div>
            </div>
            <dl className="erp-detail-side-kv">
              {selections.map((s, si) => (
                <div key={si}>
                  <dt>{s.docNo ?? s.label}</dt>
                  <dd>{formatNumber(sumOf(s, "supplyAmount") + sumOf(s, "taxAmount"))}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </section>
  );
}
