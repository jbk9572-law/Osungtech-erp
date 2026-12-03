"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { loadProductPartyPrices } from "@/lib/party-price-actions";
import { PRICE_KIND, type PriceKind } from "@/lib/party-price-kind";
import { changePercent, formatPercent } from "@/lib/party-price-calc";
import { formatNumber } from "@/lib/format-number";
import { useRowDetail } from "@/lib/use-row-detail";
import { PriceEditModal } from "@/components/price-edit-modal";

const SHOWN_ROWS = 5;

// 품목 오른쪽 패널의 [거래처별 판매단가] / [공급처별 매입단가] 구역 — 고른 품목 한 개 분량만 서버에서 불러온다.
// 줄: 거래처 · (기본가 대비 변동 또는 예약 딱지) · 적용 단가. 편집·일괄 변경은 [단가 편집] 창(PartyPriceEditModal) 하나로 — 입력 경로를 한 곳으로 둔다.
export function PartyPriceSection({ kind, productId, productName }: { kind: PriceKind; productId: string; productName: string }) {
  const k = PRICE_KIND[kind];
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  // 저장하면 번호를 올려 같은 품목도 캐시를 건너뛰고 다시 불러온다.
  const { data, loading } = useRowDetail(`${productId}#${version}`, (key) => loadProductPartyPrices(kind, key.split("#")[0]));

  const rows = data?.rows ?? [];
  const shown = rows.slice(0, SHOWN_ROWS);
  return (
    <div className="erp-detail-side-sec">
      <h4>
        {k.partyLabel}별 {k.priceLabel}
        {data ? ` · ${formatNumber(rows.length)}곳` : ""}
      </h4>
      {loading ? (
        <p className="erp-detail-side-note">불러오는 중…</p>
      ) : !data ? (
        <p className="erp-detail-side-note">내역을 불러오지 못했습니다.</p>
      ) : rows.length === 0 ? (
        <p className="erp-detail-side-note">
          등록된 {k.priceLabel}가 없습니다.{data.basePrice != null ? ` 모든 ${k.partyLabel}에 기본가(${formatNumber(data.basePrice)})가 적용됩니다.` : ""}
        </p>
      ) : (
        <>
          {shown.map((r) => {
            const pct = changePercent(data.basePrice, r.price);
            return (
              <div key={r.partyId} className="erp-detail-side-row">
                <span>{r.partyName}</span>
                <span className="erp-detail-side-mid">
                  {r.scheduled ? <span className="erp-badge">{r.scheduled.date.slice(5).replace("-", "/")}부터</span> : pct != null ? <span className={pct > 0 ? "erp-price-up" : pct < 0 ? "erp-price-down" : undefined}>{formatPercent(pct)}</span> : null}
                </span>
                <b>{formatNumber(r.scheduled ? r.scheduled.price : (r.price ?? 0))}</b>
              </div>
            );
          })}
          {rows.length > SHOWN_ROWS && <p className="erp-detail-side-note">외 {formatNumber(rows.length - SHOWN_ROWS)}곳 — [단가 편집]에서 전체 확인</p>}
        </>
      )}
      <div className="erp-u-mt-8">
        <button type="button" className="erp-btn erp-u-w-full" onClick={() => setEditing(true)} disabled={loading || !data || !data.canEdit}>
          단가 편집 · 일괄 변경
        </button>
        {data && !data.canEdit && <p className="erp-detail-side-note">단가 편집은 관리자·매니저만 할 수 있습니다.</p>}
      </div>
      {/* 포털: 모바일 상세 시트(아래에서 올라오는 창) 안에서 열어도 편집 창이 시트에 갇히지 않게 화면 맨 위 층에 그린다. */}
      {editing && data?.canEdit && createPortal(
        <PriceEditModal
          kind={kind}
          target={{ type: "products", productIds: [productId], title: productName }}
          onClose={(changed) => {
            setEditing(false);
            if (changed) setVersion((v) => v + 1);
          }}
        />,
        document.body,
      )}
    </div>
  );
}
