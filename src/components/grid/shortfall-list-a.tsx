"use client";

import { useMemo, useState, useTransition } from "react";
import { ChoiceCard } from "@/components/erp/choice-card";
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
import { linkShortfall, loadLinkCandidates, loadStockTrail, unlinkShortfall, type LinkCandidate, type StockTrailView } from "@/app/(dashboard)/inventory/shortfalls/actions";

export type ShortfallRow = {
  itemId: string;
  orderDate: string;
  docNo: number | null;
  customerName: string | null;
  productName: string;
  sku: string | null;
  quantity: number;
  shortfall: number;
  unitCost: number;
  productCost: number;
  candidateCount: number;
  daysOld: number;
};
export type LinkedRow = {
  historyId: string;
  quantity: number;
  oldCost: number;
  newCost: number;
  linkedAt: string;
  productName: string;
  orderDate: string;
  docNo: number | null;
  purchaseDate: string;
  purchaseCost: number;
};

type Filter = "need" | "wait" | "done";
const md = (d: string) => (d ? d.slice(5).replace("-", "/") : "-");
const ageTone = (d: number) => (d >= 30 ? "danger" : "warn");

// 연결하면 원가가 어떻게 바뀌는지 — DB 함수(recompute_sale_item_cost)와 같은 식: (연결 원가 합 + 미연결 수량 × 품목 원가) ÷ 수량. 지금 원가에 (후보 단가 − 품목 원가) × 연결 수량을 더해 계산한다.
export function previewCost(row: Pick<ShortfallRow, "unitCost" | "quantity" | "productCost">, take: number, candidateCost: number): number {
  if (row.quantity <= 0) return row.unitCost;
  return Math.round(((row.unitCost * row.quantity + take * (candidateCost - row.productCost)) / row.quantity) * 100) / 100;
}

