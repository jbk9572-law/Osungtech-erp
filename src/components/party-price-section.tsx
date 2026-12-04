"use client";

import { useState } from "react";
import { loadProductPartyPrices } from "@/lib/party-price-actions";
import { PRICE_KIND, type PriceKind } from "@/lib/party-price-kind";
import { changePercent, formatPercent } from "@/lib/party-price-calc";
import { formatNumber } from "@/lib/format-number";
import { useRowDetail } from "@/lib/use-row-detail";
import { PriceManageModal } from "@/components/price-manage-modal";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

const SHOWN_ROWS = 5;

// 품목 오른쪽 패널의 [거래처별 판매단가] / [공급처별 매입단가] 구역 — 고른 품목 한 개 분량만 서버에서 불러온다. 줄: 거래처 · (기본가 대비 변동 또는 예약 딱지) · 적용 단가.
// 편집·이력은 구역마다 버튼을 두지 않고, 두 구역 아래의 [단가 관리] 버튼 하나(ProductPriceBlock)로 한다 — 진입점을 하나로.
export function PartyPriceSection({ kind, productId, version }: { kind: PriceKind; productId: string; version: number }) {
  const k = PRICE_KIND[kind];
  // 저장하면 version 이 올라가 같은 품목도 캐시를 건너뛰고 다시 불러온다.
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
          {rows.length > SHOWN_ROWS && <p className="erp-detail-side-note">외 {formatNumber(rows.length - SHOWN_ROWS)}곳 — [단가 관리]에서 전체 확인</p>}
        </>
      )}
    </div>
  );
}

/** 품목 패널의 단가 묶음 — 판매단가·매입단가 두 구역 + [단가 관리] 버튼 하나. 저장 뒤에는 두 구역을 다시 불러온다. */
export function ProductPriceBlock({ productId, productName, canEdit }: { productId: string; productName: string; canEdit: boolean }) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  return (
    <>
      <PartyPriceSection kind="customer" productId={productId} version={version} />
      <PartyPriceSection kind="supplier" productId={productId} version={version} />
      <div className="erp-detail-side-sec">
        <button type="button" className="erp-btn erp-btn-primary erp-u-w-full" onClick={() => setOpen(true)}>
          단가 관리
        </button>
        <p className="erp-detail-side-note">{canEdit ? "판매·매입 단가 변경과 변경 이력은 이 창 하나에서 합니다." : "단가 변경은 관리자·매니저만 할 수 있습니다. 변경 이력은 볼 수 있습니다."}</p>
      </div>
      {/* 포털: 모바일 상세 시트(아래에서 올라오는 창) 안에서 열어도 창이 시트에 갇히지 않게 화면 맨 위 층에 그린다. */}
      {open &&
        createPortal(
          <PriceManageModal
            target={{ type: "products", productIds: [productId], title: productName }}
            kinds={["customer", "supplier"]}
            initialTab={canEdit ? "customer" : "history"}
            canEdit={canEdit}
            onClose={(changed) => {
              setOpen(false);
              if (changed) {
                setVersion((v) => v + 1);
                router.refresh(); // 목록의 기본 판매가 열도 새로 받는다
              }
            }}
          />,
          document.body,
        )}
    </>
  );
}
