"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { SelectAllCheckbox } from "@/components/erp/select-all-checkbox";
import { FormMessage } from "@/components/form-message";
import { GridBadge } from "@/components/grid/badge";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { formatNumber } from "@/lib/format-number";
import type { ItemKind } from "@/lib/item-kinds";
import { applyCustomLineCleanup } from "@/app/(dashboard)/sales/custom-lines/actions";

export type CleanupRow = { itemId: string; orderDate: string; docNo: number | null; customerName: string | null; name: string; quantity: number; unitPrice: number; kindId: string | null; cost: number | null };
type Filter = "all" | "nokind" | "nocost";
const md = (d: string) => d.slice(5).replace("-", "/");

export function CustomLineCleanupList({ rows, kinds, canManage }: { rows: CleanupRow[]; kinds: ItemKind[]; canManage: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [kindId, setKindId] = useState<string | null>(null);
  const [costText, setCostText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();

  const counts = useMemo(() => ({ all: rows.length, nokind: rows.filter((r) => !r.kindId).length, nocost: rows.filter((r) => r.cost === null).length }), [rows]);
  const visible = useMemo(() => rows.filter((r) => (filter === "nokind" ? !r.kindId : filter === "nocost" ? r.cost === null : true)), [rows, filter]);
  const kindName = (id: string | null) => kinds.find((k) => k.id === id)?.name ?? null;
  const setMany = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) (on ? next.add(id) : next.delete(id));
      return next;
    });
  const costParsed = costText.trim() === "" ? null : Number(costText.replaceAll(",", ""));
  const costValid = costParsed === null || (Number.isFinite(costParsed) && costParsed >= 0);
  const setCost = costText.trim() !== "";
  const canApply = canManage && selected.size > 0 && (kindId !== null || setCost) && costValid;
  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: "전체" },
    { key: "nokind", label: "구분 없음" },
    { key: "nocost", label: "원가 미입력" },
  ];

  async function run() {
    const res = await applyCustomLineCleanup([...selected], kindId, setCost, setCost ? costParsed : null);
    if ("error" in res) throw new Error(res.error);
    setMessage({ success: res.success });
    setSelected(new Set());
    router.refresh();
  }

  return (
    <>
      <div className="erp-party-toolbar">
        <div className="erp-date-presets">
          {filters.map((f) => (
            <button key={f.key} type="button" onClick={() => setFilter(f.key)} className={`erp-date-preset-btn${filter === f.key ? " active" : ""}`}>
              {f.label}
              <b className="erp-date-preset-count">{formatNumber(counts[f.key])}</b>
            </button>
          ))}
        </div>
      </div>
      <ListSummaryBar items={[{ label: "정리할 줄", value: `${formatNumber(visible.length)}줄` }, { label: "선택", value: `${formatNumber(selected.size)}줄` }]} />
      {canManage && (
        <div className="erp-detail erp-u-mt-8">
          <div className="erp-u-p-8">
            <div className="erp-rowopt-title">선택한 줄에 지정</div>
            <div className="erp-date-presets" role="radiogroup" aria-label="구분">
              {kinds.map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={kindId === k.id} className={`erp-date-preset-btn${kindId === k.id ? " active" : ""}`} onClick={() => setKindId(kindId === k.id ? null : k.id)}>
                  {k.name}
                </button>
              ))}
            </div>
            <div className="erp-rowopt-add erp-u-mt-8">
              <input className="erp-input" inputMode="decimal" aria-label="원가" placeholder="원가(비우면 그대로)" value={costText} onChange={(e) => setCostText(e.target.value)} />
              <button type="button" className="erp-btn erp-btn-primary" disabled={!canApply} onClick={() => setConfirm(true)}>
                선택 {formatNumber(selected.size)}줄에 적용
              </button>
            </div>
            {!costValid && <p className="erp-u-danger">원가는 0 이상의 숫자로 적어 주세요.</p>}
            <FormMessage state={message} />
          </div>
        </div>
      )}
      {!canManage && <p className="erp-u-muted erp-u-mt-8">정리는 관리자·매니저만 할 수 있습니다.</p>}
      <div className="erp-grid-wrap has-card-view erp-sheet erp-u-mt-8">
        <table className="erp-grid">
          <thead>
            <tr>
              <th>{canManage ? <SelectAllCheckbox ids={visible.map((r) => r.itemId)} selected={selected} onChange={setMany} /> : null}</th>
              <th>출고일</th>
              <th>거래처</th>
              <th>내용</th>
              <th className="num">수량</th>
              <th className="num">단가</th>
              <th>구분</th>
              <th className="num">원가</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.itemId} className={selected.has(r.itemId) ? "master-active" : undefined}>
                <td>{canManage && <input type="checkbox" checked={selected.has(r.itemId)} onChange={(e) => setMany([r.itemId], e.target.checked)} aria-label={`${r.name} 선택`} />}</td>
                <td>{md(r.orderDate)}</td>
                <td>{r.customerName ?? "-"}</td>
                <td className="erp-u-bold">{r.name}</td>
                <td className="num">{formatNumber(r.quantity)}</td>
                <td className="num">{formatNumber(r.unitPrice)}</td>
                <td>{kindName(r.kindId) ?? <GridBadge tone="warn">미분류</GridBadge>}</td>
                <td className="num">{r.cost === null ? <GridBadge tone="warn">미입력</GridBadge> : formatNumber(r.cost)}</td>
              </tr>
            ))}
            {!visible.length && (
              <tr>
                <td colSpan={8} className="erp-grid-empty">
                  정리할 직접입력 줄이 없습니다.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {confirm && (
        <ConfirmDialog
          title="선택한 줄에 적용할까요?"
          body={`${formatNumber(selected.size)}줄에 ${kindId ? `구분 "${kindName(kindId)}"` : "구분은 그대로"}${setCost ? `, 원가 ${formatNumber(costParsed ?? 0)}원` : ""}을(를) 지정합니다. 판매 금액·세금계산서·재고는 바뀌지 않습니다.`}
          confirmLabel="적용"
          onConfirm={run}
          onClose={() => setConfirm(false)}
        />
      )}
    </>
  );
}
