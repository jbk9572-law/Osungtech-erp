"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ModalOverlay } from "@/components/erp/modal-overlay";
import { FormMessage } from "@/components/form-message";
import { PartySearchSelect } from "@/components/party-search-select";
import { PricePastePanel } from "@/components/price-paste-panel";
import { applyPriceChanges, loadPartyNames, loadPriceMatrix, loadProductNames, undoPriceChanges } from "@/lib/party-price-actions";
import { PRICE_KIND, type BatchResult, type PriceChange, type PriceKind, type PriceMatrix, type UndoResult } from "@/lib/party-price-kind";
import { ROUND_UNIT_OPTIONS, applyBulkOp, changePercent, formatPercent, parsePriceInput, type BulkOp, type RoundUnit } from "@/lib/party-price-calc";
import type { PasteContext, PasteMatch } from "@/lib/party-price-paste";
import { formatNumber } from "@/lib/format-number";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { todayKstStr } from "@/lib/kst-date";

export type PriceEditTarget = { type: "products"; productIds: string[]; title: string } | { type: "party"; partyId: string; partyName: string };

type Entry = {
  key: string;
  productId: string;
  productName: string;
  partyId: string | null; // null = 품목의 기본 판매가
  partyName: string;
  price: number | null;
  scheduled: { price: number; date: string } | null;
  input: string;
  date: string;
  checked: boolean;
};

const CONFIRM_FROM = 10; // 이 줄 수 이상 바꾸면 "확인했습니다" 체크를 받는다
const keyOf = (productId: string, partyId: string | null) => `${productId}|${partyId ?? "base"}`;

function buildEntries(m: PriceMatrix, withBase: boolean, checked: boolean): Entry[] {
  const out: Entry[] = [];
  const names = new Map(m.products.map((p) => [p.id, p.name]));
  for (const p of m.products) {
    if (withBase && p.basePrice != null) out.push({ key: keyOf(p.id, null), productId: p.id, productName: p.name, partyId: null, partyName: "기본 판매가", price: p.basePrice, scheduled: null, input: "", date: "", checked: false });
    for (const r of m.rows.filter((x) => x.productId === p.id)) out.push({ key: keyOf(p.id, r.partyId), productId: p.id, productName: names.get(p.id) ?? "-", partyId: r.partyId, partyName: r.partyName, price: r.price, scheduled: r.scheduled ? { price: r.scheduled.price, date: r.scheduled.date } : null, input: "", date: "", checked });
  }
  return out;
}

