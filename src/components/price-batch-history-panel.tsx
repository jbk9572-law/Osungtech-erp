"use client";

import { Fragment, useEffect, useState } from "react";
import { FormMessage } from "@/components/form-message";
import { loadPriceBatchItems, loadPriceBatches, undoPriceChanges } from "@/lib/party-price-actions";
import { PRICE_KIND, type BatchItem, type BatchRecord, type PriceKind } from "@/lib/party-price-kind";
import { changePercent, formatPercent } from "@/lib/party-price-calc";
import { formatKstDateTime } from "@/lib/kst-date";
import { formatNumber } from "@/lib/format-number";
import { PriceHistoryLines } from "@/components/price-history-lines";

// [단가 관리] 창의 [변경 이력] 탭 — 번호별로 되돌린다. 되돌리기는 "그 뒤 다른 변경이 없는 줄"만 원래 단가로 복구하고, 그 뒤 바뀐 줄은 건드리지 않고 알려 준다(DB 함수 undo_price_batch).
// kinds: 보여 줄 종류(품목 기준 창은 판매·매입 둘 다, 거래처 상세는 그 한 가지). onChanged: 되돌리기가 있었음을 창에 알린다(다른 탭의 단가를 다시 불러오게).
export function PriceBatchHistoryPanel({ kinds, canEdit, onChanged }: { kinds: PriceKind[]; canEdit: boolean; onChanged: () => void }) {
  // 줄별 = 검색·한눈에 보기(보기 전용), 묶음별 = 번호별로 내용 보기·되돌리기
  const [view, setView] = useState<"lines" | "batches">("lines");
  return (
    <div className="erp-modal-body erp-price-edit-body">
      <div className="erp-seg erp-price-hist-view" role="group" aria-label="이력 보기 방식">
        <button type="button" className={view === "lines" ? "active" : undefined} onClick={() => setView("lines")}>
          줄별
        </button>
        <button type="button" className={view === "batches" ? "active" : undefined} onClick={() => setView("batches")}>
          묶음별
        </button>
      </div>
      {view === "lines" ? (
        <PriceHistoryLines kinds={kinds} />
      ) : (
        <>
          {kinds.map((kind) => (
            <HistorySection key={kind} kind={kind} title={kinds.length > 1} canEdit={canEdit} onChanged={onChanged} />
          ))}
          <p className="erp-u-muted erp-u-mt-8">되돌리기는 그 뒤 다른 변경이 없는 줄만 원래 단가로 복구하고, 그 뒤에 바뀐 줄은 건드리지 않고 알려 줍니다. 한 번만 할 수 있으며 관리자·매니저만 사용할 수 있습니다.</p>
        </>
      )}
    </div>
  );
}

