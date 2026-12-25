"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadPriceHistory } from "@/lib/party-price-actions";
import { PRICE_KIND, type PriceHistoryFilter, type PriceHistoryLine, type PriceHistoryStatus, type PriceKind } from "@/lib/party-price-kind";
import { formatPercent } from "@/lib/party-price-calc";
import { lineDirection, linePercent, summarizeHistory } from "@/lib/party-price-history-calc";
import { formatKstDateTime } from "@/lib/kst-date";
import { formatNumber } from "@/lib/format-number";

// [단가 관리] 창 [변경 이력] 탭의 "줄별" 보기 — 묶음(번호)에 상관없이 누가·언제·어느 거래처의 어느 품목 단가를·얼마에서 얼마로·왜 바꿨는지를 한 표에서 검색한다.
// 되돌리기는 묶음 단위라 "묶음별" 보기(PriceBatchHistoryPanel)에서 한다 — 여기는 보기 전용이다.
type Line = PriceHistoryLine & { kind: PriceKind };
type Direction = NonNullable<PriceHistoryFilter["direction"]>;

const STATUS: Record<PriceHistoryStatus, { label: string; className: string }> = {
  scheduled: { label: "예약 중", className: "erp-badge erp-badge-info" },
  applied: { label: "적용됨", className: "erp-badge erp-badge-success" },
  cancelled: { label: "예약 취소", className: "erp-badge erp-badge-muted" },
  undone: { label: "되돌림", className: "erp-badge erp-badge-muted" },
};
const shortDate = (ymd: string) => ymd.slice(2).replace(/-/g, ".");

