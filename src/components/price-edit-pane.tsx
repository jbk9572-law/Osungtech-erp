"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChoiceCard } from "@/components/erp/choice-card";
import { ConfirmDialog } from "@/components/erp/confirm-dialog";
import { FormMessage } from "@/components/form-message";
import { PartySearchSelect } from "@/components/party-search-select";
import { PricePastePanel } from "@/components/price-paste-panel";
import { applyPriceChanges, loadPartyNames, loadPriceMatrix, loadProductNames, undoPriceChanges } from "@/lib/party-price-actions";
import { MATRIX_MAX_PRODUCTS, PRICE_KIND, type BatchResult, type PriceChange, type PriceKind, type PriceMatrix, type UndoResult } from "@/lib/party-price-kind";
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
  sku: string;
  spec: string | null;
  partyId: string;
  partyName: string;
  price: number | null;
  scheduled: { price: number; date: string } | null;
  input: string;
  checked: boolean;
};

// 무엇을 하시겠어요? — 세 가지 중 하나. percent: 체크한 줄에 규칙으로 계산(새 단가가 바로 채워진다) / direct: 줄마다 새 단가를 직접 입력 / paste: 엑셀에서 붙여넣기
type Mode = "percent" | "direct" | "paste";
// 규칙 종류 — 사람 말로(올리기·내리기·금액·고정). 계산은 applyBulkOp(percent·amount·set + 부호 있는 값) 하나로 한다.
type Rule = "up" | "down" | "amount-up" | "amount-down" | "set";
const RULE_OPTIONS: { value: Rule; label: string; unit: string }[] = [
  { value: "up", label: "올리기", unit: "% 만큼" },
  { value: "down", label: "내리기", unit: "% 만큼" },
  { value: "amount-up", label: "금액 올리기", unit: "원 만큼" },
  { value: "amount-down", label: "금액 내리기", unit: "원 만큼" },
  { value: "set", label: "이 가격으로 고정", unit: "원" },
];
const ruleToOp = (rule: Rule, value: number): { op: BulkOp; value: number } =>
  rule === "up" ? { op: "percent", value } : rule === "down" ? { op: "percent", value: -value } : rule === "amount-up" ? { op: "amount", value } : rule === "amount-down" ? { op: "amount", value: -value } : { op: "set", value };

const CONFIRM_FROM = 10; // 이 줄 수 이상 바꾸면 저장 전에 한 번 더 확인한다
const keyOf = (productId: string, partyId: string | null) => `${productId}|${partyId ?? "base"}`;

function buildEntries(m: PriceMatrix, checked: boolean): Entry[] {
  const prod = new Map(m.products.map((p) => [p.id, p]));
  const out: Entry[] = [];
  for (const p of m.products) {
    for (const r of m.rows.filter((x) => x.productId === p.id)) {
      out.push({ key: keyOf(p.id, r.partyId), productId: p.id, productName: p.name, sku: prod.get(p.id)?.sku ?? "", spec: prod.get(p.id)?.spec ?? null, partyId: r.partyId, partyName: r.partyName, price: r.price, scheduled: r.scheduled ? { price: r.scheduled.price, date: r.scheduled.date } : null, input: "", checked });
    }
  }
  return out;
}

const skuSpec = (sku: string, spec: string | null) => [sku, spec].filter(Boolean).join(" · ");

