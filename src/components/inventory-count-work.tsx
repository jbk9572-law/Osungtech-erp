"use client";

// 재고 실사 작업 화면(모던) — 큰 C형 모달 안에서 수백 품목을 세어 넣는다(시안 v3, 개발헌법 12번 C형).
//  · 아직 안 센 품목(입력 안 함)과 0개로 센 품목을 구분한다. 안 센 품목은 저장하지 않는다(전산 수량 그대로).
//  · 입력은 이 브라우저에 자동 임시 저장되고, 닫았다 열면 [이어서 하기]로 되살린다.
//  · 전산 재고와 20% 이상(그리고 5개 이상) 차이 나는 품목이 있으면 저장 때 한 번 더 확인한다.
//  · 규칙은 lib/stock-count-work.ts(시험 있음), 저장은 기존 submitStockCount 그대로.
import { useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormFooterBar } from "@/components/erp/form-footer-bar";
import { useRouter } from "next/navigation";
import { submitStockCount } from "@/app/(dashboard)/inventory/actions";
import { AttentionBar } from "@/components/erp/attention-bar";
import { ViewTabs } from "@/components/erp/view-tabs";
import { GuardedLink } from "@/components/erp/guarded-link";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";
import { GridBadge } from "@/components/grid/badge";
import { RowNoCell, RowNoHead } from "@/components/grid/row-no-cell";
import { FormMessage } from "@/components/form-message";
import { usePersistedChoice } from "@/lib/use-persisted-choice";
import { PrintInPlaceButton } from "@/components/print-in-place-button";
import { WarehouseQuerySelect } from "@/components/warehouse-query-select";
import { formatNumber } from "@/lib/format-number";
import { formatKstDateTime } from "@/lib/kst-date";
import { packageUnitLabel } from "@/lib/package-qty";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import {
  countDraftKey,
  filterCountRows,
  isLargeCountDiff,
  parseCountDraft,
  parseCountInput,
  summarizeCount,
  type CountDraft,
  type CountEntered,
  type CountTab,
} from "@/lib/stock-count-work";
import type { CountRow } from "@/lib/inventory-count-types";

const FIRST_PAGE = 80; // 처음 그리는 줄 수 — 스크롤 끝에 닿으면 더 그린다(수백~수천 줄에서도 입력이 가볍게)
const NEXT_PAGE = 120;

const TABS: { key: CountTab; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "untouched", label: "입력 안 함" },
  { key: "entered", label: "입력함" },
  { key: "diff", label: "차이 있음" },
];

function tabCount(tab: CountTab, s: ReturnType<typeof summarizeCount>): number {
  return tab === "all" ? s.total : tab === "untouched" ? s.untouched : tab === "entered" ? s.entered : s.diff;
}

/** 수량 입력칸 — 빈 칸(안 셈)과 0(0개로 셈)을 구분한다. 계산식("=10+5", "12*3")은 칸을 벗어날 때 계산한다. */
function CountQtyInput({ value, onCommit, label }: { value: number | undefined; onCommit: (n: number | null) => void; label: string }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const [bad, setBad] = useState(false);
  // 밖에서 값이 바뀌면(이어서 하기·박스 칸 입력) 칸 글자도 맞춘다 — 입력 중에는 건드리지 않는다.
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value === undefined ? "" : String(value));
  }, [value]);
  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      data-count-qty
      aria-label={label}
      aria-invalid={bad || undefined}
      className={`erp-input erp-u-text-right${bad ? " erp-input-invalid" : ""}`}
      value={text}
      onFocus={(e) => {
        focused.current = true;
        e.currentTarget.select();
      }}
      onChange={(e) => {
        setText(e.target.value);
        const p = parseCountInput(e.target.value);
        setBad(p === "invalid");
        // 식이 아닌 순수 숫자는 입력하는 대로 반영해서 요약·차이가 바로 바뀐다(식은 칸을 벗어날 때 계산).
        if (p !== "invalid" && /^[0-9.,]*$/.test(e.target.value.trim())) onCommit(p);
      }}
      onBlur={() => {
        focused.current = false;
        const p = parseCountInput(text);
        if (p === "invalid") return; // 틀린 글자는 그대로 두고 붉게 표시 — 이전 값 유지
        onCommit(p);
        setText(p === null ? "" : String(p));
        setBad(false);
      }}
    />
  );
}