// failed: 목록을 불러오지 못했을 때 — 0건·"정리할 출고가 없습니다"로 보이면 "이상 없음"으로 오해하므로 건수를 -로, 빈 목록 문구를 실패 안내로 바꾼다.
export function ShortfallListA({ shortfalls, linked, canManage, failed = false }: { shortfalls: ShortfallRow[]; linked: LinkedRow[]; canManage: boolean; failed?: boolean }) {
  const sideSplit = useSideSplit();
  const [filter, setFilter] = useState<Filter>("need");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({ need: shortfalls.filter((r) => r.candidateCount > 0).length, wait: shortfalls.filter((r) => r.candidateCount === 0).length, done: linked.length }),
    [shortfalls, linked],
  );
  const rows = useMemo(() => (filter === "done" ? [] : shortfalls.filter((r) => (filter === "need" ? r.candidateCount > 0 : r.candidateCount === 0))), [shortfalls, filter]);
  const gapSum = rows.reduce((n, r) => n + r.shortfall, 0);

  const panelFor = (id: string | null) => {
    if (filter === "done") return <LinkedPanel row={linked.find((l) => l.historyId === id) ?? null} canManage={canManage} />;
    return <ShortfallPanel row={rows.find((r) => r.itemId === id) ?? null} canManage={canManage} />;
  };
  const filters: { key: Filter; label: string }[] = [
    { key: "need", label: "정리 필요" },
    { key: "wait", label: "입고 대기" },
    { key: "done", label: "연결 완료(30일)" },
  ];

  return (
    <>
      <div className="erp-party-toolbar">
        <div className="erp-date-presets">
          {filters.map((f) => (
            <button key={f.key} type="button" onClick={() => { setFilter(f.key); setActiveId(null); }} className={`erp-date-preset-btn${filter === f.key ? " active" : ""}`}>
              {f.label}
              <b className="erp-date-preset-count">{failed ? "-" : formatNumber(counts[f.key])}</b>
            </button>
          ))}
        </div>
      </div>
      <ListSummaryBar
        items={
          filter === "done"
            ? [{ label: "연결 건", value: `${formatNumber(linked.length)}건` }]
            : [{ label: "출고 줄", value: `${formatNumber(rows.length)}줄` }, { label: "부족 수량 합계", value: formatNumber(gapSum) }]
        }
      />
      <div className={sideSplit ? "erp-master-detail" : undefined}>
        <div className={sideSplit ? "erp-master-detail-main" : undefined}>
          <div className="erp-grid-wrap has-card-view erp-sheet">
            {filter === "done" ? (
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>연결일</th>
                    <th>출고일</th>
                    <th>품목</th>
                    <th className="num">연결 수량</th>
                    <th className="num">원가 변경</th>
                  </tr>
                </thead>
                <tbody>
                  {linked.map((l) => (
                    <tr key={l.historyId} className={activeId === l.historyId ? "master-active" : undefined} onClick={() => setActiveId(l.historyId)}>
                      <td>{formatKstDateTime(l.linkedAt, { month: "2-digit", day: "2-digit" })}</td>
                      <td>{md(l.orderDate)}</td>
                      <td className="erp-u-bold">{l.productName}</td>
                      <td className="num">{formatNumber(l.quantity)}</td>
                      <td className="num">
                        {formatNumber(l.oldCost)} → {formatNumber(l.newCost)}
                      </td>
                    </tr>
                  ))}
                  {!linked.length && (
                    <tr>
                      <td colSpan={5} className="erp-grid-empty">
                        최근 30일에 연결한 출고가 없습니다.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>출고일</th>
                    <th>거래처</th>
                    <th>품목</th>
                    <th className="num">부족</th>
                    <th className="num">지금 원가</th>
                    <th>경과</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.itemId} className={activeId === r.itemId ? "master-active" : undefined} onClick={() => setActiveId(r.itemId)}>
                      <td>{md(r.orderDate)}</td>
                      <td>{r.customerName ?? "-"}</td>
                      <td className="erp-u-bold">{r.productName}</td>
                      <td className="num">{formatNumber(r.shortfall)}</td>
                      <td className="num">
                        {formatNumber(r.unitCost)} <GridBadge tone="warn">임시</GridBadge>
                      </td>
                      <td>
                        <GridBadge tone={ageTone(r.daysOld)}>D+{r.daysOld}</GridBadge>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={6} className="erp-grid-empty">
                        {failed ? "목록을 불러오지 못해 비어 보입니다 — 새로고침하거나 잠시 뒤 다시 열어 주세요." : filter === "need" ? "정리할 출고가 없습니다." : "입고를 기다리는 출고가 없습니다."}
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
          ? linked.map((l) => (
              <SheetCard key={l.historyId} href="/inventory/shortfalls" onOpen={() => setSheetId(l.historyId)}>
                <div className="erp-row-card-head">
                  <span className="erp-row-card-partner">{l.productName}</span>
                </div>
                <div className="erp-u-muted erp-u-text-compact">출고 {md(l.orderDate)} · 연결 {formatNumber(l.quantity)}</div>
                <div className="erp-row-card-foot">
                  <span className="erp-u-muted">원가</span>
                  <span className="erp-row-card-amount">
                    {formatNumber(l.oldCost)} → {formatNumber(l.newCost)}
                  </span>
                </div>
              </SheetCard>
            ))
          : rows.map((r) => (
              <SheetCard key={r.itemId} href="/inventory/shortfalls" onOpen={() => setSheetId(r.itemId)}>
                <div className="erp-row-card-head">
                  <span className="erp-row-card-partner">{r.productName}</span>
                  <GridBadge tone={ageTone(r.daysOld)}>D+{r.daysOld}</GridBadge>
                </div>
                <div className="erp-u-muted erp-u-text-compact">
                  {[md(r.orderDate), r.customerName, `부족 ${formatNumber(r.shortfall)}`].filter(Boolean).join(" · ")}
                </div>
                <div className="erp-row-card-foot">
                  <span className="erp-u-muted">지금 원가(임시)</span>
                  <span className="erp-row-card-amount">{formatNumber(r.unitCost)}</span>
                </div>
              </SheetCard>
            ))}
      </div>
      {sheetId && <MobileDetailSheet onClose={() => setSheetId(null)}>{panelFor(sheetId)}</MobileDetailSheet>}
    </>
  );
}

function ShortfallPanel({ row, canManage }: { row: ShortfallRow | null; canManage: boolean }) {
  const { data: candidates, loading } = useRowDetail<LinkCandidate[]>(row?.itemId ?? null, loadLinkCandidates);
  const { data: trail, loading: trailLoading } = useRowDetail<StockTrailView>(row?.itemId ?? null, loadStockTrail);
  const [pick, setPick] = useState<string | null>(null);
  const [qtyText, setQtyText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();
  const [, startTransition] = useTransition();

  if (!row) return <DetailSideShell ariaLabel="선택한 출고 상세" emptyText="행을 선택하면 연결할 입고분이 여기에 보입니다." content={null} />;
  const list = candidates ?? [];
  const best = list[0]?.purchaseItemId;
  const selected = list.find((c) => c.purchaseItemId === (pick ?? best)) ?? null;
  const maxTake = selected ? Math.min(row.shortfall, selected.remaining) : 0;
  const parsed = qtyText.trim() === "" ? maxTake : Number(qtyText);
  const take = Number.isFinite(parsed) ? parsed : 0;
  const valid = !!selected && take > 0 && take <= maxTake;
  const newCost = selected && valid ? previewCost(row, take, selected.unitCost) : null;

  async function runLink() {
    if (!selected) return;
    const res = await linkShortfall(row!.itemId, selected.purchaseItemId, take === maxTake && take === row!.shortfall ? null : take);
    if ("error" in res) throw new Error(res.error);
    setMessage({ success: res.success });
  }

  const content = {
    title: `${row.productName} · 부족 ${formatNumber(row.shortfall)}`,
    subtitle: [row.docNo ? `전표 ${row.docNo}` : null, md(row.orderDate), row.customerName].filter(Boolean).join(" · "),
    badge: { tone: row.daysOld >= 30 ? ("danger" as const) : ("warn" as const), label: `D+${row.daysOld}` },
    kv: [
      { label: "출고 수량", value: formatNumber(row.quantity) },
      { label: "지금 원가", value: `${formatNumber(row.unitCost)} (임시)` },
      ...(trail?.balanceOnSaleDate != null ? [{ label: "출고일 재고", value: formatNumber(trail.balanceOnSaleDate) }] : []),
    ],
    // 그날 재고 계산 — 왜 입고 전 출고로 잡혔는지(처음 재고를 입고로 안 잡았나, 실사·매입이 출고일 뒤에 들어왔나)를 입출고 기록 흐름으로 보여 준다.
    sections: [
      {
        heading: "그날 재고 계산 (이 품목·창고 입출고)",
        rows: (trail?.rows ?? []).map((t) => ({
          left: `${t.afterSale ? "뒤 " : ""}${md(t.date)} ${t.kindLabel}`,
          mid: formatNumber(t.quantity),
          right: formatNumber(t.balanceAfter),
          tone: t.afterSale ? ("warn" as const) : t.balanceAfter < 0 ? ("danger" as const) : undefined,
        })),
        emptyText: trailLoading ? "불러오는 중…" : "입출고 기록을 불러오지 못했습니다.",
      },
    ],
    extra: (
      <div className="erp-detail-side-sec">
        {trail && trail.reasons.length > 0 && (
          <>
            <h4>왜 입고 전 출고로 잡혔나</h4>
            {trail.reasons.map((r) => (
              <p key={r} className="erp-detail-side-note">
                {r}
              </p>
            ))}
            <p className="erp-detail-side-note">표는 왼쪽부터 날짜·구분 / 수량 / 그 기록 뒤 재고입니다. ‘뒤’는 출고일 이후 기록입니다.</p>
          </>
        )}
        <h4>연결할 입고분</h4>
        {loading && <p className="erp-detail-side-note">불러오는 중…</p>}
        {!loading && !list.length && <p className="erp-detail-side-note">연결할 입고분이 없습니다. 출고일 앞뒤로 등록된 매입이 생기면 여기에 나옵니다.</p>}
        {list.map((c, i) => (
          <ChoiceCard
            key={c.purchaseItemId}
            name="shortfall-lot"
            checked={(pick ?? best) === c.purchaseItemId}
            onChange={() => {
              setPick(c.purchaseItemId);
              setQtyText("");
              setMessage(undefined);
            }}
            title={
              <>
                {md(c.purchaseDate)} · 입고 {formatNumber(c.remaining)}개 · {formatNumber(c.unitCost)}원 {i === 0 && <GridBadge tone="ok">추천</GridBadge>}
              </>
            }
            sub={`${c.supplierName ?? "공급처 없음"} · 출고일과 ${c.dateGap}일 차이${i === 0 ? " — 날짜가 가장 가깝습니다" : ""}`}
          />
        ))}
        {selected && canManage && (
          <div className="erp-u-mt-8">
            <label className="erp-u-muted" htmlFor="shortfall-qty">
              연결 수량 (최대 {formatNumber(maxTake)})
            </label>
            <input id="shortfall-qty" className="erp-input erp-u-w-full" inputMode="decimal" placeholder={String(maxTake)} value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
            {newCost !== null && (
              <p className="erp-u-mt-8">
                원가 {formatNumber(row.unitCost)} → <b>{formatNumber(newCost)}</b>{" "}
                <span className={newCost > row.unitCost ? "erp-u-danger" : "erp-u-muted"}>
                  ({newCost >= row.unitCost ? "+" : "−"}
                  {formatNumber(Math.abs(Math.round((newCost - row.unitCost) * row.quantity)))}원)
                </span>
              </p>
            )}
            <p className="erp-detail-side-note">판매 금액·세금계산서는 바뀌지 않고 원가만 갱신됩니다.</p>
            <button type="button" className="erp-btn erp-btn-primary erp-u-w-full erp-u-mt-8" disabled={!valid} onClick={() => setConfirm(true)}>
              연결 미리보기
            </button>
          </div>
        )}
        {!canManage && <p className="erp-detail-side-note">연결은 관리자·매니저만 할 수 있습니다.</p>}
        <FormMessage state={message} />
        {confirm && selected && (
          <ConfirmDialog
            title="입고분과 연결할까요?"
            body={`${row.productName} ${formatNumber(take)}개를 ${md(selected.purchaseDate)} 입고분(${formatNumber(selected.unitCost)}원)과 연결합니다. 원가는 ${formatNumber(row.unitCost)}에서 ${formatNumber(newCost ?? row.unitCost)}으로 바뀝니다. 판매 금액·세금계산서는 그대로입니다.`}
            confirmLabel="연결"
            onConfirm={async () => {
              await runLink();
              startTransition(() => {
                setPick(null);
                setQtyText("");
              });
            }}
            onClose={() => setConfirm(false)}
          />
        )}
      </div>
    ),
  };
  return <DetailSideShell ariaLabel="선택한 출고 상세" emptyText="" content={content} />;
}

function LinkedPanel({ row, canManage }: { row: LinkedRow | null; canManage: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();
  if (!row) return <DetailSideShell ariaLabel="선택한 연결 상세" emptyText="행을 선택하면 연결 내용이 여기에 보입니다." content={null} />;
  const content = {
    title: `${row.productName} · 연결 ${formatNumber(row.quantity)}`,
    subtitle: [row.docNo ? `전표 ${row.docNo}` : null, `출고 ${md(row.orderDate)}`].filter(Boolean).join(" · "),
    kv: [
      { label: "연결 입고분", value: `${md(row.purchaseDate)} · ${formatNumber(row.purchaseCost)}원` },
      { label: "원가 변경", value: `${formatNumber(row.oldCost)} → ${formatNumber(row.newCost)}` },
      { label: "연결일", value: formatKstDateTime(row.linkedAt, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }) },
    ],
    extra: (
      <div className="erp-detail-side-sec">
        <h4>연결 해제</h4>
        <p className="erp-detail-side-note">잘못 연결했다면 해제하세요. 원가가 임시 원가(품목 원가)로 돌아가고 입고분 남은 수량이 복구됩니다.</p>
        {canManage ? (
          <button type="button" className="erp-btn erp-u-w-full erp-u-mt-8" onClick={() => setConfirm(true)}>
            연결 해제
          </button>
        ) : (
          <p className="erp-detail-side-note">해제는 관리자·매니저만 할 수 있습니다.</p>
        )}
        <FormMessage state={message} />
        {confirm && (
          <ConfirmDialog
            title="연결을 해제할까요?"
            body="원가가 임시 원가로 돌아가고 입고분 남은 수량이 복구됩니다. 판매 금액·세금계산서는 그대로입니다."
            confirmLabel="해제"
            onConfirm={async () => {
              const res = await unlinkShortfall(row.historyId);
              if ("error" in res) throw new Error(res.error);
              setMessage({ success: res.success });
            }}
            onClose={() => setConfirm(false)}
          />
        )}
      </div>
    ),
  };
  return <DetailSideShell ariaLabel="선택한 연결 상세" emptyText="" content={content} />;
}
