"use client";

import { useState } from "react";
import { GridBadge } from "@/components/grid/badge";
import type { ItemKind } from "@/lib/item-kinds";
import { addItemKind } from "@/lib/item-kinds-actions";

const LAST_KIND_KEY = "erp.lastItemKind";

/** 마지막으로 고른 구분 — 같은 종류의 줄을 반복 입력할 때 매번 다시 고르지 않게 한다. 저장소를 못 쓰거나 목록에 없으면 첫 번째 구분. */
export function rememberedKindId(kinds: ItemKind[]): string | null {
  if (kinds.length === 0) return null;
  try {
    const saved = window.localStorage.getItem(LAST_KIND_KEY);
    if (saved && kinds.some((k) => k.id === saved)) return saved;
  } catch {
    /* 저장소를 못 쓰는 환경 — 첫 구분으로 */
  }
  return kinds[0].id;
}
function rememberKind(id: string) {
  try {
    window.localStorage.setItem(LAST_KIND_KEY, id);
  } catch {
    /* 기억은 편의 기능이라 실패해도 무시 */
  }
}

// 직접입력 줄의 [⚙ 행 옵션] 창 아래 — 구분(서비스·용역·운송·기타 … + 추가)과 원가(선택). 상품은 품목을 골라야 재고에 반영되므로 구분 목록에 없다.
export function CustomLineOptions({
  kinds,
  kindId,
  cost,
  onChange,
  onKindAdded,
  showCost = true,
}: {
  kinds: ItemKind[];
  kindId: string | null;
  cost: number | null;
  /** 줄에 바뀐 값(구분·원가)을 넘긴다. */
  onChange: (patch: { kindId?: string | null; customCost?: number | null }) => void;
  /** 새 구분을 만들었을 때 — 화면의 구분 목록에 더한다. */
  onKindAdded: (kind: ItemKind) => void;
  /** 원가 입력을 보일지 — 매입 줄은 단가가 곧 원가라 보이지 않는다. */
  showCost?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function add() {
    const res = await addItemKind(name);
    if ("error" in res) return setError(res.error);
    onKindAdded(res);
    onChange({ kindId: res.id });
    rememberKind(res.id);
    setName("");
    setError(null);
    setAdding(false);
  }
  return (
    <div className="erp-rowopt-extra">
      <div className="erp-rowopt-title">구분 (직접입력)</div>
      <div className="erp-date-presets" role="radiogroup" aria-label="구분">
        {kinds.map((k) => (
          <button
            key={k.id}
            type="button"
            role="radio"
            aria-checked={kindId === k.id}
            className={`erp-date-preset-btn${kindId === k.id ? " active" : ""}`}
            onClick={() => {
              rememberKind(k.id);
              onChange({ kindId: k.id });
            }}
          >
            {k.name}
          </button>
        ))}
        <button type="button" className="erp-date-preset-btn" onClick={() => setAdding((v) => !v)}>
          + 추가
        </button>
      </div>
      {adding && (
        <div className="erp-rowopt-add">
          <input className="erp-input" value={name} maxLength={30} placeholder="새 구분 이름" aria-label="새 구분 이름" onChange={(e) => setName(e.target.value)} />
          <button type="button" className="erp-btn erp-btn-sm" onClick={() => void add()} disabled={!name.trim()}>
            추가
          </button>
        </div>
      )}
      {error && <div className="erp-u-danger">{error}</div>}
      <div className="erp-rowopt-note">상품은 품목을 선택해 주세요(재고 연동).</div>
      {showCost && (
        <>
        <div className="erp-rowopt-title">원가 (선택)</div>
        <input
          className="erp-input"
          inputMode="decimal"
          aria-label="원가"
          placeholder="비우면 미입력"
          value={cost === null ? "" : String(cost)}
          onChange={(e) => {
            const v = e.target.value.trim();
            if (v === "") return onChange({ customCost: null });
            const n = Number(v.replaceAll(",", ""));
            if (Number.isFinite(n) && n >= 0) onChange({ customCost: n });
          }}
        />
        </>
      )}
    </div>
  );
}

// 재고 칸에 보이는 직접입력 줄 표시 — 구분 이름과 "재고 영향 없음", 원가를 안 적었으면 "원가 미입력" 배지.
export function CustomLineStatus({ kinds, kindId, cost }: { kinds: ItemKind[]; kindId: string | null; cost: number | null }) {
  const kind = kinds.find((k) => k.id === kindId);
  return (
    <>
      <span className="erp-u-muted">{kind ? kind.name : "미분류"} · 영향 없음</span>
      {cost === null && (
        <>
          {" "}
          <GridBadge tone="warn">원가 미입력</GridBadge>
        </>
      )}
    </>
  );
}
