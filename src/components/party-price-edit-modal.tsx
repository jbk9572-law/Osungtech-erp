"use client";

import { useMemo, useRef, useState } from "react";
import { ModalOverlay } from "@/components/erp/modal-overlay";
import { FormMessage } from "@/components/form-message";
import { PartySearchSelect } from "@/components/party-search-select";
import { PartyPricePastePanel } from "@/components/party-price-paste-panel";
import type { PasteMatch } from "@/lib/party-price-paste";
import { loadPartyNames, saveProductPartyPrices } from "@/lib/party-price-actions";
import { PRICE_KIND, type PartyPriceChange, type PriceKind, type ProductPartyPrices } from "@/lib/party-price-kind";
import { applyBulkOp, changePercent, formatPercent, parsePriceInput, type BulkOp } from "@/lib/party-price-calc";
import { formatNumber } from "@/lib/format-number";
import { useKeyShortcut } from "@/lib/use-key-shortcut";
import { todayKstStr } from "@/lib/kst-date";

type Entry = { partyId: string; partyName: string; price: number | null; scheduled: { price: number; date: string } | null; input: string; date: string; checked: boolean };

// [단가 편집 · 일괄 변경] 창(C형 모달) — 한 품목의 거래처(공급처)별 단가를 한 표에서 등록·수정한다.
//  · 일괄: 체크한 곳에 +%/−%/정액/고정값을 한 번에 반영 · 줄별: 새 단가 칸을 직접 고친다 · 미등록 곳은 [추가]로 처음 등록
//  · 적용일을 비우면 저장 즉시 반영, 내일 이후 날짜를 넣으면 그날 자동 반영(예약) — 저장 함수는 매출·매입이 같은 것(party-price-db).
export function PartyPriceEditModal({ kind, productId, productName, data, onClose, onSaved }: { kind: PriceKind; productId: string; productName: string; data: ProductPartyPrices; onClose: () => void; onSaved: () => void }) {
  const k = PRICE_KIND[kind];
  const today = todayKstStr();
  const [entries, setEntries] = useState<Entry[]>(() => data.rows.map((r) => ({ partyId: r.partyId, partyName: r.partyName, price: r.price, scheduled: r.scheduled ? { price: r.scheduled.price, date: r.scheduled.date } : null, input: "", date: "", checked: false })));
  const [op, setOp] = useState<BulkOp>("percent");
  const [opValue, setOpValue] = useState("5");
  const [opDate, setOpDate] = useState("");
  const [parties, setParties] = useState<{ id: string; name: string }[] | null>(null);
  const [addId, setAddId] = useState("");
  const [pasting, setPasting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  useKeyShortcut("F7", saveRef);

  const basis = data.basePrice;
  const patch = (id: string, p: Partial<Entry>) => setEntries((cur) => cur.map((e) => (e.partyId === id ? { ...e, ...p } : e)));

  const changes = useMemo(() => {
    const out: PartyPriceChange[] = [];
    for (const e of entries) {
      const n = parsePriceInput(e.input);
      if (n == null) continue;
      if (e.date && e.date <= today) {
        out.push({ partyId: e.partyId, price: n, date: null }); // 오늘·과거 날짜는 즉시 반영
      } else if (e.date) out.push({ partyId: e.partyId, price: n, date: e.date });
      else if (n !== e.price) out.push({ partyId: e.partyId, price: n, date: null });
    }
    return out;
  }, [entries, today]);
  const invalidRows = entries.filter((e) => e.input.trim() !== "" && parsePriceInput(e.input) == null).length;
  const scheduledCount = changes.filter((c) => c.date).length;
  const checkedCount = entries.filter((e) => e.checked).length;

  function applyBulk() {
    const v = Number(opValue.replace(/,/g, ""));
    if (!Number.isFinite(v)) return setMessage({ tone: "error", text: "일괄 값에 올바른 숫자를 넣어 주세요." });
    let skipped = 0;
    setEntries((cur) =>
      cur.map((e) => {
        if (!e.checked) return e;
        const next = applyBulkOp(e.price, basis, op, v);
        if (next == null) {
          skipped += 1;
          return e;
        }
        return { ...e, input: String(next), date: opDate };
      }),
    );
    setMessage(checkedCount === 0 ? { tone: "error", text: "일괄 적용할 곳을 먼저 체크해 주세요." } : skipped ? { tone: "error", text: `${skipped}곳은 기준 단가가 없어 계산하지 못했습니다(고정값으로 넣거나 직접 입력).` } : null);
  }

  async function ensureParties() {
    if (parties) return;
    const list = await loadPartyNames(kind);
    setParties(list ?? []);
    if (!list) setMessage({ tone: "error", text: `${k.partyLabel} 목록을 불러오지 못했습니다.` });
  }
  const showAdd = ensureParties;
  function openPaste() {
    setPasting(true);
    void ensureParties();
  }
  // 붙여넣은 단가표를 표에 채운다(저장 아님) — 이미 표에 있는 곳은 새 단가·적용일 칸만, 없는 곳은 새 줄로 추가한다.
  function applyPaste(matches: PasteMatch[]) {
    setEntries((cur) => {
      const byId = new Map(matches.map((m) => [m.partyId, m]));
      const updated = cur.map((e) => {
        const m = byId.get(e.partyId);
        if (!m) return e;
        byId.delete(e.partyId);
        return { ...e, input: String(m.price), date: m.date && m.date > today ? m.date : "" };
      });
      const added: Entry[] = [...byId.values()].map((m) => ({ partyId: m.partyId, partyName: m.partyName, price: null, scheduled: null, input: String(m.price), date: m.date && m.date > today ? m.date : "", checked: false }));
      return [...added, ...updated];
    });
    setPasting(false);
    setMessage({ tone: "ok", text: `${matches.length}곳을 표에 채웠습니다. 확인 후 [저장]을 누르세요.` });
  }
  function addParty(id: string) {
    setAddId("");
    const p = parties?.find((x) => x.id === id);
    if (!p || entries.some((e) => e.partyId === id)) return;
    setEntries((cur) => [{ partyId: p.id, partyName: p.name, price: null, scheduled: null, input: "", date: "", checked: true }, ...cur]);
  }

  async function save() {
    if (invalidRows) return setMessage({ tone: "error", text: "단가에 올바르지 않은 값이 있습니다(0 이상의 숫자)." });
    if (!changes.length) return setMessage({ tone: "error", text: "바뀐 단가가 없습니다." });
    setSaving(true);
    setMessage(null);
    const res = await saveProductPartyPrices(kind, productId, changes).catch(() => ({ error: "저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }) as { error: string });
    setSaving(false);
    if (res.error !== undefined) return setMessage({ tone: "error", text: res.error });
    if (res.failed.length) {
      const failedIds = new Set(res.failed.map((f) => f.partyId));
      // 실패한 줄만 남겨 다시 시도할 수 있게 한다(성공한 줄은 입력을 비워 "바뀐 단가 없음"으로).
      setEntries((cur) => cur.map((e) => (failedIds.has(e.partyId) ? e : { ...e, input: "", date: "", checked: false })));
      return setMessage({ tone: "error", text: `${res.saved + res.scheduled}곳 저장, ${res.failed.length}곳 실패: ${res.failed[0].message}` });
    }
    onSaved();
  }

  return (
    <ModalOverlay onClose={() => (saving ? undefined : onClose())} size="lg">
      <div className="erp-modal-title">
        {k.partyLabel}별 {k.priceLabel} — {productName}
        <button type="button" className="erp-modal-close" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </div>
      <div className="erp-modal-body">
        <div className="erp-price-edit-bulk">
          <b>체크한 곳에 일괄 적용</b>
          <select className="erp-input" value={op} onChange={(e) => setOp(e.target.value as BulkOp)} aria-label="일괄 적용 방식">
            <option value="percent">% 올리기/내리기</option>
            <option value="amount">금액 더하기/빼기</option>
            <option value="set">이 단가로 고정</option>
          </select>
          <input className="erp-input erp-price-edit-num" inputMode="decimal" value={opValue} onChange={(e) => setOpValue(e.target.value)} aria-label="일괄 값" />
          <span className="erp-u-muted">{op === "percent" ? "%" : "원"}</span>
          <span className="erp-u-muted">적용일</span>
          <input type="date" className="erp-input" value={opDate} min={today} onChange={(e) => setOpDate(e.target.value)} aria-label="일괄 적용일" />
          <button type="button" className="erp-btn" onClick={applyBulk}>
            표에 반영
          </button>
          <button type="button" className="erp-btn" onClick={showAdd}>
            + {k.partyLabel} 추가
          </button>
          <button type="button" className="erp-btn" onClick={openPaste}>
            엑셀 붙여넣기
          </button>
        </div>
        {pasting && <PartyPricePastePanel parties={parties} partyLabel={k.partyLabel} existingIds={new Set(entries.map((e) => e.partyId))} onApply={applyPaste} onClose={() => setPasting(false)} />}
        {parties && !pasting && (
          <div className="erp-u-mb-8">
            <PartySearchSelect parties={parties.filter((p) => !entries.some((e) => e.partyId === p.id))} value={addId} onChange={addParty} placeholder={`추가할 ${k.partyLabel} 검색`} hideNote />
          </div>
        )}
        <div className="erp-grid-wrap">
          <table className="erp-grid erp-price-edit-grid">
            <thead>
              <tr>
                <th className="erp-col-no">
                  <input
                    type="checkbox"
                    aria-label="전체 선택"
                    checked={entries.length > 0 && checkedCount === entries.length}
                    onChange={(e) => setEntries((cur) => cur.map((x) => ({ ...x, checked: e.target.checked })))}
                  />
                </th>
                <th>{k.partyLabel}</th>
                <th className="num">현재 단가</th>
                <th className="num erp-price-edit-col-price">새 단가</th>
                <th className="num">변동</th>
                <th className="erp-price-edit-col-date">적용일</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const n = parsePriceInput(e.input);
                const changed = n != null && (e.date ? true : n !== e.price);
                const pct = changePercent(e.price ?? basis, n);
                return (
                  <tr key={e.partyId} className={changed ? "is-changed" : undefined}>
                    <td className="erp-col-no">
                      <input type="checkbox" aria-label={`${e.partyName} 선택`} checked={e.checked} onChange={(ev) => patch(e.partyId, { checked: ev.target.checked })} />
                    </td>
                    <td>{e.partyName}</td>
                    <td className="num">
                      {e.price == null ? <span className="erp-u-muted">{basis != null ? `기본가 ${formatNumber(basis)}` : "미등록"}</span> : formatNumber(e.price)}
                      {e.scheduled && <span className="erp-u-muted"> ({e.scheduled.date.slice(5).replace("-", "/")} → {formatNumber(e.scheduled.price)})</span>}
                    </td>
                    <td className="num">
                      <input className="erp-input erp-u-w-full" inputMode="decimal" value={e.input} placeholder="변경 없음" aria-label={`${e.partyName} 새 단가`} aria-invalid={e.input.trim() !== "" && n == null ? true : undefined} onChange={(ev) => patch(e.partyId, { input: ev.target.value })} />
                    </td>
                    <td className="num">{pct != null && n != null ? <span className={pct > 0 ? "erp-price-up" : pct < 0 ? "erp-price-down" : undefined}>{formatPercent(pct)}</span> : null}</td>
                    <td>
                      <input type="date" className="erp-input erp-u-w-full" value={e.date} min={today} aria-label={`${e.partyName} 적용일`} onChange={(ev) => patch(e.partyId, { date: ev.target.value })} />
                    </td>
                    <td>{changed ? <span className="erp-badge">{e.date && e.date > today ? "예약 저장" : "즉시 반영"}</span> : e.scheduled ? <span className="erp-badge">예약 있음</span> : e.price == null ? <span className="erp-badge">기본가 적용</span> : <span className="erp-u-muted">변경 없음</span>}</td>
                  </tr>
                );
              })}
              {!entries.length && (
                <tr>
                  <td colSpan={7} className="erp-grid-empty">
                    등록된 {k.priceLabel}가 없습니다. 위 [+ {k.partyLabel} 추가]로 처음 등록하세요.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="erp-u-muted erp-u-mt-8">적용일을 비우면 저장 즉시 반영, 내일 이후 날짜를 넣으면 그날 자동 반영됩니다(예약). 저장한 변경은 변경 이력에 남습니다.</p>
        <FormMessage state={message ? (message.tone === "error" ? { error: message.text } : { success: message.text }) : undefined} />
      </div>
      <div className="erp-price-edit-foot">
        <span className="erp-u-muted">
          변경 <b>{formatNumber(changes.length)}곳</b>
          {scheduledCount ? ` · 예약 ${formatNumber(scheduledCount)}건` : ""}
        </span>
        <span className="erp-price-edit-foot-actions">
          <button type="button" className="erp-btn" onClick={onClose} disabled={saving}>
            취소
          </button>
          <button ref={saveRef} type="button" className="erp-btn erp-btn-primary" onClick={save} disabled={saving || changes.length === 0}>
            {saving ? "저장 중…" : "저장 F7"}
          </button>
        </span>
      </div>
    </ModalOverlay>
  );
}
