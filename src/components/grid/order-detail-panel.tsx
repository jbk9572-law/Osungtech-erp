import { quantityLabelByUnit } from "@/lib/quantity-by-unit";
import { Fragment } from "react";
import { GridBadge, type BadgeTone } from "@/components/grid/badge";
import { formatNumOrDash } from "@/lib/format-num-or-dash";
import { formatNumber } from "@/lib/format-number";

// 매출/매입 목록 화면의 마스터-디테일 레이아웃에서 공용으로 쓰는 "선택된
// 명세표의 품목내역" 패널 — 매출/매입 품목 shape이 단가 필드 이름만
// 다를(unitPrice/unitCost) 뿐 동일해서 하나로 합쳤다. 여기를 고치면
// 매출/매입 양쪽 화면에 동시에 반영된다.
export type OrderDetailItem = {
  productLabel: string;
  spec: string;
  lotNumber: string | null;
  remark: string | null;
  quantity: number;
  unit: string | null | undefined;
  unitPrice: number | null;
  supplyAmount: number;
  taxAmount: number;
  paperCalcSizeLines?: string[];
};

export type OrderDetailSelection = {
  label: string;
  /** 전표번호 — 여러 건을 체크해 합산할 때 표에서 전표를 구분한다. */
  docNo?: string | number | null;
  dateLabel: string;
  items: OrderDetailItem[];
  isReturn?: boolean;
  // 오른쪽 고정 상세 패널(OrderSidePanel)용 부가 정보 — 아코디언은 쓰지 않는다.
  meta?: { label: string; value: string }[];
  /** 제목 아래 색 칩(구분·과세·수금 상태 등) — 한눈에 전표 성격이 구분되게. */
  chips?: { tone: BadgeTone; label: string }[];
  /** 패널 윗줄 강조색 — 반품·미수처럼 주의가 필요한 전표는 danger/warn. 기본은 primary. */
  accent?: "primary" | "danger" | "warn" | "success";
  detailHref?: string;
  printHref?: string;
};

