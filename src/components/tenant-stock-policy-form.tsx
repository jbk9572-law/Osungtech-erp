"use client";

import { useActionState, useState } from "react";
import { setTenantAllowNegativeStock, setTenantStockPolicy } from "@/app/platform-admin/stock-policy-actions";
import { FormMessage } from "@/components/form-message";
import { ErpSelect } from "@/components/erp/erp-select";

export const STOCK_POLICY_LABELS: Record<string, string> = {
  off: "끔 (지금 동작 그대로)",
  warn: "경고 (저장 허용 · 걸린 건 기록)",
  block: "차단 (저장 거절)",
};

// 재고 시간축 검사(마이그레이션 301)의 회사별 정책. 새 규칙은 먼저 '경고'로 켜서 몇 건이 걸리는지 보고, 문제없을 때 '차단'으로 올린다.
// 입고 전 판매 허용(음수 재고) 스위치 — 켜면 재고가 모자라도 판매가 저장돼 재고가 마이너스가 될 수 있어서, 켤 때는 이해했다는 체크가 있어야 저장된다. 끄는 것은 바로 된다.
function AllowNegativeStockForm({ tenantId, allowNegative }: { tenantId: string; allowNegative: boolean }) {
  const [state, action, pending] = useActionState(setTenantAllowNegativeStock, undefined);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="erp-field erp-u-mt-12">
      <div className="erp-u-bold erp-u-mb-4">입고 전 판매 허용(음수 재고)</div>
      <p className="erp-u-muted erp-u-text-xs erp-u-mb-8">
        지금: <strong>{allowNegative ? "켜짐 — 재고가 모자라도 판매가 저장됩니다" : "꺼짐 — 재고가 모자라면 판매가 거절됩니다"}</strong>. 매입보다 먼저 판매하는 업종용입니다. 켜면 재고가 마이너스가 될 수 있고, 위의 재고 시간축 검사는 이 회사에 적용되지 않습니다.
      </p>
      <form action={action} className="erp-u-flex erp-u-wrap erp-u-items-center erp-u-gap-8">
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="allow" value={allowNegative ? "0" : "1"} />
        {!allowNegative && (
          <label className="erp-u-flex erp-u-items-center erp-u-gap-4">
            <input type="checkbox" name="confirm" value="1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            재고가 마이너스가 될 수 있음을 이해했습니다
          </label>
        )}
        <button type="submit" disabled={pending || (!allowNegative && !confirm)} className={`erp-btn erp-u-minw-0${allowNegative ? "" : " erp-btn-primary"}`}>
          {pending ? "적용 중..." : allowNegative ? "끄기" : "켜기"}
        </button>
      </form>
      <FormMessage state={state} />
    </div>
  );
}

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
      <AllowNegativeStockForm tenantId={tenantId} allowNegative={allowNegative} />
    </div>
  );
}
