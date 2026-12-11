"use client";

import { PAIR_LABELS, VOUCHER_COMMON_CAPTION, VOUCHER_COMMON_HINT, VOUCHER_LABELS } from "@/lib/voucher-labels";

/**
 * 동시등록(매입+매출) 전표 머리의 작은 제목 3개: 매입 / 매출(+ "그대로 출고" 링크) / 공통.
 * 격자 위치는 erp-theme.css 의 .erp-vh-pair 가 정한다.
 */
export function VoucherPairCaptions({ onMatchSale }: { /** 출고 수량을 매입 수량과 똑같이 맞춤 */ onMatchSale: () => void }) {
  return (
    <>
      <div className="erp-vf-cap erp-vf-cap-p">{VOUCHER_LABELS.purchase.caption}</div>
      <div className="erp-vf-cap erp-vf-cap-s">
        {VOUCHER_LABELS.sale.caption}
        <button type="button" className="erp-vf-cap-link" onClick={onMatchSale}>{PAIR_LABELS.matchSale}</button>
      </div>
      <div className="erp-vf-cap-c"><b>{VOUCHER_COMMON_CAPTION}</b> — {VOUCHER_COMMON_HINT}</div>
    </>
  );
}
