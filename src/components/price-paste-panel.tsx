"use client";

import { useMemo, useState } from "react";
import { parsePricePaste, type PasteContext, type PasteLayout, type PasteMatch } from "@/lib/party-price-paste";
import { formatNumber } from "@/lib/format-number";

const HEAD: Record<PasteLayout, (partyLabel: string) => string> = {
  party: (p) => `${p}명, 단가, (적용일)`,
  "product-party": (p) => `품목(이름 또는 코드), ${p}명, 단가, (적용일)`,
  product: () => "품목(이름 또는 코드), 단가, (적용일)",
};
const EXAMPLE: Record<PasteLayout, (partyLabel: string) => string> = {
  party: (p) => `${p}명\t단가\t적용일\n가나상사\t58,500\t2026-12-01`,
  "product-party": (p) => `품목\t${p}\t단가\t적용일\nMC-1003\t가나상사\t58,500\t2026-12-01`,
  product: () => "품목\t단가\t적용일\nMC-1003\t58,500\t2026-12-01",
};

// 단가 편집 창의 [엑셀 붙여넣기] 패널 — 엑셀에서 열을 복사해 아래 칸에 붙여넣으면 바로 읽어서 미리보여 준다(한 품목·여러 품목·한 거래처 모두 같은 패널·같은 읽기 함수).
// 여기서는 저장하지 않는다. [표에 반영]을 누르면 편집 창 표의 새 단가·적용일 칸이 채워지고, 사람이 확인한 뒤 [저장]한다.
export function PricePastePanel({ ctx, ready, partyLabel, existingKeys, onApply, onClose }: { ctx: PasteContext; ready: boolean; partyLabel: string; existingKeys: Set<string>; onApply: (matches: PasteMatch[]) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const result = useMemo(() => (ready && text.trim() ? parsePricePaste(text, ctx) : null), [text, ctx, ready]);
  const newCount = result ? result.matches.filter((m) => !existingKeys.has(`${m.productId}|${m.partyId}`)).length : 0;
  return (
    <div className="erp-price-edit-paste">
      <p className="erp-u-muted">
        엑셀에서 <b>{HEAD[ctx.layout](partyLabel)}</b> 열을 복사해 아래 칸에 붙여넣으세요. 첫 줄이 제목줄이면 자동으로 건너뜁니다. 적용일을 비우면 즉시 반영, 내일 이후 날짜면 예약입니다.
      </p>
      <textarea className="erp-input erp-u-w-full" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE[ctx.layout](partyLabel)} aria-label="엑셀에서 복사한 단가표" disabled={!ready} />
      {!ready && <p className="erp-u-muted">목록을 불러오는 중…</p>}
      {result && (
        <div aria-live="polite">
          <p>
            읽은 곳 <b>{formatNumber(result.matches.length)}곳</b>
            {newCount ? ` (처음 등록 ${formatNumber(newCount)}곳 포함)` : ""}
            {result.issues.length ? (
              <>
                {" · "}
                <span className="erp-u-danger">확인 필요 {formatNumber(result.issues.length)}줄</span>
              </>
            ) : null}
          </p>
          {result.issues.length > 0 && (
            <ul className="erp-price-edit-issues">
              {result.issues.slice(0, 8).map((i, idx) => (
                <li key={idx}>
                  {i.line ? `${i.line}번째 줄: ` : ""}
                  {i.reason}
                </li>
              ))}
              {result.issues.length > 8 && <li>… 외 {formatNumber(result.issues.length - 8)}줄</li>}
            </ul>
          )}
        </div>
      )}
      <div className="erp-price-edit-paste-actions">
        <button type="button" className="erp-btn erp-btn-primary" disabled={!result || result.matches.length === 0} onClick={() => result && onApply(result.matches)}>
          표에 반영
        </button>
        <button type="button" className="erp-btn" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}