export function OrderDetailPanel({
  selection,
  priceLabel,
  emptyMessage,
}: {
  selection: OrderDetailSelection | null;
  priceLabel: string;
  emptyMessage: string;
}) {
  // 단위가 섞인 전표(ROLL+KG 등)는 숫자만 더하면 의미가 없어 단위별로 나눠 적는다.
  const totalQuantityLabel = quantityLabelByUnit(selection?.items ?? []);
  const totalSupply = selection?.items.reduce((sum, item) => sum + item.supplyAmount, 0) ?? 0;
  const totalTax = selection?.items.reduce((sum, item) => sum + item.taxAmount, 0) ?? 0;
  const sign = selection?.isReturn ? "+" : "";
  const amountSign = selection?.isReturn ? "-" : "";

  return (
    <div className="erp-detail">
      <div className="erp-detail-tabs">
        <div className="erp-detail-tab active">
          품목내역{selection ? ` — ${selection.dateLabel} ${selection.label}` : ""}
        </div>
      </div>
      <div className="erp-detail-body erp-u-p-0">
        <div className="erp-grid-wrap has-card-view">
          <table className="erp-grid">
            <thead>
              <tr>
                <th>품목명</th>
                <th>규격</th>
                <th>관리번호</th>
                <th className="num">수량</th>
                <th className="num">{priceLabel}</th>
                <th className="num">공급가액</th>
                <th className="num">세액</th>
                <th>비고</th>
              </tr>
            </thead>
            <tbody>
              {!selection || selection.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="erp-grid-empty">
                    {emptyMessage}
                  </td>
                </tr>
              ) : (
                selection.items.map((item, i) => (
                  <Fragment key={i}>
                    <tr>
                      <td>
                        {item.productLabel}
                        {!!item.paperCalcSizeLines?.length && (
                          <GridBadge tone="info" style={{ marginLeft: 6 }}>
                            계산 연결됨
                          </GridBadge>
                        )}
                      </td>
                      <td className="erp-u-muted">{item.spec}</td>
                      <td className="erp-u-muted">{item.lotNumber || "-"}</td>
                      <td
                        className="num"
                        style={selection.isReturn ? { color: "var(--erp-danger)" } : undefined}
                      >
                        {sign}
                        {formatNumber(item.quantity)} {item.unit ?? ""}
                      </td>
                      <td className="num erp-u-muted">
                        {formatNumOrDash(item.unitPrice)}
                      </td>
                      <td
                        className="num"
                        style={selection.isReturn ? { color: "var(--erp-danger)" } : undefined}
                      >
                        {amountSign}
                        {formatNumber(item.supplyAmount)}
                      </td>
                      <td
                        className="num"
                        style={{ color: selection.isReturn ? "var(--erp-danger)" : "var(--erp-text-muted)" }}
                      >
                        {amountSign}
                        {formatNumber(item.taxAmount)}
                      </td>
                      <td className="erp-u-muted">{item.remark || "-"}</td>
                    </tr>
                    {item.paperCalcSizeLines?.map((line, lineIndex) => (
                      <tr key={`size-${lineIndex}`}>
                        <td className="erp-u-muted erp-u-text-sm"
                          colSpan={8}
                          style={{ paddingLeft: 26 }}
                        >
                          ㄴ {line}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))
              )}
            </tbody>
            {selection && selection.items.length > 0 && (
              <tfoot>
                <tr className="erp-u-bold erp-u-bg-page">
                  <td colSpan={3}>합계 ({selection.items.length}건)</td>
                  <td className="num">{totalQuantityLabel}</td>
                  <td />
                  <td className="num">{formatNumber(totalSupply)}</td>
                  <td className="num">{formatNumber(totalTax)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <div className="erp-row-card-list" style={{ padding: selection && selection.items.length > 0 ? 10 : 0 }}>
          {!selection || selection.items.length === 0 ? (
            <p className="erp-grid-empty">{emptyMessage}</p>
          ) : (
            <>
              {selection.items.map((item, i) => (
                <div className="erp-row-card" key={i}>
                  <div className="erp-row-card-head">
                    <span className="erp-row-card-partner">
                      {item.productLabel}
                      {!!item.paperCalcSizeLines?.length && (
                        <GridBadge tone="info" style={{ marginLeft: 6 }}>
                          계산 연결됨
                        </GridBadge>
                      )}
                    </span>
                  </div>
                  <dl className="erp-order-item-fields">
                    <div>
                      <dt>규격</dt>
                      <dd>{item.spec || "-"}</dd>
                    </div>
                    <div>
                      <dt>관리번호</dt>
                      <dd>{item.lotNumber || "-"}</dd>
                    </div>
                    <div>
                      <dt>수량</dt>
                      <dd style={selection.isReturn ? { color: "var(--erp-danger)" } : undefined}>
                        {sign}
                        {formatNumber(item.quantity)} {item.unit ?? ""}
                      </dd>
                    </div>
                    <div>
                      <dt>{priceLabel}</dt>
                      <dd>{formatNumOrDash(item.unitPrice)}</dd>
                    </div>
                    <div>
                      <dt>공급가액</dt>
                      <dd className="erp-u-bold"
                        style={{ color: selection.isReturn ? "var(--erp-danger)" : undefined }}
                      >
                        {amountSign}
                        {formatNumber(item.supplyAmount)}
                      </dd>
                    </div>
                    <div>
                      <dt>세액</dt>
                      <dd style={{ color: selection.isReturn ? "var(--erp-danger)" : undefined }}>
                        {amountSign}
                        {formatNumber(item.taxAmount)}
                      </dd>
                    </div>
                    {item.remark && (
                      <div className="erp-u-col-all">
                        <dt>비고</dt>
                        <dd>{item.remark}</dd>
                      </div>
                    )}
                  </dl>
                  {!!item.paperCalcSizeLines?.length && (
                    <div className="erp-u-muted erp-u-mt-2 erp-u-text-xs"
                    >
                      {item.paperCalcSizeLines.map((line, lineIndex) => (
                        <div key={lineIndex}>ㄴ {line}</div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div className="erp-row-card-foot erp-u-bold">
                <span>합계 ({selection.items.length}건) · {totalQuantityLabel}</span>
                <span className="erp-row-card-amount">
                  {formatNumber(totalSupply)}원
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