// [단가 편집 · 일괄 변경] 창(C형 모달) — 한 품목(편집)·여러 품목·한 거래처(공급처)의 단가를 같은 표·같은 저장 함수로 다룬다. 매출(판매단가)·매입(매입단가) 공용.
//  · 줄마다 새 단가를 직접 고치거나, 체크한 줄에 +%/−%/금액/고정값을 한 번에 적용(반올림 단위 선택) · 적용일이 없으면 즉시, 내일 이후면 예약
//  · 저장은 DB 함수 하나로 전부 성공 또는 전부 취소 · 미리보기 뒤 다른 사람이 바꾼 줄은 덮어쓰지 않고 건너뛰며 알려 준다 · 저장 직후 [되돌리기]
/** onClose(changed): 창을 닫을 때 — changed 는 한 줄이라도 저장·되돌리기가 있었는가(부모가 화면을 새로 불러온다). */
export function PriceEditModal({ kind, target, onClose }: { kind: PriceKind; target: PriceEditTarget; onClose: (changed: boolean) => void }) {
  const k = PRICE_KIND[kind];
  const today = todayKstStr();
  const single = target.type === "products" && target.productIds.length === 1;
  const isParty = target.type === "party";
  const [matrix, setMatrix] = useState<PriceMatrix | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [includeBase, setIncludeBase] = useState(false);
  const [op, setOp] = useState<BulkOp>("percent");
  const [opValue, setOpValue] = useState("5");
  const [unit, setUnit] = useState<RoundUnit>(0);
  const [opDate, setOpDate] = useState("");
  const [memo, setMemo] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [parties, setParties] = useState<{ id: string; name: string }[] | null>(null);
  const [allProducts, setAllProducts] = useState<{ id: string; name: string; sku: string | null }[] | null>(null);
  const [addId, setAddId] = useState("");
  const [pasting, setPasting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [result, setResult] = useState<{ batch: BatchResult; undone: UndoResult | null } | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const changedRef = useRef(false);
  const close = () => onClose(changedRef.current);
  useKeyShortcut("F7", saveRef);

  const fetchMatrix = useCallback(() => loadPriceMatrix(kind, target.type === "party" ? { partyId: target.partyId } : { productIds: target.productIds }), [kind, target]);
  useEffect(() => {
    let alive = true;
    fetchMatrix().then((m) => {
      if (!alive) return;
      if (!m) return setLoadError(true);
      setMatrix(m);
      setEntries(buildEntries(m, k.hasBasePrice && target.type === "products", target.type !== "products" || !single));
    });
    return () => {
      alive = false;
    };
    // 창이 열릴 때 한 번만 불러온다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => entries.filter((e) => e.partyId !== null || includeBase), [entries, includeBase]);
  const patch = (key: string, p: Partial<Entry>) => setEntries((cur) => cur.map((e) => (e.key === key ? { ...e, ...p } : e)));
  const basisOf = (e: Entry) => e.price ?? matrix?.products.find((p) => p.id === e.productId)?.basePrice ?? null;

  const changes = useMemo(() => {
    const out: PriceChange[] = [];
    for (const e of visible) {
      const n = parsePriceInput(e.input);
      if (n == null) continue;
      const future = !!e.date && e.date > today;
      if (future || n !== e.price) out.push({ productId: e.productId, partyId: e.partyId, price: n, date: future ? e.date : null, expected: e.price });
    }
    return out;
  }, [visible, today]);
  const invalidRows = visible.filter((e) => e.input.trim() !== "" && parsePriceInput(e.input) == null).length;
  const scheduledCount = changes.filter((c) => c.date).length;
  const baseCount = changes.filter((c) => c.partyId === null).length;
  const overwriteCount = changes.filter((c) => !c.date && visible.some((e) => e.productId === c.productId && e.partyId === c.partyId && e.scheduled)).length;
  const checkedCount = visible.filter((e) => e.checked).length;
  const needConfirm = changes.length >= CONFIRM_FROM || baseCount > 0;

  function applyBulk() {
    const v = Number(opValue.replace(/,/g, ""));
    if (!Number.isFinite(v)) return setMessage({ tone: "error", text: "일괄 값에 올바른 숫자를 넣어 주세요." });
    if (checkedCount === 0) return setMessage({ tone: "error", text: "일괄 적용할 줄을 먼저 체크해 주세요." });
    let skipped = 0;
    setEntries((cur) =>
      cur.map((e) => {
        if (!e.checked || (e.partyId === null && !includeBase)) return e;
        const next = applyBulkOp(e.price, basisOf(e), op, v, unit);
        if (next == null) {
          skipped += 1;
          return e;
        }
        return { ...e, input: String(next), date: opDate };
      }),
    );
    setMessage(skipped ? { tone: "error", text: `${skipped}줄은 기준 단가가 없어 계산하지 못했습니다(고정값으로 넣거나 직접 입력).` } : null);
  }

  async function ensureParties() {
    if (parties) return;
    const list = await loadPartyNames(kind);
    setParties(list ?? []);
    if (!list) setMessage({ tone: "error", text: `${k.partyLabel} 목록을 불러오지 못했습니다.` });
  }
  async function ensureLists() {
    await ensureParties();
    if (isParty && !allProducts) {
      const list = await loadProductNames(kind);
      setAllProducts(list ?? []);
      if (!list) setMessage({ tone: "error", text: "품목 목록을 불러오지 못했습니다." });
    }
  }
  const productId = single && target.type === "products" ? target.productIds[0] : null;
  // 엑셀 붙여넣기가 이름을 찾는 범위 — 한 품목: 그 품목 고정 + 거래처 전체 / 여러 품목: 고른 품목 + 거래처 전체 / 한 거래처: 그 거래처 고정 + 품목 전체
  const pasteCtx: PasteContext = useMemo(() => {
    if (target.type === "party") return { layout: "product", products: allProducts ?? [], fixedParty: { id: target.partyId, name: target.partyName } };
    const prods = matrix?.products ?? [];
    if (single) return { layout: "party", parties: parties ?? [], fixedProduct: { id: prods[0]?.id ?? "", name: prods[0]?.name ?? "" } };
    return { layout: "product-party", parties: parties ?? [], products: prods.map((p) => ({ id: p.id, name: p.name, sku: p.sku })) };
  }, [target, matrix, single, parties, allProducts]);
  const pasteReady = target.type === "party" ? !!allProducts : !!parties;
  function addParty(id: string) {
    setAddId("");
    const p = parties?.find((x) => x.id === id);
    if (!p || !matrix || !productId || entries.some((e) => e.productId === productId && e.partyId === id)) return;
    const prod = matrix.products.find((x) => x.id === productId);
    setEntries((cur) => [{ key: keyOf(productId, id), productId, productName: prod?.name ?? "-", partyId: id, partyName: p.name, price: null, scheduled: null, input: "", date: "", checked: true }, ...cur]);
  }
  function applyPaste(matches: PasteMatch[]) {
    if (!matrix) return;
    setEntries((cur) => {
      const byKey = new Map(matches.map((m) => [keyOf(m.productId, m.partyId), m]));
      const updated = cur.map((e) => {
        const m = e.partyId ? byKey.get(e.key) : undefined;
        if (!m) return e;
        byKey.delete(e.key);
        return { ...e, input: String(m.price), date: m.date && m.date > today ? m.date : "" };
      });
      const added: Entry[] = [...byKey.values()].map((m) => ({ key: keyOf(m.productId, m.partyId), productId: m.productId, productName: m.productName, partyId: m.partyId, partyName: m.partyName, price: null, scheduled: null, input: String(m.price), date: m.date && m.date > today ? m.date : "", checked: false }));
      return [...added, ...updated];
    });
    setPasting(false);
    setMessage({ tone: "ok", text: `${matches.length}곳을 표에 채웠습니다. 확인 후 [저장]을 누르세요.` });
  }

  async function save() {
    if (invalidRows) return setMessage({ tone: "error", text: "단가에 올바르지 않은 값이 있습니다(0 이상의 숫자)." });
    if (!changes.length) return setMessage({ tone: "error", text: "바뀐 단가가 없습니다." });
    if (needConfirm && !confirmed) return setMessage({ tone: "error", text: "아래 [확인했습니다]에 체크한 뒤 저장해 주세요." });
    setSaving(true);
    setMessage(null);
    const res = await applyPriceChanges(kind, changes, memo).catch(() => ({ error: "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }) as { error: string });
    setSaving(false);
    if ("error" in res) return setMessage({ tone: "error", text: res.error });
    if (res.applied + res.scheduled + res.base > 0) changedRef.current = true;
    if (!res.skipped.length) return onClose(changedRef.current);
    setResult({ batch: res, undone: null });
  }

  async function reloadSkipped() {
    const m = await fetchMatrix();
    if (!m) return setMessage({ tone: "error", text: "다시 불러오지 못했습니다." });
    setMatrix(m);
    // 입력은 그대로 두고 "현재 단가"만 최신으로 — 건너뛴 줄이 새 단가 기준으로 다시 변경 대상이 된다.
    setEntries((cur) => {
      const fresh = new Map(buildEntries(m, true, false).map((e) => [e.key, e]));
      return cur.map((e) => {
        const f = fresh.get(e.key);
        return f ? { ...e, price: f.price, scheduled: f.scheduled } : e;
      });
    });
    setResult(null);
    setMessage({ tone: "ok", text: "최신 단가로 다시 불러왔습니다. 건너뛴 줄은 새 단가 기준으로 확인 후 다시 저장하세요." });
  }
  async function undo() {
    if (!result?.batch.batchId) return;
    setSaving(true);
    const r = await undoPriceChanges(kind, result.batch.batchId).catch(() => ({ error: "되돌리지 못했습니다." }) as { error: string });
    setSaving(false);
    if ("error" in r) return setMessage({ tone: "error", text: r.error });
    changedRef.current = true;
    setResult({ batch: result.batch, undone: r });
  }

  const title = target.type === "party" ? `${target.partyName} — ${k.priceLabel}` : single ? `${k.partyLabel}별 ${k.priceLabel} — ${matrix?.products[0]?.name ?? target.title}` : `${k.priceLabel} 일괄 변경 — ${target.title}`;
  const nameOfKey = (productId: string, partyId: string | null) => {
    const e = entries.find((x) => x.productId === productId && x.partyId === partyId);
    return e ? `${e.productName} · ${e.partyName}` : "-";
  };

  return (
    <ModalOverlay onClose={() => (saving ? undefined : close())} size="lg">
      <div className="erp-modal-title">
        {title}
        <button type="button" className="erp-modal-close" onClick={close} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="erp-modal-body">
        {loadError ? (
          <p className="erp-u-danger">단가를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>
        ) : !matrix ? (
          <p className="erp-u-muted">불러오는 중…</p>
        ) : result ? (
          <div aria-live="polite">
            {result.undone ? (
              <p>
                <b>되돌렸습니다.</b> {formatNumber(result.undone.restored)}줄 복구
                {result.undone.skipped ? `, ${formatNumber(result.undone.skipped)}줄은 그 뒤 바뀌어 그대로 둡니다.` : "."}
              </p>
            ) : (
              <>
                <p>
                  <b>{formatNumber(result.batch.applied + result.batch.scheduled + result.batch.base)}줄 저장했습니다.</b>
                  {result.batch.batchNo ? <span className="erp-u-muted"> 일괄 변경 번호 #{result.batch.batchNo}</span> : null}
                </p>
                <div className="erp-price-edit-conflict">
                  <b>{formatNumber(result.batch.skipped.length)}줄은 건너뛰었습니다 — 미리보기를 본 뒤 다른 사람이 먼저 바꾼 단가입니다.</b>
                  <ul>
                    {result.batch.skipped.slice(0, 10).map((s, i) => (
                      <li key={i}>
                        {nameOfKey(s.productId, s.partyId)}: 보신 단가 {s.expected == null ? "없음" : formatNumber(s.expected)} → 지금 {s.current == null ? "없음" : formatNumber(s.current)}
                        {s.actor ? ` (${s.actor}` : ""}
                        {s.updatedAt ? `${s.actor ? ", " : " ("}${s.updatedAt.slice(5, 16).replace("T", " ")} 변경)` : s.actor ? ")" : ""}
                      </li>
                    ))}
                    {result.batch.skipped.length > 10 && <li>… 외 {formatNumber(result.batch.skipped.length - 10)}줄</li>}
                  </ul>
                </div>
              </>
            )}
            <div className="erp-price-edit-bulk">
              {!result.undone && (
                <button type="button" className="erp-btn erp-btn-primary" onClick={reloadSkipped} disabled={saving}>
                  건너뛴 줄 다시 불러오기
                </button>
              )}
              {!result.undone && result.batch.batchId && (
                <button type="button" className="erp-btn" onClick={undo} disabled={saving}>
                  저장한 변경 되돌리기
                </button>
              )}
              <button type="button" className="erp-btn" onClick={close}>
                닫기
              </button>
            </div>
            <FormMessage state={message ? (message.tone === "error" ? { error: message.text } : { success: message.text }) : undefined} />
          </div>
        ) : (
          <>
            {matrix.truncated && <p className="erp-u-danger">줄이 많아 처음 {formatNumber(2000)}줄만 불러왔습니다. 품목·거래처를 나눠서 변경해 주세요.</p>}
            <div className="erp-price-edit-bulk">
              <b>체크한 줄에 일괄 적용</b>
              <select className="erp-input" value={op} onChange={(e) => setOp(e.target.value as BulkOp)} aria-label="일괄 적용 방식">
                <option value="percent">% 올리기/내리기</option>
                <option value="amount">금액 더하기/빼기</option>
                <option value="set">이 단가로 고정</option>
              </select>
              <input className="erp-input erp-price-edit-num" inputMode="decimal" value={opValue} onChange={(e) => setOpValue(e.target.value)} aria-label="일괄 값" />
              <span className="erp-u-muted">{op === "percent" ? "%" : "원"}</span>
              <select className="erp-input" value={unit} onChange={(e) => setUnit(Number(e.target.value) as RoundUnit)} aria-label="반올림 단위">
                {ROUND_UNIT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <span className="erp-u-muted">적용일</span>
              <input type="date" className="erp-input" value={opDate} min={today} onChange={(e) => setOpDate(e.target.value)} aria-label="일괄 적용일" />
              <button type="button" className="erp-btn" onClick={applyBulk}>
                표에 반영
              </button>
              {single && (
                <button type="button" className="erp-btn" onClick={() => void ensureParties()}>
                  + {k.partyLabel} 추가
                </button>
              )}
              <button
                type="button"
                className="erp-btn"
                onClick={() => {
                  setPasting(true);
                  void ensureLists();
                }}
              >
                엑셀 붙여넣기
              </button>
            </div>
            <div className="erp-price-edit-bulk">
              <b>메모</b>
              <input className="erp-input erp-price-edit-memo" value={memo} maxLength={200} onChange={(e) => setMemo(e.target.value)} placeholder="예: 12월 원가 인상 반영" aria-label="변경 메모" />
              <span className="erp-u-muted">변경 이력에 남습니다</span>
              {k.hasBasePrice && !isParty && (
                <label className="erp-price-edit-base">
                  <input type="checkbox" checked={includeBase} onChange={(e) => setIncludeBase(e.target.checked)} /> <b>기본 판매가도 같이 변경</b>
                </label>
              )}
            </div>
            {includeBase && <p className="erp-u-muted">기본가를 바꾸면 단가가 따로 없는 {k.partyLabel}의 다음 거래 단가도 함께 바뀝니다. 이미 입력된 전표는 바뀌지 않습니다.</p>}
            {pasting && <PricePastePanel ctx={pasteCtx} ready={pasteReady} partyLabel={k.partyLabel} existingKeys={new Set(entries.filter((e) => e.partyId).map((e) => e.key))} onApply={applyPaste} onClose={() => setPasting(false)} />}
            {parties && single && !pasting && (
              <div className="erp-u-mb-8">
                <PartySearchSelect parties={parties.filter((p) => !entries.some((e) => e.partyId === p.id))} value={addId} onChange={addParty} placeholder={`추가할 ${k.partyLabel} 검색`} hideNote />
              </div>
            )}
            <div className="erp-grid-wrap">
              <table className="erp-grid erp-price-edit-grid">
                <thead>
                  <tr>
                    <th className="erp-col-no">
                      <input type="checkbox" aria-label="전체 선택" checked={visible.length > 0 && checkedCount === visible.length} onChange={(e) => setEntries((cur) => cur.map((x) => ({ ...x, checked: e.target.checked })))} />
                    </th>
                    {!single && <th>품목</th>}
                    {!isParty && <th>{k.partyLabel}</th>}
                    <th className="num">현재 단가</th>
                    <th className="num erp-price-edit-col-price">새 단가</th>
                    <th className="num">변동</th>
                    <th className="erp-price-edit-col-date">적용일</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((e) => {
                    const n = parsePriceInput(e.input);
                    const future = !!e.date && e.date > today;
                    const changed = n != null && (future || n !== e.price);
                    const pct = changePercent(e.price ?? basisOf(e), n);
                    return (
                      <tr key={e.key} className={changed ? "is-changed" : undefined}>
                        <td className="erp-col-no">
                          <input type="checkbox" aria-label={`${e.productName} ${e.partyName} 선택`} checked={e.checked} onChange={(ev) => patch(e.key, { checked: ev.target.checked })} />
                        </td>
                        {!single && <td>{e.productName}</td>}
                        {!isParty && <td>{e.partyName}</td>}
                        <td className="num">
                          {e.price == null ? <span className="erp-u-muted">{basisOf(e) != null ? `기본가 ${formatNumber(basisOf(e) as number)}` : "미등록"}</span> : formatNumber(e.price)}
                          {e.scheduled && (
                            <span className="erp-u-muted">
                              {" "}
                              ({e.scheduled.date.slice(5).replace("-", "/")} → {formatNumber(e.scheduled.price)})
                            </span>
                          )}
                        </td>
                        <td className="num">
                          <input className="erp-input erp-u-w-full" inputMode="decimal" value={e.input} placeholder="변경 없음" aria-label={`${e.productName} ${e.partyName} 새 단가`} aria-invalid={e.input.trim() !== "" && n == null ? true : undefined} onChange={(ev) => patch(e.key, { input: ev.target.value })} />
                        </td>
                        <td className="num">{pct != null && n != null ? <span className={pct > 0 ? "erp-price-up" : pct < 0 ? "erp-price-down" : undefined}>{formatPercent(pct)}</span> : null}</td>
                        <td>
                          <input type="date" className="erp-input erp-u-w-full" value={e.date} min={today} aria-label={`${e.productName} ${e.partyName} 적용일`} onChange={(ev) => patch(e.key, { date: ev.target.value })} />
                        </td>
                        <td>{changed ? <span className="erp-badge">{future ? "예약 저장" : "즉시 반영"}</span> : e.scheduled ? <span className="erp-badge">예약 있음(유지)</span> : e.price == null ? <span className="erp-badge">기본가 적용</span> : <span className="erp-u-muted">변경 없음</span>}</td>
                      </tr>
                    );
                  })}
                  {!visible.length && (
                    <tr>
                      <td colSpan={8} className="erp-grid-empty">
                        등록된 {k.priceLabel}가 없습니다.{single ? ` 위 [+ ${k.partyLabel} 추가]로 처음 등록하세요.` : ""}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="erp-u-muted erp-u-mt-8">적용일을 비우면 저장 즉시 반영, 내일 이후 날짜를 넣으면 그날 자동 반영됩니다(예약). 이미 입력된 전표의 단가는 바뀌지 않고 앞으로 입력하는 전표부터 새 단가가 쓰입니다. 저장은 전부 성공하거나 전부 취소되며, 다른 사람이 먼저 바꾼 줄은 덮어쓰지 않고 건너뜁니다.</p>
            {needConfirm && changes.length > 0 && (
              <label className="erp-price-edit-confirm">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> <b>{formatNumber(changes.length)}줄을 바꿉니다.</b> 확인했습니다.
              </label>
            )}
            <FormMessage state={message ? (message.tone === "error" ? { error: message.text } : { success: message.text }) : undefined} />
          </>
        )}
      </div>
      {matrix && !result && (
        <div className="erp-price-edit-foot">
          <span className="erp-u-muted">
            변경 <b>{formatNumber(changes.length)}줄</b>
            {scheduledCount ? ` · 예약 ${formatNumber(scheduledCount)}건` : ""}
            {baseCount ? ` · 기본가 ${formatNumber(baseCount)}개` : ""}
            {overwriteCount ? ` · 예약은 유지(${formatNumber(overwriteCount)})` : ""}
            {" · 한도 2,000줄"}
          </span>
          <span className="erp-price-edit-foot-actions">
            <button type="button" className="erp-btn" onClick={close} disabled={saving}>
              취소
            </button>
            <button ref={saveRef} type="button" className="erp-btn erp-btn-primary" onClick={save} disabled={saving || changes.length === 0}>
              {saving ? "저장 중…" : "저장 F7"}
            </button>
          </span>
        </div>
      )}
    </ModalOverlay>
  );
}