// [단가 관리] 창의 한 탭(판매단가 또는 매입단가) — 한 품목·여러 품목·한 거래처(공급처)의 단가를 같은 표·같은 저장 함수로 다룬다.
//  · 위에서 아래로: ① 무엇을 하시겠어요 ② 얼마나 ③ 표에서 확인 → [N줄 저장하기]. 새 단가는 값을 넣는 즉시 표에 채워진다(별도 [반영] 버튼 없음).
//  · 적용일은 한 번에 하나(바로 적용 또는 날짜 지정 예약) — 줄마다 다른 날짜는 없다(그런 건 그 품목만 따로 검색해 바꾼다).
//  · 저장은 DB 함수 하나로 전부 성공 또는 전부 취소 · 미리보기 뒤 다른 사람이 바꾼 줄은 덮어쓰지 않고 건너뛰며 알려 준다 · 저장 직후 [되돌리기]
export function PriceEditPane({ kind, target, onDone, onHeading, onDirty }: { kind: PriceKind; target: PriceEditTarget; onDone: (changed: boolean) => void; onHeading?: (heading: string) => void; onDirty?: (changedRows: number) => void }) {
  const k = PRICE_KIND[kind];
  const today = todayKstStr();
  const isParty = target.type === "party";
  const single = target.type === "products" && target.productIds.length === 1;
  const [matrix, setMatrix] = useState<PriceMatrix | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [baseInput, setBaseInput] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<Mode>(single ? "direct" : "percent");
  const [rule, setRule] = useState<Rule>("up");
  const [ruleValue, setRuleValue] = useState(""); // 비워 둔다 — 기본값이 있으면 열자마자 모든 줄이 바뀐 상태가 돼 실수로 저장할 수 있다
  const [unit, setUnit] = useState<RoundUnit>(0);
  const [includeBase, setIncludeBase] = useState(false);
  const [when, setWhen] = useState<"now" | "date">("now");
  const [date, setDate] = useState("");
  const [more, setMore] = useState(false);
  const [memo, setMemo] = useState("");
  const [parties, setParties] = useState<{ id: string; name: string }[] | null>(null);
  const [allProducts, setAllProducts] = useState<{ id: string; name: string; sku: string | null }[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [addId, setAddId] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [result, setResult] = useState<{ batch: BatchResult; undone: UndoResult | null } | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const changedRef = useRef(false);
  useKeyShortcut("F7", saveRef);

  const fetchMatrix = useCallback(() => loadPriceMatrix(kind, target.type === "party" ? { partyId: target.partyId } : { productIds: target.productIds }), [kind, target]);
  useEffect(() => {
    let alive = true;
    fetchMatrix().then((m) => {
      if (!alive) return;
      if (!m) return setLoadError(true);
      setMatrix(m);
      setEntries(buildEntries(m, true));
      if (single && m.products[0]) onHeading?.([m.products[0].name, skuSpec(m.products[0].sku, m.products[0].spec)].filter(Boolean).join("  "));
    });
    return () => {
      alive = false;
    };
    // 창(탭)이 열릴 때 한 번만 불러온다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = (key: string, p: Partial<Entry>) => setEntries((cur) => cur.map((e) => (e.key === key ? { ...e, ...p } : e)));
  const productOf = (id: string) => matrix?.products.find((p) => p.id === id);
  const basisOf = (e: Entry) => e.price ?? productOf(e.productId)?.basePrice ?? null;
  const ruleNumber = Number(ruleValue.replace(/,/g, ""));
  const ruleOk = ruleValue.trim() !== "" && Number.isFinite(ruleNumber) && ruleNumber >= 0;
  const calc = (current: number | null, basis: number | null) => {
    const r = ruleToOp(rule, ruleNumber);
    return applyBulkOp(current, basis, r.op, r.value, unit);
  };
  // 규칙(percent) 모드의 새 단가는 저장하지 않고 매번 계산한다 — 값을 고치면 표가 바로 따라 바뀐다.
  const newOf = (e: Entry): number | null => (mode === "percent" ? (e.checked && ruleOk ? calc(e.price, basisOf(e)) : null) : parsePriceInput(e.input));
  const baseNewOf = (productId: string): number | null => {
    const p = productOf(productId);
    if (!p || p.basePrice == null) return mode === "percent" ? null : parsePriceInput(baseInput[productId] ?? "");
    if (mode === "percent") return includeBase && ruleOk ? calc(p.basePrice, p.basePrice) : null;
    return parsePriceInput(baseInput[productId] ?? "");
  };

  const future = when === "date" && !!date && date > today;
  const dateInvalid = when === "date" && !future;
  const changes = useMemo(() => {
    const out: PriceChange[] = [];
    const seenBase = new Set<string>();
    for (const e of entries) {
      const n = newOf(e);
      if (n == null) continue;
      if (future || n !== e.price) out.push({ productId: e.productId, partyId: e.partyId, price: n, date: future ? date : null, expected: e.price });
      if (k.hasBasePrice && !isParty && !seenBase.has(e.productId)) {
        seenBase.add(e.productId);
        const bn = baseNewOf(e.productId);
        const cur = productOf(e.productId)?.basePrice ?? null;
        if (bn != null && (future || bn !== cur)) out.push({ productId: e.productId, partyId: null, price: bn, date: future ? date : null, expected: cur });
      }
    }
    // 거래처 줄이 하나도 없는 품목(등록된 거래처 단가가 없는 품목)의 기본가만 바꾸는 경우
    if (k.hasBasePrice && !isParty && matrix) {
      for (const p of matrix.products) {
        if (seenBase.has(p.id)) continue;
        const bn = baseNewOf(p.id);
        if (bn != null && (future || bn !== p.basePrice)) out.push({ productId: p.id, partyId: null, price: bn, date: future ? date : null, expected: p.basePrice });
      }
    }
    return out;
    // newOf/baseNewOf 는 아래 값들로만 바뀐다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, baseInput, mode, rule, ruleValue, unit, includeBase, future, date, matrix]);
  const invalidRows = entries.filter((e) => mode !== "percent" && e.input.trim() !== "" && parsePriceInput(e.input) == null).length + Object.values(baseInput).filter((v) => v.trim() !== "" && parsePriceInput(v) == null).length;
  const baseCount = changes.filter((c) => c.partyId === null).length;
  const rowCount = changes.length;
  const skippedCalc = mode === "percent" && ruleOk ? entries.filter((e) => e.checked && newOf(e) == null).length : 0;
  const checkedCount = entries.filter((e) => e.checked).length;
  const needConfirm = rowCount >= CONFIRM_FROM || baseCount > 0;
  const avg = useMemo(() => {
    const ps = changes.map((c) => changePercent(entries.find((e) => e.productId === c.productId && e.partyId === c.partyId)?.price ?? (c.partyId === null ? (productOf(c.productId)?.basePrice ?? null) : null), c.price)).filter((x): x is number => x != null);
    return ps.length ? Math.round((ps.reduce((a, b) => a + b, 0) / ps.length) * 10) / 10 : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes]);
  useEffect(() => onDirty?.(result ? 0 : rowCount), [rowCount, result, onDirty]);

  // 규칙 → 직접 입력으로 바꿀 때: 계산된 새 단가를 입력칸에 채워 줘서 줄마다 고칠 수 있게 한다(값이 사라지지 않는다).
  function chooseMode(next: Mode) {
    if (next === mode) return;
    if (mode === "percent" && next !== "percent") {
      setEntries((cur) => cur.map((e) => ({ ...e, input: newOf(e) != null ? String(newOf(e)) : e.input })));
      if (includeBase && ruleOk) setBaseInput(Object.fromEntries((matrix?.products ?? []).map((p) => [p.id, baseNewOf(p.id) != null ? String(baseNewOf(p.id)) : (baseInput[p.id] ?? "")])));
    }
    setMode(next);
    setMessage(null);
    if (next === "paste") void ensureLists();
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
    setEntries((cur) => [...cur, { key: keyOf(productId, id), productId, productName: prod?.name ?? "-", sku: prod?.sku ?? "", spec: prod?.spec ?? null, partyId: id, partyName: p.name, price: null, scheduled: null, input: "", checked: true }]);
    setAdding(false);
  }
  function applyPaste(matches: PasteMatch[]) {
    if (!matrix) return;
    setEntries((cur) => {
      const byKey = new Map(matches.map((m) => [keyOf(m.productId, m.partyId), m]));
      const updated = cur.map((e) => {
        const m = byKey.get(e.key);
        if (!m) return e;
        byKey.delete(e.key);
        return { ...e, input: String(m.price) };
      });
      const added: Entry[] = [...byKey.values()].map((m) => {
        const prod = productOf(m.productId);
        return { key: keyOf(m.productId, m.partyId), productId: m.productId, productName: m.productName, sku: prod?.sku ?? "", spec: prod?.spec ?? null, partyId: m.partyId, partyName: m.partyName, price: null, scheduled: null, input: String(m.price), checked: false };
      });
      return [...added, ...updated];
    });
    setMode("direct");
    setMessage({ tone: "ok", text: `${matches.length}곳의 가격을 채웠습니다. 아래 표에서 확인한 뒤 [저장하기]를 누르세요.` });
  }

  function requestSave() {
    if (invalidRows) return setMessage({ tone: "error", text: "단가에 올바르지 않은 값이 있습니다(0 이상의 숫자)." });
    if (dateInvalid) return setMessage({ tone: "error", text: "적용일은 내일 이후 날짜를 골라 주세요(오늘 바로 적용하려면 [오늘 바로 적용])." });
    if (mode === "percent" && !ruleOk) return setMessage({ tone: "error", text: "바꿀 값을 숫자로 입력해 주세요(예: 5)." });
    if (!changes.length) return setMessage({ tone: "error", text: "바뀐 단가가 없습니다." });
    setMessage(null);
    if (needConfirm) setConfirming(true);
    else void save().catch(() => undefined); // 오류 문장은 save 안에서 이미 화면에 보여 준다
  }
  async function save() {
    setSaving(true);
    setMessage(null);
    const res = await applyPriceChanges(kind, changes, memo).catch(() => ({ error: "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }) as { error: string });
    setSaving(false);
    if ("error" in res) {
      setMessage({ tone: "error", text: res.error });
      throw new Error(res.error); // 확인 창 안에도 같은 문장을 보여 준다
    }
    if (res.applied + res.scheduled + res.base > 0) changedRef.current = true;
    if (!res.skipped.length) return onDone(changedRef.current);
    setResult({ batch: res, undone: null });
  }

  async function reloadSkipped() {
    const m = await fetchMatrix();
    if (!m) return setMessage({ tone: "error", text: "다시 불러오지 못했습니다." });
    setMatrix(m);
    // 입력은 그대로 두고 "현재 단가"만 최신으로 — 건너뛴 줄이 새 단가 기준으로 다시 변경 대상이 된다.
    setEntries((cur) => {
      const fresh = new Map(buildEntries(m, false).map((e) => [e.key, e]));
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

  const nameOfKey = (pid: string, partyId: string | null) => {
    if (partyId === null) return `${productOf(pid)?.name ?? "-"} · 기본가`;
    const e = entries.find((x) => x.productId === pid && x.partyId === partyId);
    return e ? `${e.productName} · ${e.partyName}` : "-";
  };
  const msgState = message ? (message.tone === "error" ? { error: message.text } : { success: message.text }) : undefined;
  const ruleUnit = RULE_OPTIONS.find((o) => o.value === rule)?.unit ?? "";
  const editableInputs = mode !== "percent";
  const colSpan = (mode === "percent" ? 1 : 0) + 4;

  const renderRow = (e: Entry) => {
    const n = newOf(e);
    const changed = n != null && (future || n !== e.price);
    const pct = changePercent(e.price ?? basisOf(e), n);
    return (
      <tr key={e.key} className={changed ? "is-changed" : undefined}>
        {mode === "percent" && (
          <td className="erp-col-no">
            <input type="checkbox" aria-label={`${e.productName} ${e.partyName} 선택`} checked={e.checked} onChange={(ev) => patch(e.key, { checked: ev.target.checked })} />
          </td>
        )}
        <td>
          {isParty ? (
            <>
              {e.productName}
              {skuSpec(e.sku, e.spec) && <span className="erp-price-edit-grp-meta">{skuSpec(e.sku, e.spec)}</span>}
            </>
          ) : (
            e.partyName
          )}
        </td>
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
          {editableInputs ? (
            <input className="erp-input erp-u-w-full" inputMode="decimal" value={e.input} placeholder="변경 없음" aria-label={`${e.productName} ${e.partyName} 새 단가`} aria-invalid={e.input.trim() !== "" && n == null ? true : undefined} onChange={(ev) => patch(e.key, { input: ev.target.value })} />
          ) : n != null ? (
            <b>{formatNumber(n)}</b>
          ) : (
            <span className="erp-u-muted">{e.checked && ruleOk ? "계산 불가" : "-"}</span>
          )}
        </td>
        <td className="num">{pct != null && n != null ? <span className={pct > 0 ? "erp-price-up" : pct < 0 ? "erp-price-down" : undefined}>{formatPercent(pct)}</span> : null}</td>
      </tr>
    );
  };

  const productGroups = matrix ? matrix.products.map((p) => ({ p, rows: entries.filter((e) => e.productId === p.id) })) : [];

  return (
    <>
      <div className="erp-modal-body erp-price-edit-body">
        {loadError ? (
          <p className="erp-u-danger">{target.type === "products" && target.productIds.length > MATRIX_MAX_PRODUCTS ? `한 번에 ${MATRIX_MAX_PRODUCTS}품목까지 바꿀 수 있습니다(지금 ${formatNumber(target.productIds.length)}개). 검색 조건을 좁혀 나눠서 선택해 주세요.` : "단가를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요."}</p>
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
              <button type="button" className="erp-btn" onClick={() => onDone(changedRef.current)}>
                닫기
              </button>
            </div>
            <FormMessage state={msgState} />
          </div>
        ) : (
          <>
            {matrix.truncated && <p className="erp-u-danger">줄이 많아 처음 {formatNumber(2000)}줄만 불러왔습니다. 품목·거래처를 나눠서 변경해 주세요.</p>}
            <div className="erp-price-edit-step-title">무엇을 하시겠어요?</div>
            <div className="erp-price-edit-ways" role="radiogroup" aria-label="무엇을 하시겠어요">
              {(
                [
                  ["percent", "% 올리기 · 내리기", "예: 전체 5% 올리기"],
                  ["direct", "가격 직접 입력", "줄마다 새 가격 입력"],
                  ["paste", "엑셀 붙여넣기", isParty ? "품목 | 가격 복사" : single ? "거래처 | 가격 복사" : "품목 | 거래처 | 가격 복사"],
                ] as [Mode, string, string][]
              ).map(([m, title, sub]) => (
                <ChoiceCard key={m} name="price-mode" checked={mode === m} onChange={() => chooseMode(m)} title={title} sub={sub} />
              ))}
            </div>

            {mode === "paste" && <PricePastePanel ctx={pasteCtx} ready={pasteReady} partyLabel={k.partyLabel} existingKeys={new Set(entries.map((e) => e.key))} onApply={applyPaste} onClose={() => chooseMode("direct")} />}

            {mode === "percent" && (
              <>
                <div className="erp-price-edit-step-title">얼마나 바꿀까요?</div>
                <div className="erp-price-edit-bulk">
                  <select className="erp-input" value={rule} onChange={(e) => setRule(e.target.value as Rule)} aria-label="바꾸는 방식">
                    {RULE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <input className="erp-input erp-price-edit-num" inputMode="decimal" value={ruleValue} onChange={(e) => setRuleValue(e.target.value)} placeholder="예: 5" aria-label="바꿀 값" aria-invalid={ruleValue.trim() !== "" && !ruleOk ? true : undefined} />
                  <span>{ruleUnit}</span>
                </div>
              </>
            )}

            <div className="erp-price-edit-step-title">언제부터 적용할까요?</div>
            <div className="erp-price-edit-bulk">
              <select className="erp-input" value={when} onChange={(e) => setWhen(e.target.value as "now" | "date")} aria-label="적용일 방식">
                <option value="now">오늘 바로 적용</option>
                <option value="date">날짜 지정(예약)</option>
              </select>
              {when === "date" && <input type="date" className="erp-input" value={date} min={todayPlusOne(today)} onChange={(e) => setDate(e.target.value)} aria-label="적용일" aria-invalid={dateInvalid && date !== "" ? true : undefined} />}
              <button type="button" className="erp-btn erp-btn-sm" onClick={() => setMore((v) => !v)} aria-expanded={more}>
                더 보기 {more ? "▴" : "▾"}
              </button>
            </div>
            {more && (
              <div className="erp-price-edit-bulk">
                {mode === "percent" && (
                  <>
                    <span className="erp-u-muted">반올림</span>
                    <select className="erp-input" value={unit} onChange={(e) => setUnit(Number(e.target.value) as RoundUnit)} aria-label="반올림 단위">
                      {ROUND_UNIT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <span className="erp-u-muted">메모</span>
                <input className="erp-input erp-price-edit-memo" value={memo} maxLength={200} onChange={(e) => setMemo(e.target.value)} placeholder="예: 12월 원가 인상 (변경 이력에 남습니다)" aria-label="변경 메모" />
                {mode === "percent" && k.hasBasePrice && !isParty && (
                  <label className="erp-price-edit-base">
                    <input type="checkbox" checked={includeBase} onChange={(e) => setIncludeBase(e.target.checked)} /> <b>기본 판매가도 같이 변경</b>
                    <span className="erp-u-muted"> (단가가 따로 없는 {k.partyLabel}의 다음 거래 단가가 함께 바뀝니다)</span>
                  </label>
                )}
              </div>
            )}
            {skippedCalc > 0 && <p className="erp-u-danger">{formatNumber(skippedCalc)}줄은 기준 단가가 없어 계산하지 못했습니다 — [이 가격으로 고정]을 쓰거나 [가격 직접 입력]으로 넣어 주세요.</p>}

            <div className="erp-price-edit-step-title">{mode === "percent" ? "확인 — 새 단가가 자동으로 채워집니다" : "새 가격을 적으세요 (비워 두면 그 줄은 바뀌지 않습니다)"}</div>
            <div className="erp-grid-wrap">
              <table className="erp-grid erp-price-edit-grid">
                <thead>
                  <tr>
                    {mode === "percent" && (
                      <th className="erp-col-no">
                        <input type="checkbox" aria-label="전체 선택" checked={entries.length > 0 && checkedCount === entries.length} onChange={(e) => setEntries((cur) => cur.map((x) => ({ ...x, checked: e.target.checked })))} />
                      </th>
                    )}
                    <th>{isParty ? "품목" : k.partyLabel}</th>
                    <th className="num">현재 단가</th>
                    <th className="num erp-price-edit-col-price">새 단가</th>
                    <th className="num">변동</th>
                  </tr>
                </thead>
                <tbody>
                  {isParty
                    ? entries.map(renderRow)
                    : productGroups.map(({ p, rows }) => {
                        const bn = baseNewOf(p.id);
                        return (
                          <Fragment key={p.id}>
                            <tr className="erp-price-edit-grp">
                              <td colSpan={colSpan}>
                                {p.name}
                                <span className="erp-price-edit-grp-meta">{skuSpec(p.sku, p.spec)}</span>
                                {k.hasBasePrice && (
                                  <span className="erp-price-edit-grp-base">
                                    기본가 {p.basePrice != null ? formatNumber(p.basePrice) : "미등록"}
                                    {mode === "percent" ? (
                                      includeBase && bn != null ? (
                                        <>
                                          {" → "}
                                          <b>{formatNumber(bn)}</b>
                                        </>
                                      ) : (
                                        <span className="erp-u-muted"> (변경 안 함)</span>
                                      )
                                    ) : (
                                      <>
                                        {" → "}
                                        <input className="erp-input erp-price-edit-num" inputMode="decimal" value={baseInput[p.id] ?? ""} placeholder="변경 없음" aria-label={`${p.name} 새 기본가`} onChange={(ev) => setBaseInput((cur) => ({ ...cur, [p.id]: ev.target.value }))} />
                                      </>
                                    )}
                                  </span>
                                )}
                              </td>
                            </tr>
                            {rows.map(renderRow)}
                            {!rows.length && (
                              <tr>
                                <td colSpan={colSpan} className="erp-u-muted">
                                  등록된 {k.priceLabel}가 없습니다 — 모든 {k.partyLabel}에 기본가가 적용됩니다.
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                  {!entries.length && isParty && (
                    <tr>
                      <td colSpan={colSpan} className="erp-grid-empty">
                        등록된 {k.priceLabel}가 없습니다. 엑셀 붙여넣기로 처음 등록하세요.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {single && (
              <div className="erp-u-mt-8">
                {adding && parties ? (
                  <PartySearchSelect parties={parties.filter((p) => !entries.some((e) => e.partyId === p.id))} value={addId} onChange={addParty} placeholder={`추가할 ${k.partyLabel} 검색`} hideNote />
                ) : (
                  <button
                    type="button"
                    className="erp-btn erp-btn-sm"
                    onClick={() => {
                      setAdding(true);
                      void ensureParties();
                    }}
                  >
                    + {k.partyLabel} 추가
                  </button>
                )}
                {mode === "percent" && <p className="erp-u-muted">새로 추가한 {k.partyLabel}은 [가격 직접 입력]에서 가격을 적어 주세요.</p>}
              </div>
            )}
            <FormMessage state={msgState} />
          </>
        )}
      </div>
      {matrix && !result && (
        <div className="erp-price-edit-foot">
          <span className="erp-u-muted">
            변경 <b>{formatNumber(rowCount)}줄</b>
            {baseCount ? ` · 기본가 ${formatNumber(baseCount)}개` : ""}
            {avg != null ? ` · 평균 ${formatPercent(avg)}` : ""}
            {future ? ` · ${date}부터 적용(예약)` : " · 앞으로 입력하는 전표부터 적용"}
          </span>
          <span className="erp-price-edit-foot-actions">
            <button type="button" className="erp-btn" onClick={() => onDone(changedRef.current)} disabled={saving}>
              취소
            </button>
            <button ref={saveRef} type="button" className="erp-btn erp-btn-primary" onClick={requestSave} disabled={saving || rowCount === 0}>
              {saving ? "저장 중…" : `${formatNumber(rowCount)}줄 저장하기 F7`}
            </button>
          </span>
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title={`${formatNumber(rowCount)}줄을 바꿀까요?`}
          body={`${baseCount ? `기본가 ${formatNumber(baseCount)}개가 포함돼 있어 단가가 따로 없는 ${k.partyLabel}의 다음 거래 단가도 바뀝니다. ` : ""}이미 입력된 전표의 단가는 바뀌지 않고, 앞으로 입력하는 전표부터 새 단가가 쓰입니다. 저장은 전부 성공하거나 전부 취소되고, 저장 뒤 [변경 이력]에서 되돌릴 수 있습니다.`}
          confirmLabel="저장하기"
          retryLabel="다시 저장하기"
          onConfirm={save}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  );
}

/** 오늘 다음 날(YYYY-MM-DD) — 예약 적용일 입력칸의 최소값 */
function todayPlusOne(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
