"use client";

import { useActionState } from "react";
import { FormSection } from "@/components/erp/page-header";
import { FormMessage, type FormState } from "@/components/form-message";
import { grantStockTimelineOverride } from "@/app/(dashboard)/inventory/data-check/actions";
import { formatKstDateTime } from "@/lib/kst-date";

export type StockTimelineStats = {
  policy: "off" | "warn" | "block";
  /** 최근 30일 — 경고 정책에서 '막았다면 걸렸을 건', 예외 승인으로 통과시킨 건 */
  warnCount: number;
  overrideCount: number;
  /** 지금 유효한 예외 승인(없으면 null) */
  activeOverride: { reason: string; expiresAt: string } | null;
};

const POLICY_TEXT: Record<StockTimelineStats["policy"], string> = {
  off: "끔 — 예전 방식(저장된 재고 합계만 확인)으로 동작합니다.",
  warn: "경고 — 날짜별 예상 재고가 모자라도 저장은 되고, 걸린 건만 기록합니다.",
  block: "차단 — 그 날짜 이후 예상 재고가 0 아래가 되는 판매는 저장되지 않습니다.",
};

// 재고 시간축 규칙 현황(읽기) + 관리자 예외 승인. 정책 자체는 플랫폼 운영자만 바꾼다(회사 관리자는 보기만).
export function StockTimelinePanel({ stats, isAdmin }: { stats: StockTimelineStats; isAdmin: boolean }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(grantStockTimelineOverride, undefined);
  return (
    <FormSection tabLabel="재고 날짜 규칙">
      <p className="erp-detail-side-note">현재 정책: {POLICY_TEXT[stats.policy]}</p>
      <p className="erp-detail-side-note">
        최근 30일 — 경고로 기록된 건 {stats.warnCount}건 · 예외 승인으로 통과시킨 건 {stats.overrideCount}건
      </p>
      {stats.activeOverride && (
        <p className="erp-detail-side-note">
          예외 승인 진행 중({formatKstDateTime(stats.activeOverride.expiresAt)}까지) — 사유: {stats.activeOverride.reason}
        </p>
      )}
      {isAdmin && stats.policy === "block" && (
        <form action={formAction} className="erp-u-flex erp-u-col erp-u-items-start erp-u-gap-6">
          <div className="erp-field erp-u-w-full">
            <label htmlFor="stock-override-reason">예외 승인 사유</label>
            <input id="stock-override-reason" name="reason" autoComplete="off" className="erp-input erp-u-w-full" required minLength={2} placeholder="예: 거래처 긴급 납품 — 입고는 내일 도착" />
          </div>
          <div className="erp-field">
            <label htmlFor="stock-override-minutes">허용 시간</label>
            <select id="stock-override-minutes" name="minutes" className="erp-input" defaultValue="10">
              <option value="10">10분</option>
              <option value="30">30분</option>
              <option value="60">60분</option>
            </select>
          </div>
          <button type="submit" disabled={pending} className="erp-btn erp-btn-primary">
            {pending ? "승인 중…" : "예외 승인 열기"}
          </button>
          <FormMessage state={state} />
        </form>
      )}
    </FormSection>
  );
}