export function PriceHistoryLines({ kinds }: { kinds: PriceKind[] }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [direction, setDirection] = useState<Direction>("all");
  const [q, setQ] = useState("");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  // 서버에서 가져오기만 한다(상태는 건드리지 않는다) — 첫 조회(효과)와 [조회] 버튼이 같은 함수를 쓴다.
  const fetchAll = useCallback(async (filter: PriceHistoryFilter) => {
    const results = await Promise.all(kinds.map((kind) => loadPriceHistory(kind, filter).then((r) => (r ? { kind, r } : null)).catch(() => null)));
    if (results.some((x) => x === null)) return null;
    const ok = results as { kind: PriceKind; r: { lines: PriceHistoryLine[]; truncated: boolean } }[];
    return {
      lines: ok.flatMap(({ kind, r }) => r.lines.map((l) => ({ ...l, kind }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) as Line[],
      truncated: ok.some(({ r }) => r.truncated),
    };
  }, [kinds]);
  const show = (res: Awaited<ReturnType<typeof fetchAll>>) => {
    setBusy(false);
    if (!res) return setError(true);
    setError(false);
    setLines(res.lines);
    setTruncated(res.truncated);
  };
  const search = (filter: PriceHistoryFilter) => {
    const my = ++seq.current;
    setBusy(true);
    void fetchAll(filter).then((res) => {
      if (my === seq.current) show(res); // 그 사이 더 새로운 검색이 시작됐으면 이 결과는 버린다
    });
  };
  useEffect(() => {
    const my = ++seq.current;
    void fetchAll({ direction: "all" }).then((res) => {
      if (my === seq.current) show(res);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- show 는 상태 설정 함수만 쓰므로 첫 조회 때 한 번이면 된다
  }, [fetchAll]);

  const run = (next: Partial<{ direction: Direction }> = {}) => search({ from: from || undefined, to: to || undefined, direction: next.direction ?? direction, q: q.trim() || undefined });
  const summary = lines ? summarizeHistory(lines) : null;
  const multiKind = kinds.length > 1;
  const partyLabel = kinds.length === 1 ? PRICE_KIND[kinds[0]].partyLabel : "거래처·공급처";

  return (
    <section>
      <form
        className="erp-price-hist-filter"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <label className="erp-u-muted" htmlFor="price-hist-from">
          기간
        </label>
        <input id="price-hist-from" className="erp-input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="시작일" />
        <span aria-hidden>~</span>
        <input id="price-hist-to" className="erp-input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="종료일" />
        <div className="erp-seg" role="group" aria-label="인상·인하">
          {(["all", "up", "down"] as const).map((d) => (
            <button
              key={d}
              type="button"
              className={direction === d ? "active" : undefined}
              onClick={() => {
                setDirection(d);
                run({ direction: d });
              }}
            >
              {d === "all" ? "전체" : d === "up" ? "인상" : "인하"}
            </button>
          ))}
        </div>
        <input className="erp-input erp-price-hist-q" value={q} maxLength={50} onChange={(e) => setQ(e.target.value)} placeholder={`${partyLabel}·품목·사유 검색`} aria-label="검색어" />
        <button type="submit" className="erp-btn erp-btn-primary" disabled={busy}>
          {busy ? "조회 중…" : "조회"}
        </button>
      </form>
      {error ? (
        <p className="erp-u-danger">이력을 불러오지 못했습니다.</p>
      ) : !lines || !summary ? (
        <p className="erp-u-muted">불러오는 중…</p>
      ) : (
        <>
          <p className="erp-price-hist-summary">
            총 {formatNumber(summary.total)}줄 · <b>인상 {formatNumber(summary.up)}</b> · 인하 {formatNumber(summary.down)}
            {summary.avgUpPercent != null ? ` · 평균 인상률 ${formatPercent(summary.avgUpPercent)}` : ""}
          </p>
          <PriceHistoryTable lines={lines} multiKind={multiKind} partyLabel={partyLabel} />
          {truncated && <p className="erp-u-muted">최신 {formatNumber(lines.length)}줄만 표시합니다. 기간이나 검색어로 좁혀 보세요.</p>}
        </>
      )}
    </section>
  );
}

/** 줄별 이력 표 — 화면 상태와 분리해 둔 표시 전용 부분(같은 모양을 시험·시안에서도 그대로 그린다). */
export function PriceHistoryTable({ lines, multiKind, partyLabel }: { lines: Line[]; multiKind: boolean; partyLabel: string }) {
  return (
    <div className="erp-grid-wrap">
      <table className="erp-grid erp-price-edit-grid erp-price-hist-grid">
        <thead>
          <tr>
            <th>변경 일시</th>
            {multiKind && <th>구분</th>}
            <th>{partyLabel}</th>
            <th>품목</th>
            <th className="num">기존가 → 변경가</th>
            <th>적용일</th>
            <th>사유</th>
            <th>상태</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => {
            const pct = linePercent(l);
            const dir = lineDirection(l);
            const st = STATUS[l.status];
            return (
              <tr key={l.id}>
                <td>
                  <b>{formatKstDateTime(l.createdAt, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</b>
                  <span className="erp-price-hist-sub">
                    #{l.batchNo} · {l.createdByName ?? "-"}
                  </span>
                </td>
                {multiKind && <td>{PRICE_KIND[l.kind].priceLabel}</td>}
                <td>{l.partyName ?? "기본가"}</td>
                <td>
                  {l.productName}
                  <span className="erp-price-hist-sub">{[l.sku, l.spec].filter(Boolean).join(" · ")}</span>
                </td>
                <td className="num">
                  {l.oldPrice == null ? <span className="erp-u-muted">없음</span> : formatNumber(l.oldPrice)} → <b>{formatNumber(l.newPrice)}</b>
                  {dir === "new" ? (
                    <span className="erp-price-hist-sub">신규</span>
                  ) : pct != null ? (
                    <span className={`erp-price-hist-sub ${dir === "up" ? "erp-price-up" : dir === "down" ? "erp-price-down" : ""}`}>{formatPercent(pct)}</span>
                  ) : null}
                </td>
                <td>{l.effectiveDate ? shortDate(l.effectiveDate) : <span className="erp-u-muted">즉시</span>}</td>
                <td>{l.reason ?? <span className="erp-u-muted">사유 없음</span>}</td>
                <td>
                  <span className={st.className}>{st.label}</span>
                </td>
              </tr>
            );
          })}
          {!lines.length && (
            <tr>
              <td colSpan={multiKind ? 8 : 7} className="erp-grid-empty">
                조건에 맞는 변경 기록이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
