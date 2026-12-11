"use client";

import { PartySearchSelect } from "@/components/party-search-select";
import { PartyBalanceLine } from "@/components/erp/party-balance-line";
import { fieldStateClass } from "@/lib/voucher-labels";

type Party = { id: string; name: string; notes?: string | null };

/**
 * 전표 입력 화면의 "거래처 칸" 한 부품 — 라벨 + 거래처 검색 선택 + 필수/입력됨 표시 + 미수(미지급) 요약 줄(부서 권한).
 * 매입(공급처·출고처)·매출(출고처)·수금·지급 입력이 같은 부품을 써서, 표시와 정렬이 화면마다 달라지지 않는다.
 * 특이사항(거래처 메모)은 hideNote 면 숨기고(매입·매출은 화면 위쪽 메모 배너가 모아 보여 줌), 아니면 라벨 줄 칩으로 보인다.
 */
export function VoucherPartyField({
  id,
  name,
  label,
  kind,
  parties,
  value,
  onChange,
  placeholder,
  className,
  hideNote = false,
}: {
  id: string;
  name?: string;
  label: string;
  kind: "supplier" | "customer";
  parties: Party[];
  value: string;
  onChange: (partyId: string) => void;
  placeholder?: string;
  /** 칸 위치·폭을 정하는 클래스(erp-vf-party erp-span-4 등) */
  className?: string;
  hideNote?: boolean;
}) {
  return (
    <div className={`erp-field ${className ?? ""} ${fieldStateClass(true, !!value)}`}>
      <label htmlFor={id}>{label}</label>
      <PartySearchSelect id={id} name={name} parties={parties} value={value} onChange={onChange} placeholder={placeholder} hideNote={hideNote} />
      <PartyBalanceLine kind={kind} partyId={value} />
    </div>
  );
}