/** 박스 칸 — 박스 수를 넣으면 실사 수량을 박스 수 × 포장수량으로 채운다. 수량이 포장수량의 배수일 때만 박스 수를 보여 준다. */
function BoxInput({ row, quantity, onCommit }: { row: CountRow; quantity: number | undefined; onCommit: (n: number) => void }) {
  const base = row.basePackageQty ? Number(row.basePackageQty) : 0;
  const [text, setText] = useState("");
  if (!base || base <= 0) return <span className="erp-u-muted">-</span>;
  const boxes = quantity !== undefined && quantity > 0 && quantity % base === 0 ? String(quantity / base) : "";
  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={`${packageUnitLabel(row.unit, row.packageType)} 수`}
      placeholder={packageUnitLabel(row.unit, row.packageType)}
      className="erp-input erp-u-text-right"
      value={text || boxes}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const p = parseCountInput(text);
        if (p !== null && p !== "invalid") onCommit(Math.round(p * base * 1000) / 1000);
        setText("");
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur();
      }}
    />
  );
}

export function InventoryCountWork({
  rows,
  warehouseId,
  warehouses,
}: {
  rows: CountRow[];
  warehouseId: string;
  warehouses: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(submitStockCount, undefined);
  const [entered, setEntered] = useState<CountEntered>({});
  const [note, setNote] = useState("");
  // 인쇄용 실사표에서 전산 재고 0인 품목을 뺄지(이 브라우저에 기억)
  const [printZeroChoice, setPrintZeroChoice] = usePersistedChoice("count-print-skip-zero", ["0", "1"] as const, "0");
  const printSkipZero = printZeroChoice === "1";
  const [tab, setTab] = useState<CountTab>("all");
  const [category, setCategory] = useState("");
  const [keyword, setKeyword] = useState("");
  const [limit, setLimit] = useState(FIRST_PAGE);
  const [draft, setDraft] = useState<CountDraft | null>(null); // 이어서 할 수 있는 임시 저장본
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [confirmLarge, setConfirmLarge] = useState(false);
  const [done, setDone] = useState<{ count: number } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const confirmedRef = useRef(false);
  const draftKey = countDraftKey(warehouseId);
  const productIds = useMemo(() => new Set(rows.map((r) => r.productId)), [rows]);
  const categories = useMemo(() => [...new Set(rows.map((r) => r.categoryName).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "ko")), [rows]);
  useKeyShortcut("F7", submitRef);

  // 열릴 때 임시 저장본이 있으면 안내만 띄운다(자동으로 덮어쓰지 않는다).
  useEffect(() => {
    try {
      const d = parseCountDraft(localStorage.getItem(draftKey), productIds);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 저장소는 마운트 뒤에만 읽을 수 있다
      setDraft(d);
    } catch {
      /* 저장소를 못 읽어도 새 실사는 그대로 된다 */
    }
  }, [draftKey, productIds]);

  // 입력이 바뀌면 잠시 뒤 자동 임시 저장 — 빈 입력이면 저장본을 지운다.
  const dirty = Object.keys(entered).length > 0;
  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => {
      try {
        if (Object.keys(entered).length === 0) {
          if (!draft) localStorage.removeItem(draftKey);
          return;
        }
        const at = new Date().toISOString();
        localStorage.setItem(draftKey, JSON.stringify({ v: 1, savedAt: at, note, entered } satisfies CountDraft));
        setSavedAt(at);
      } catch {
        /* 저장 공간이 없거나 막혀 있으면 임시 저장만 건너뛴다 */
      }
    }, 800);
    return () => clearTimeout(t);
  }, [entered, note, draftKey, done, draft]);

  const summary = useMemo(() => summarizeCount(rows, entered), [rows, entered]);
  const visible = useMemo(() => filterCountRows(rows, entered, { tab, category, keyword }), [rows, entered, tab, category, keyword]);
  const shown = visible.slice(0, limit);
  const resetLimit = useCallback(() => setLimit(FIRST_PAGE), []);

  // 표 끝에 닿으면 다음 줄을 더 그린다.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || shown.length >= visible.length) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) setLimit((n) => n + NEXT_PAGE);
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown.length, visible.length]);

  function setQty(productId: string, n: number | null) {
    setEntered((prev) => {
      const next = { ...prev };
      if (n === null) delete next[productId];
      else next[productId] = n;
      return next;
    });
  }

  // 저장 대상 = 입력했고 전산과 다른 품목만.
  const changed = useMemo(
    () => rows.filter((r) => Object.prototype.hasOwnProperty.call(entered, r.productId) && entered[r.productId] !== r.systemQuantity),
    [rows, entered],
  );
  const payload = JSON.stringify(changed.map((r) => ({ productId: r.productId, systemQuantity: r.systemQuantity, countedQuantity: entered[r.productId] })));
  const bigRows = changed.filter((r) => isLargeCountDiff(r.systemQuantity, entered[r.productId]));

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (bigRows.length > 0 && !confirmedRef.current) {
      e.preventDefault();
      setConfirmLarge(true);
      return;
    }
    confirmedRef.current = false;
  }

  // 저장이 성공하면 임시 저장본을 지우고 완료 화면을 보여 준다.
  useEffect(() => {
    if (!state?.success) return;
    try {
      localStorage.removeItem(draftKey);
    } catch {
      /* 무시 */
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 서버 동작 결과에 반응
    setDone({ count: changed.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 성공 응답이 올 때 한 번만
  }, [state]);

  // Enter = 다음 칸, ↑↓ = 위·아래 칸, Ctrl+Enter = 저장.
  function onGridKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement;
    if (!t.hasAttribute("data-count-qty")) return;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submitRef.current?.click();
      return;
    }
    const dir = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" || e.key === "Enter" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    const inputs = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>("input[data-count-qty]")).filter((el) => el.offsetParent !== null);
    const i = inputs.indexOf(t as HTMLInputElement);
    inputs[i + dir]?.focus();
  }

  if (done) {
    return (
      <div className="erp-u-p-16">
        <p className="erp-u-bold">실사 결과를 저장했습니다 — {formatNumber(done.count)}개 품목이 조정되었습니다.</p>
        <p className="erp-u-muted erp-u-text-compact erp-u-mt-4">재고현황·입출고내역에 반영되었습니다. 실사 이력에서 자세한 내용을 볼 수 있습니다.</p>
        <FormFooterBar>
          <button type="button" className="erp-btn erp-btn-primary" onClick={() => router.push("/inventory/count")}>
            실사 이력으로
          </button>
        </FormFooterBar>
      </div>
    );
  }

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="erp-count-work">
      <input type="hidden" name="warehouse_id" value={warehouseId} />
      <input type="hidden" name="rows" value={payload} />
      <input type="hidden" name="note" value={note} />

      {draft && (
        <AttentionBar
          tone="info"
          title="이어서 하기"
          description={`${formatKstDateTime(draft.savedAt)}에 임시 저장된 입력 ${formatNumber(Object.keys(draft.entered).length)}개가 있습니다.`}
          actions={
            <>
              <button
                type="button"
                className="erp-btn erp-btn-primary"
                onClick={() => {
                  setEntered(draft.entered);
                  setNote(draft.note);
                  setDraft(null);
                }}
              >
                이어서 하기
              </button>
              <button
                type="button"
                className="erp-btn"
                onClick={() => {
                  try {
                    localStorage.removeItem(draftKey);
                  } catch {
                    /* 무시 */
                  }
                  setDraft(null);
                }}
              >
                새로 시작
              </button>
            </>
          }
        />
      )}

      <div className="erp-count-tools">
        <span className="erp-count-tools-left">
          {warehouses.length > 1 && <WarehouseQuerySelect warehouses={warehouses} value={warehouseId} />}
          <PrintInPlaceButton href={`/inventory/count/print?warehouseId=${encodeURIComponent(warehouseId)}${printSkipZero ? "&onlyNonZero=1" : ""}`} className="erp-btn">
            인쇄용 실사표
          </PrintInPlaceButton>
          <label className="erp-u-text-compact">
            <input
              type="checkbox"
              checked={printSkipZero}
              onChange={(e) => setPrintZeroChoice(e.target.checked ? "1" : "0")}
            />{" "}
            재고 0 제외
          </label>
          <GuardedLink href={`/inventory/count/scan?warehouseId=${encodeURIComponent(warehouseId)}`} className="erp-btn">
            QR 스캔 반영
          </GuardedLink>
        </span>
        <span className="erp-u-muted erp-u-text-compact">
          {savedAt ? <b className="erp-u-color-success">● {formatKstDateTime(savedAt)} 임시 저장됨</b> : dirty ? "입력 중…" : "입력하면 자동으로 임시 저장됩니다"}
        </span>
      </div>

      <div className="erp-field erp-u-mt-8">
        <label htmlFor="count-note">사유 / 메모 (선택)</label>
        <input id="count-note" type="text" autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 11월 말 정기 실사, 파손 3개 폐기 등 — 나중에 이력에서 원인을 되짚어볼 때 도움이 됩니다" className="erp-input erp-u-w-full" />
      </div>

      <p className="erp-count-summary-m" aria-live="polite">
        입력 <b>{formatNumber(summary.entered)}/{formatNumber(summary.total)}</b> · 차이 <b>{formatNumber(summary.diff)}</b>
        {summary.large > 0 && <> · <b className="erp-u-danger">큰 오차 {formatNumber(summary.large)}</b></>}
      </p>
      <ListSummaryBar
        items={[
          { label: "전체", value: `${formatNumber(summary.total)}개` },
          { label: "입력함", value: `${formatNumber(summary.entered)}개 (${summary.total ? Math.round((summary.entered / summary.total) * 100) : 0}%)` },
          { label: "안 센 품목", value: `${formatNumber(summary.untouched)}개` },
          { label: "차이 있음", value: `${formatNumber(summary.diff)}개` },
          { label: "순 증감", value: `${summary.net > 0 ? "+" : summary.net < 0 ? "−" : ""}${formatNumber(Math.abs(summary.net))}` },
        ]}
        trailing={<progress className="erp-progress" max={Math.max(summary.total, 1)} value={summary.entered} aria-label="입력 진행률" />}
      />

      <ViewTabs
        ariaLabel="보기"
        active={tab}
        tabs={TABS.map((t) => ({ key: t.key, label: t.label, count: formatNumber(tabCount(t.key, summary)) }))}
        onSelect={(k) => {
          setTab(k as CountTab);
          resetLimit();
        }}
        tools={
          <>
          {categories.length > 0 && (
            <select
              className="erp-input"
              aria-label="분류"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                resetLimit();
              }}
            >
              <option value="">분류 전체</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <input
            type="search"
            autoComplete="off"
            className="erp-input"
            placeholder="품목·SKU 검색"
            aria-label="품목·SKU 검색"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              resetLimit();
            }}
          />
        </>
        }
      />

      <FormMessage state={state} />

      <div className="erp-count-scroll" onKeyDown={onGridKeyDown}>
        <div className="erp-grid-wrap erp-sheet has-card-view">
          <table className="erp-grid">
            <thead>
              <tr>
                <RowNoHead />
                <th>SKU</th>
                <th>품목명</th>
                <th>포장</th>
                <th className="num">전산 실재고</th>
                <th className="num">실사 수량</th>
                <th className="num">박스</th>
                <th className="num">차이</th>
                <th>비고</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const has = Object.prototype.hasOwnProperty.call(entered, r.productId);
                const q = has ? entered[r.productId] : undefined;
                const d = q === undefined ? null : q - r.systemQuantity;
                const big = q !== undefined && isLargeCountDiff(r.systemQuantity, q);
                return (
                  <tr key={r.productId} className={big ? "erp-row-low" : undefined}>
                    <RowNoCell n={i + 1} />
                    <td>{r.sku}</td>
                    <td>
                      {r.name}
                      {r.spec ? <span className="erp-u-muted"> · {r.spec}</span> : null}
                    </td>
                    <td className="erp-u-muted">{r.basePackageQty ? `1${packageUnitLabel(r.unit, r.packageType)}=${formatNumber(Number(r.basePackageQty))}${r.unit ?? ""}` : "-"}</td>
                    <td className="num">
                      {formatNumber(r.systemQuantity)}
                      {r.pendingIn ? <div className="erp-u-muted erp-u-text-compact">예정 입고 +{formatNumber(r.pendingIn)}</div> : null}
                      {r.pendingOut ? <div className="erp-u-muted erp-u-text-compact">예정 출고 −{formatNumber(r.pendingOut)}</div> : null}
                    </td>
                    <td className="num">
                      <CountQtyInput value={q} onCommit={(n) => setQty(r.productId, n)} label={`${r.name} 실사 수량`} />
                    </td>
                    <td className="num">
                      <BoxInput row={r} quantity={q} onCommit={(n) => setQty(r.productId, n)} />
                    </td>
                    <td className={`num ${d === null ? "erp-u-muted" : d < 0 ? "erp-u-danger" : ""}`}>{d === null ? "-" : `${d > 0 ? "+" : ""}${formatNumber(d)}`}</td>
                    <td>
                      {big ? (
                        <GridBadge tone="warn" title="전산 재고와 20% 이상 차이 납니다 — 저장할 때 한 번 더 확인합니다.">
                          차이 큼 ({d! < 0 ? "−" : "+"}
                          {Math.round((Math.abs(d!) / Math.max(Math.abs(r.systemQuantity), 1)) * 100)}%)
                        </GridBadge>
                      ) : d !== null && d !== 0 ? (
                        <GridBadge tone="info">조정</GridBadge>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={9} className="erp-grid-empty">
                    {keyword || category ? "검색 결과가 없습니다." : tab === "diff" ? "차이 있는 품목이 없습니다." : tab === "untouched" ? "안 센 품목이 없습니다." : "표시할 품목이 없습니다."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* 좁은 화면 — 같은 입력 상태를 쓰는 카드 목록(표는 .has-card-view 가 숨긴다) */}
        <div className="erp-row-card-list">
          {shown.map((r) => {
            const has = Object.prototype.hasOwnProperty.call(entered, r.productId);
            const q = has ? entered[r.productId] : undefined;
            const d = q === undefined ? null : q - r.systemQuantity;
            const big = q !== undefined && isLargeCountDiff(r.systemQuantity, q);
            return (
              <div className="erp-row-card" key={r.productId}>
                <div className="erp-row-card-head">
                  <span className="erp-row-card-partner">{r.name}</span>
                  <span className="erp-row-card-date">{r.sku}</span>
                </div>
                <div className="erp-u-muted erp-u-text-compact">
                  전산 {formatNumber(r.systemQuantity)}
                  {r.pendingIn ? ` · 예정 입고 +${formatNumber(r.pendingIn)}` : ""}
                  {r.basePackageQty ? ` · 1${packageUnitLabel(r.unit, r.packageType)}=${formatNumber(Number(r.basePackageQty))}` : ""}
                </div>
                <div className="erp-count-card-inputs">
                  <CountQtyInput value={q} onCommit={(n) => setQty(r.productId, n)} label={`${r.name} 실사 수량`} />
                  <BoxInput row={r} quantity={q} onCommit={(n) => setQty(r.productId, n)} />
                  <b className={d === null ? "erp-u-muted" : d < 0 ? "erp-u-danger" : ""}>{d === null ? "-" : `${d > 0 ? "+" : ""}${formatNumber(d)}`}</b>
                </div>
                {big && <GridBadge tone="warn">차이 큼</GridBadge>}
              </div>
            );
          })}
        </div>
        <div ref={sentinelRef} aria-hidden />
      </div>

      <FormFooterBar
        summary={
          <>
            <span>
              {formatNumber(shown.length)}/{formatNumber(visible.length)}개 표시 · <b>Enter</b> 다음 칸 · <b>↑↓</b> 이동 · <b>F7</b> 저장
            </span>
            <span>
              차이 있는 <b>{formatNumber(summary.diff)}개</b>가 조정으로 저장됩니다
              {bigRows.length > 0 && (
                <>
                  {" "}
                  · <b className="erp-u-danger">큰 오차 {formatNumber(bigRows.length)}개 확인 필요</b>
                </>
              )}
            </span>
          </>
        }
      >
        <button type="button" className="erp-btn" onClick={() => router.back()}>
          닫기
        </button>
        <button ref={submitRef} type="submit" disabled={pending || changed.length === 0} className="erp-btn erp-btn-primary">
          {pending ? (
            <>
              <span className="erp-spinner" aria-hidden /> 저장 중...
            </>
          ) : (
            `저장 (${formatNumber(changed.length)}건) F7`
          )}
        </button>
      </FormFooterBar>

      {confirmLarge && (
        <ConfirmDialog
          title={`큰 오차 ${bigRows.length}개를 확인해 주세요`}
          body={
            <div>
              <p>전산 재고와 20% 이상 차이 나는 품목입니다. 맞게 센 값이 맞나요?</p>
              <ul className="erp-u-mt-8">
                {bigRows.slice(0, 8).map((r) => (
                  <li key={r.productId}>
                    {r.sku} · 전산 {formatNumber(r.systemQuantity)} → 실사 {formatNumber(entered[r.productId])}
                  </li>
                ))}
                {bigRows.length > 8 && <li>… 외 {bigRows.length - 8}개 (차이 있음 탭에서 확인)</li>}
              </ul>
            </div>
          }
          confirmLabel="맞음, 저장"
          onConfirm={async () => {
            confirmedRef.current = true;
            formRef.current?.requestSubmit();
          }}
          onClose={() => setConfirmLarge(false)}
        />
      )}
    </form>
  );
}
