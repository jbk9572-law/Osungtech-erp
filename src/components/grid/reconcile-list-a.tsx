"use client";

import { useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { FormMessage } from "@/components/form-message";
import { DetailSideShell } from "@/components/grid/detail-side-shell";
import { GridBadge } from "@/components/grid/badge";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { MobileDetailSheet, SheetCard } from "@/components/grid/mobile-detail-sheet";
import { useSideSplit } from "@/lib/erp-theme-features";
import { formatNumber } from "@/lib/format-number";
import { formatKstDateTime } from "@/lib/kst-date";
import { useRowDetail } from "@/lib/use-row-detail";
import { applyReconcile, loadReconcilePlan, undoReconcile, type ReconcileLot } from "@/app/(dashboard)/inventory/reconcile/actions";

export type ReconcileProductRow = {
  productId: string;
  name: string;
  sku: string | null;
  stock: number;
  remainingTotal: number;
  realShortfall: number;
  excess: number;
  lotCount: number;
  oldestDate: string | null;
};
export type ReconcileBatchRow = {
  batchId: string;
  name: string;
  sku: string | null;
  reduced: number;
  lotCount: number;
  createdAt: string;
};

type Filter = "need" | "done";
const ymd = (d: string | null) => (d ? d.slice(2).replace(/-/g, ".") : "-");
const rowKey = (r: ReconcileProductRow) => `${r.productId}|${r.excess}`;

// failed: 목록을 불러오지 못했을 때 — 0건·"정합할 품목이 없습니다"로 보이면 "다 맞다"로 오해하므로 건수를 -로, 빈 목록 문구를 실패 안내로 바꾼다.
export function ReconcileListA({ products, batches, canManage, failed = false }: { products: ReconcileProductRow[]; batches: ReconcileBatchRow[]; canManage: boolean; failed?: boolean }) {
  const sideSplit = useSideSplit();
  const [filter, setFilter] = useState<Filter>("need");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);

  const excessSum = useMemo(() => products.reduce((n, r) => n + r.excess, 0), [products]);
  const panelFor = (id: string | null) =>
    filter === "done" ? (
      <BatchPanel row={batches.find((b) => b.batchId === id) ?? null} canManage={canManage} />
    ) : (
      <ProductPanel row={products.find((r) => rowKey(r) === id) ?? null} canManage={canManage} />
    );
  const filters: { key: Filter; label: string; count: number }[] = [
    { key: "need", label: "정합 필요", count: products.length },
    { key: "done", label: "정합 완료(90일)", count: batches.length },
  ];

  return (
    <>
      <div className="erp-party-toolbar">
        <div className="erp-date-presets">
          {filters.map((f) => (
            <button key={f.key} type="button" onClick={() => { setFilter(f.key); setActiveId(null); }} className={`erp-date-preset-btn${filter === f.key ? " active" : ""}`}>
              {f.label}
              <b className="erp-date-preset-count">{failed ? "-" : formatNumber(f.count)}</b>
            </button>
          ))}
        </div>
      </div>
      <ListSummaryBar
        items={
          filter === "done"
            ? [{ label: "정합 건", value: `${formatNumber(batches.length)}건` }]
            : [{ label: "정합 필요 품목", value: `${formatNumber(products.length)}개` }, { label: "정리할 수량 합계", value: formatNumber(excessSum) }]
        }
      />
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet">
            {filter === "done" ? (
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>정합일</th>
                    <th>품목</th>
                    <th className="num">차감 수량</th>
                    <th className="num">입고분</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.batchId} className={activeId === b.batchId ? "master-active" : undefined} onClick={() => setActiveId(b.batchId)}>
                      <td>{formatKstDateTime(b.createdAt, { month: "2-digit", day: "2-digit" })}</td>
                      <td className="erp-u-bold">{b.name}</td>
                      <td className="num">{formatNumber(b.reduced)}</td>
                      <td className="num">{formatNumber(b.lotCount)}건</td>
                    </tr>
                  ))}
                  {!batches.length && (
                    <tr>
                      <td colSpan={4} className="erp-grid-empty">
                        최근 90일에 정합한 품목이 없습니다.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>품목</th>
                    <th className="num">실제 재고</th>
                    <th className="num">입고분 남은 합계</th>
                    <th className="num">정리할 수량</th>
                    <th>가장 오래된 입고</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((r) => (
                    <tr key={rowKey(r)} className={activeId === rowKey(r) ? "master-active" : undefined} onClick={() => setActiveId(rowKey(r))}>
                      <td className="erp-u-bold">{r.name}</td>
                      <td className="num">{formatNumber(r.stock)}</td>
                      <td className="num">{formatNumber(r.remainingTotal)}</td>
                      <td className="num">
                        <GridBadge tone="warn">{formatNumber(r.excess)}</GridBadge>
                      </td>
                      <td>{ymd(r.oldestDate)}</td>
                    </tr>
                  ))}
                  {!products.length && (
                    <tr>
                      <td colSpan={5} className="erp-grid-empty">
                        {failed ? "목록을 불러오지 못해 비어 보입니다 — 새로고침하거나 잠시 뒤 다시 열어 주세요." : "정합할 품목이 없습니다. 입고분 남은 수량이 실제 재고와 맞습니다."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
        {sideSplit && panelFor(activeId)}
      </div>

      <div className="erp-row-card-list">
        {filter === "done"
          ? batches.map((b) => (
              <SheetCard key={b.batchId} href="/inventory/reconcile" onOpen={() => setSheetId(b.batchId)}>
                <div className="erp-row-card-head">
                  <span className="erp-row-card-partner">{b.name}</span>
                </div>
                <div className="erp-u-muted erp-u-text-compact">
                  {formatKstDateTime(b.createdAt, { month: "2-digit", day: "2-digit" })} · 입고분 {formatNumber(b.lotCount)}건
                </div>
                <div className="erp-row-card-foot">
                  <span className="erp-u-muted">차감 수량</span>
                  <span className="erp-row-card-amount">{formatNumber(b.reduced)}</span>
                </div>
              </SheetCard>
            ))
          : products.map((r) => (
              <SheetCard key={rowKey(r)} href="/inventory/reconcile" onOpen={() => setSheetId(rowKey(r))}>
                <div className="erp-row-card-head">
                  <span className="erp-row-card-partner">{r.name}</span>
                  <GridBadge tone="warn">{formatNumber(r.excess)}</GridBadge>
                </div>
                <div className="erp-u-muted erp-u-text-compact">
                  실제 재고 {formatNumber(r.stock)} · 입고분 남은 합계 {formatNumber(r.remainingTotal)}
                </div>
                <div className="erp-row-card-foot">
                  <span className="erp-u-muted">정리할 수량</span>
                  <span className="erp-row-card-amount">{formatNumber(r.excess)}</span>
                </div>
              </SheetCard>
            ))}
      </div>
      {sheetId && <MobileDetailSheet onClose={() => setSheetId(null)}>{panelFor(sheetId)}</MobileDetailSheet>}
    </>
  );
}

function ProductPanel({ row, canManage }: { row: ReconcileProductRow | null; canManage: boolean }) {
  const { data: lots, loading } = useRowDetail<ReconcileLot[]>(row ? rowKey(row) : null, loadReconcilePlan);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();

  if (!row) return <DetailSideShell ariaLabel="선택한 품목 상세" emptyText="품목을 선택하면 어느 입고분에서 얼마를 차감하는지 여기에 보입니다." content={null} />;
  const plan = (lots ?? []).filter((l) => l.reduce > 0);
  const zeroCost = plan.filter((l) => l.unitCost === 0).reduce((n, l) => n + l.reduce, 0);

  const content = {
    title: `${row.name} · 정리 ${formatNumber(row.excess)}`,
    subtitle: row.sku ?? undefined,
    kv: [
      { label: "실제 재고", value: formatNumber(row.stock) },
      { label: "입고분 남은 합계", value: formatNumber(row.remainingTotal) },
      ...(row.realShortfall > 0 ? [{ label: "입고 전 출고(제외)", value: formatNumber(row.realShortfall) }] : []),
      { label: "정리할 수량", value: formatNumber(row.excess) },
    ],
    extra: (
      <div className="erp-detail-side-sec">
        <h4>차감할 입고분 (오래된 순)</h4>
        {loading && <p className="erp-detail-side-note">불러오는 중…</p>}
        {!loading && !plan.length && <p className="erp-detail-side-note">차감할 입고분이 없습니다. 목록을 새로고침해 주세요.</p>}
        {plan.map((l) => (
          <div key={l.purchaseItemId} className="erp-detail-side-note">
            <b>{ymd(l.purchaseDate)}</b> · {l.supplierName ?? "공급처 없음"} · {formatNumber(l.unitCost)}원 — 남은 {formatNumber(l.remaining)} → <b>{formatNumber(l.remaining - l.reduce)}</b> (−{formatNumber(l.reduce)})
          </div>
        ))}
        {zeroCost > 0 && <p className="erp-detail-side-note">이 중 단가 0원인 입고분 {formatNumber(zeroCost)}개가 정리됩니다 — 앞으로 판매 원가가 0원으로 잡히는 일이 줄어듭니다.</p>}
        <p className="erp-detail-side-note">재고 수량·판매 금액·세금계산서는 바뀌지 않습니다. 입고분 남은 수량과 소진 기록만 바뀌며 [되돌리기]로 취소할 수 있습니다.</p>
        {canManage ? (
          <button type="button" className="erp-btn erp-btn-primary erp-u-w-full erp-u-mt-8" disabled={loading || !plan.length} onClick={() => setConfirm(true)}>
            정합 미리보기
          </button>
        ) : (
          <p className="erp-detail-side-note">정합은 관리자만 할 수 있습니다.</p>
        )}
        <FormMessage state={message} />
        {confirm && (
          <ConfirmDialog
            title="옛 입고분을 정합할까요?"
            body={`${row.name}의 입고분 ${formatNumber(plan.length)}건에서 모두 ${formatNumber(row.excess)}개를 오래된 순으로 차감합니다. 재고 수량·판매 금액·세금계산서는 그대로이고, 정합은 되돌릴 수 있습니다.`}
            confirmLabel="정합"
            onConfirm={async () => {
              const res = await applyReconcile(row.productId, row.excess);
              if ("error" in res) throw new Error(res.error);
              setMessage({ success: res.success });
            }}
            onClose={() => setConfirm(false)}
          />
        )}
      </div>
    ),
  };
  return <DetailSideShell ariaLabel="선택한 품목 상세" emptyText="" content={content} />;
}

function BatchPanel({ row, canManage }: { row: ReconcileBatchRow | null; canManage: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();
  if (!row) return <DetailSideShell ariaLabel="선택한 정합 상세" emptyText="행을 선택하면 정합 내용이 여기에 보입니다." content={null} />;
  const content = {
    title: `${row.name} · 차감 ${formatNumber(row.reduced)}`,
    subtitle: row.sku ?? undefined,
    kv: [
      { label: "차감한 입고분", value: `${formatNumber(row.lotCount)}건` },
      { label: "정합일", value: formatKstDateTime(row.createdAt, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }) },
    ],
    extra: (
      <div className="erp-detail-side-sec">
        <h4>되돌리기</h4>
        <p className="erp-detail-side-note">되돌리면 차감했던 수량이 입고분 남은 수량으로 돌아갑니다. 정합 뒤 새로 한 판매의 원가 기록은 그대로입니다.</p>
        {canManage ? (
          <button type="button" className="erp-btn erp-u-w-full erp-u-mt-8" onClick={() => setConfirm(true)}>
            정합 되돌리기
          </button>
        ) : (
          <p className="erp-detail-side-note">되돌리기는 관리자만 할 수 있습니다.</p>
        )}
        <FormMessage state={message} />
        {confirm && (
          <ConfirmDialog
            title="정합을 되돌릴까요?"
            body="차감했던 수량이 입고분 남은 수량으로 돌아갑니다. 재고 수량·판매 금액·세금계산서는 그대로입니다."
            confirmLabel="되돌리기"
            onConfirm={async () => {
              const res = await undoReconcile(row.batchId);
              if ("error" in res) throw new Error(res.error);
              setMessage({ success: res.success });
            }}
            onClose={() => setConfirm(false)}
          />
        )}
      </div>
    ),
  };
  return <DetailSideShell ariaLabel="선택한 정합 상세" emptyText="" content={content} />;
}
