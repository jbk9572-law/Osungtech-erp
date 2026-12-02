"use client";

import { useActionState, useState } from "react";
import { setTenantStockPolicy } from "@/app/platform-admin/stock-policy-actions";
import { FormMessage } from "@/components/form-message";
import { ErpSelect } from "@/components/erp/erp-select";

export const STOCK_POLICY_LABELS: Record<string, string> = {
  off: "끔 (지금 동작 그대로)",
  warn: "경고 (저장 허용 · 걸린 건 기록)",
  block: "차단 (저장 거절)",
};

// 재고 시간축 검사(마이그레이션 301)의 회사별 정책. 새 규칙은 먼저 '경고'로 켜서 몇 건이 걸리는지 보고, 문제없을 때 '차단'으로 올린다.
export function TenantStockPolicyForm({ tenantId, policy, warnCount30d, allowNegative }: { tenantId: string; policy: string; warnCount30d: number; allowNegative: boolean }) {
  const [state, action, pending] = useActionState(setTenantStockPolicy, undefined);
  const [value, setValue] = useState(policy);
  return (
    <div className="erp-field">
      <p className="erp-u-muted erp-u-text-xs erp-u-mb-8">
        &ldquo;오늘 이후 어느 날이든 예상 재고가 0 미만이 되는 판매&rdquo;를 저장 단계에서 어떻게 다룰지 정합니다. 미래 날짜 입고는 그날이 되어야 재고로 보고, 약속된 미래 판매는 미리 뺍니다.
        재고실사·수기 재고조정은 검사하지 않습니다.
      </p>
      {allowNegative && (
        <p className="erp-u-muted erp-u-text-xs erp-u-mb-8">이 회사는 &lsquo;입고 전 판매 허용(음수 재고)&rsquo;이 켜져 있어 이 설정과 상관없이 검사하지 않습니다.</p>
      )}
      <form action={action} className="erp-u-flex erp-u-wrap erp-u-items-end erp-u-gap-8">
        <input type="hidden" name="tenantId" value={tenantId} />
        <ErpSelect
          id="tenant-stock-policy"
          name="policy"
          value={value}
          onChange={setValue}
          ariaLabel="재고 시간축 검사 정책"
          options={Object.entries(STOCK_POLICY_LABELS).map(([v, label]) => ({ value: v, label }))}
        />
        <button type="submit" disabled={pending} className="erp-btn erp-btn-primary erp-u-minw-0">
          {pending ? "적용 중..." : "적용"}
        </button>
      </form>
      <FormMessage state={state} />
      <p className="erp-u-muted erp-u-text-xs erp-u-mt-8">최근 30일 경고 기록(걸린 건): <strong>{warnCount30d}건</strong></p>
    </div>
  );
}
