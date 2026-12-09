"use client";

import { useMemo, useState, useTransition } from "react";
import { resolveDeletedOrderRemnants } from "@/app/(dashboard)/inventory/count/remnant-actions";
import { PageGuide } from "@/components/erp/page-guide";
import { FormMessage, type FormState } from "@/components/form-message";
import { GridBadge } from "@/components/grid/badge";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { formatNumber } from "@/lib/format-number";
import type { RemnantRow } from "@/lib/remnant-data";

// 재고 실사 > 우선 실사 대상 — 삭제된 전표에 재고 기록이 남은 (품목·창고). 사용자는 "창고에 실제로 있는 수량"만 입력한다.
// 입력칸은 일부러 비워 둔다(현재 재고를 미리 채우면 세지 않고 [적용]만 눌러 도장만 찍게 된다). 맞다고 확신하면 [현재 재고로 채우기] 후 [적용].
export function RemnantCountCard({ rows, isAdmin }: { rows: RemnantRow[]; isAdmin: boolean }) {
  const open = useMemo(() => rows.filter((r) => !r.covered), [rows]);
  const coveredCount = rows.length - open.length;
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<FormState>(undefined);
  const [pending, startTransition] = useTransition();
  if (open.length === 0) return null;

  const keyOf = (r: RemnantRow) => `${r.productId}|${r.warehouseId}`;
  const parsed = (r: RemnantRow) => {
    const v = (values[keyOf(r)] ?? "").trim();
    if (v === "") return null;
    const n = Number(v.replace(/,/g, ""));
    return Number.isFinite(n) ? n : NaN;
  };
  const filled = open.filter((r) => parsed(r) !== null);
  const changed = filled.filter((r) => parsed(r) !== r.balance && !Number.isNaN(parsed(r)));
  const same = filled.filter((r) => parsed(r) === r.balance);
  const invalid = filled.filter((r) => Number.isNaN(parsed(r)) || (parsed(r) as number) < 0);

  const apply = () => {
    setState(undefined);
    startTransition(async () => {
      const res = await resolveDeletedOrderRemnants(
        open.map((r) => ({ productId: r.productId, warehouseId: r.warehouseId, counted: values[keyOf(r)] ?? "", shownBalance: r.balance, refIds: r.refIds })),
      );
      setState(res);
      if (res.success) setValues({});
    });
  };

  return (
    <section className="erp-settings-card erp-remnant-card" aria-label="삭제된 전표 기록 — 우선 실사 대상">
      <header className="erp-settings-card-head">
        <h3>우선 실사 대상 — 삭제된 전표 기록</h3>
        <small>창고에서 센 수량으로 재고를 맞춥니다</small>
      </header>
      <PageGuide>
        <b>창고에 실제로 있는 수량을 입력해 주세요.</b> 전표를 지운 뒤 재고 기록이 남아 있던 품목입니다. 입력한 숫자가 정답이 되고, 시스템이 알아서 맞춥니다. 모르면 비워 두어도 업무에는 영향이 없습니다.
        {!isAdmin && " (처리는 관리자만 할 수 있습니다.)"}
      </PageGuide>
      <ListSummaryBar
        items={[
          { label: "입력 대기", value: `${open.length}줄` },
          { label: "입력함", value: `${filled.length}줄` },
          ...(coveredCount > 0 ? [{ label: "실사로 이미 맞춰짐", value: `${coveredCount}줄` }] : []),
        ]}
      />
      <div className="erp-grid-wrap">
        <table className="erp-grid">
          <thead>
            <tr>
              <th>품목</th>
              <th>창고</th>
              <th className="num">삭제된 전표 남은 기록</th>
              <th className="num">현재 재고</th>
              <th className="num">실제 수량</th>
              <th>결과</th>
            </tr>
          </thead>
          <tbody>
            {open.map((r) => {
              const n = parsed(r);
              const bad = n !== null && (Number.isNaN(n) || n < 0);
              return (
                <tr key={keyOf(r)}>
                  <td>
                    <b>{r.name}</b>
                    <div className="erp-u-muted">{r.sku}</div>
                  </td>
                  <td>{r.warehouseName}</td>
                  <td className="num">{formatNumber(r.remnant)}</td>
                  <td className="num">{formatNumber(r.balance)}</td>
                  <td className="num erp-remnant-cell">
                    <input
                      className="erp-input erp-remnant-input erp-u-w-full"
                      inputMode="decimal"
                      placeholder={String(r.balance)}
                      aria-label={`${r.name} 실제 수량`}
                      value={values[keyOf(r)] ?? ""}
                      disabled={!isAdmin || pending}
                      onChange={(e) => setValues((v) => ({ ...v, [keyOf(r)]: e.target.value }))}
                    />
                  </td>
                  <td>
                    {n === null ? (
                      <span className="erp-u-muted">입력하면 표시</span>
                    ) : bad ? (
                      <GridBadge tone="danger">0 이상의 숫자만</GridBadge>
                    ) : n === r.balance ? (
                      <GridBadge tone="ok">재고 그대로</GridBadge>
                    ) : (
                      <GridBadge tone="info">{`${formatNumber(r.balance)} → ${formatNumber(n)} (${n - r.balance > 0 ? "+" : ""}${formatNumber(n - r.balance)})`}</GridBadge>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {filled.length > 0 && (
        <p className="erp-remnant-preview" role="status">
          <b>적용 미리보기</b> · 재고 그대로 {same.length}줄 · 재고 변경 {changed.length}줄
          {changed.length > 0 && ` (${changed.slice(0, 3).map((r) => `${r.name} ${formatNumber(r.balance)} → ${formatNumber(parsed(r) as number)}`).join(", ")}${changed.length > 3 ? " 외" : ""})`}
          {` · 입력 안 한 ${open.length - filled.length}줄은 건드리지 않음`}
        </p>
      )}
      <FormMessage state={state} />
      <div className="erp-remnant-bar">
        <span className="erp-u-muted">기록은 지우지 않고 재고 실사 조정으로 남습니다.</span>
        <span className="erp-remnant-bar-actions">
          <button
            type="button"
            className="erp-btn"
            disabled={!isAdmin || pending}
            onClick={() => setValues((v) => ({ ...v, ...Object.fromEntries(open.filter((r) => (v[keyOf(r)] ?? "").trim() === "").map((r) => [keyOf(r), String(r.balance)])) }))}
          >
            현재 재고로 채우기
          </button>
          <button type="button" className="erp-btn erp-btn-primary" disabled={!isAdmin || pending || filled.length === 0 || invalid.length > 0} onClick={apply}>
            {pending ? "처리 중…" : "적용"}
          </button>
        </span>
      </div>
    </section>
  );
}