function HistorySection({ kind, title, canEdit, onChanged }: { kind: PriceKind; title: boolean; canEdit: boolean; onChanged: () => void }) {
  const k = PRICE_KIND[kind];
  const [rows, setRows] = useState<BatchRecord[] | null>(null);
  const [error, setError] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string } | undefined>();
  const [openId, setOpenId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, { items: BatchItem[]; total: number } | "error" | "loading">>({});

  async function toggle(id: string) {
    if (openId === id) return setOpenId(null);
    setOpenId(id);
    if (details[id] && details[id] !== "error") return;
    setDetails((d) => ({ ...d, [id]: "loading" }));
    const r = await loadPriceBatchItems(kind, id).catch(() => null);
    setDetails((d) => ({ ...d, [id]: r ?? "error" }));
  }

  const load = () =>
    loadPriceBatches(kind).then((r) => {
      if (!r) return setError(true);
      setRows(r);
    });
  useEffect(() => {
    let alive = true;
    loadPriceBatches(kind).then((r) => {
      if (!alive) return;
      if (!r) return setError(true);
      setRows(r);
    });
    return () => {
      alive = false;
    };
  }, [kind]);

  async function undo(id: string) {
    setBusy(true);
    const r = await undoPriceChanges(kind, id).catch(() => ({ error: "되돌리지 못했습니다." }) as { error: string });
    setBusy(false);
    setConfirmId(null);
    if ("error" in r) return setMessage({ error: r.error });
    onChanged();
    setMessage({ success: `${formatNumber(r.restored)}줄을 되돌렸습니다.${r.skipped ? ` ${formatNumber(r.skipped)}줄은 그 뒤 바뀌었거나 이미 반영돼 그대로 둡니다.` : ""}` });
    void load();
  }

  return (
    <section>
      {title && <div className="erp-price-edit-step-title">{k.priceLabel} 변경 이력</div>}
      {error ? (
        <p className="erp-u-danger">이력을 불러오지 못했습니다.</p>
      ) : !rows ? (
        <p className="erp-u-muted">불러오는 중…</p>
      ) : (
        <>
          <div className="erp-grid-wrap">
            <table className="erp-grid erp-price-edit-grid">
              <thead>
                <tr>
                  <th>변경 일시</th>
                  <th>내용</th>
                  <th>사유</th>
                  <th>상태</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <Fragment key={b.id}>
                  <tr className={openId === b.id ? "master-active" : undefined}>
                    <td>
                      <b>{formatKstDateTime(b.createdAt, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</b>
                      <span className="erp-price-hist-sub">
                        #{b.batchNo} · {b.createdByName ?? "-"}
                      </span>
                    </td>
                    <td>
                      {[b.appliedCount ? `${formatNumber(b.appliedCount)}줄 바로 적용` : "", b.scheduledCount ? `${formatNumber(b.scheduledCount)}줄 예약` : "", b.baseCount ? `기본가 ${formatNumber(b.baseCount)}개` : ""].filter(Boolean).join(" · ") || "-"}
                    </td>
                    <td>{b.memo ?? <span className="erp-u-muted">-</span>}</td>
                    <td>
                      {b.undoneAt ? <span className="erp-badge erp-badge-muted">되돌림</span> : <span className="erp-badge erp-badge-success">적용됨</span>}
                      {b.undoneAt && b.undoSkipped ? <span className="erp-price-hist-sub">{formatNumber(b.undoSkipped)}줄은 그 뒤 바뀌어 유지</span> : null}
                    </td>
                    <td className="erp-price-edit-actions-cell">
                      <button type="button" className="erp-btn erp-btn-sm" aria-expanded={openId === b.id} onClick={() => void toggle(b.id)}>
                        {openId === b.id ? "접기 ▴" : "내용 보기 ▾"}
                      </button>{" "}
                      {canEdit && !b.undoneAt &&
                        (confirmId === b.id ? (
                          <button type="button" className="erp-btn erp-btn-sm erp-btn-primary" disabled={busy} onClick={() => void undo(b.id)}>
                            {busy ? "되돌리는 중…" : "정말 되돌리기"}
                          </button>
                        ) : (
                          <button type="button" className="erp-btn erp-btn-sm" disabled={busy} onClick={() => setConfirmId(b.id)}>
                            되돌리기
                          </button>
                        ))}
                    </td>
                  </tr>
                  {openId === b.id && (
                    <tr>
                      <td colSpan={5}>
                        <BatchDetail kind={kind} state={details[b.id]} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={5} className="erp-grid-empty">
                      아직 일괄 변경 기록이 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <FormMessage state={message} />
        </>
      )}
    </section>
  );
}

const skuSpec = (sku: string, spec: string | null) => [sku, spec].filter(Boolean).join(" · ");

// 한 묶음 안의 줄 — 품목(이름·코드·규격) / 거래처(또는 기본가) / 이전 → 새 단가 / 변동. 품목이 바뀌는 곳마다 제목 줄을 둔다.
function BatchDetail({ kind, state }: { kind: PriceKind; state: { items: BatchItem[]; total: number } | "error" | "loading" | undefined }) {
  const k = PRICE_KIND[kind];
  if (!state || state === "loading") return <p className="erp-u-muted">불러오는 중…</p>;
  if (state === "error") return <p className="erp-u-danger">내용을 불러오지 못했습니다.</p>;
  if (!state.items.length) return <p className="erp-u-muted">기록된 줄이 없습니다.</p>;
  return (
    <>
      <table className="erp-grid erp-price-edit-grid">
        <thead>
          <tr>
            <th>{k.partyLabel}</th>
            <th className="num">이전 단가</th>
            <th className="num">새 단가</th>
            <th className="num">변동</th>
            <th>구분</th>
          </tr>
        </thead>
        <tbody>
          {state.items.map((it, i) => {
            const head = i === 0 || it.productId !== state.items[i - 1].productId;
            const pct = changePercent(it.oldPrice, it.newPrice);
            return (
              <Fragment key={i}>
                {head && (
                  <tr className="erp-price-edit-grp">
                    <td colSpan={5}>
                      {it.productName}
                      <span className="erp-price-edit-grp-meta">{skuSpec(it.sku, it.spec)}</span>
                    </td>
                  </tr>
                )}
                <tr>
                  <td>{it.partyName ?? "기본가"}</td>
                  <td className="num">{it.oldPrice == null ? <span className="erp-u-muted">없음</span> : formatNumber(it.oldPrice)}</td>
                  <td className="num">
                    <b>{formatNumber(it.newPrice)}</b>
                  </td>
                  <td className="num">{pct != null ? <span className={pct > 0 ? "erp-price-up" : pct < 0 ? "erp-price-down" : undefined}>{formatPercent(pct)}</span> : null}</td>
                  <td>{it.itemType === "schedule" ? <span className="erp-badge erp-badge-warning">{it.effectiveDate ? `${it.effectiveDate.slice(5).replace("-", "/")}부터 예약` : "예약"}</span> : it.undoStatus === "restored" ? <span className="erp-badge erp-badge-muted">되돌림</span> : it.undoStatus ? <span className="erp-badge erp-badge-muted">되돌리기 제외</span> : <span className="erp-u-muted">적용됨</span>}</td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {state.total > state.items.length && <p className="erp-u-muted">앞 {formatNumber(state.items.length)}줄만 표시합니다(전체 {formatNumber(state.total)}줄).</p>}
    </>
  );
}
