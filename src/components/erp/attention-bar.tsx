"use client";

import { useState, type ReactNode } from "react";

// "확인할 것이 N건 있습니다" 한 줄 안내 막대 + 펼치면 목록 — 화면마다 따로 조립하지 않는 공용 부품(개발헌법 3번).
//  · 평소에는 한 줄(제목·설명·[펼치기]·작업 버튼)이라 표를 밀어 내리지 않는다.
//  · children(표 등)이 있으면 [펼치기/접기]가 생기고, 펼친 영역은 .erp-attn-panel 안에 그려진다.
//  · 색은 PageGuide와 같은 톤 토큰(info/warning/danger)을 쓴다 — 인라인 style로 배경·글자색을 다시 조립하지 않는다.
// 목록 모양은 erp-grid 표를 그대로 쓴다(<div className="erp-grid-wrap erp-attn-list">).
export function AttentionBar({
  tone = "warning",
  title,
  description,
  actions,
  defaultOpen = false,
  error,
  children,
}: {
  tone?: "info" | "warning" | "danger";
  title: ReactNode;
  description?: ReactNode;
  /** 막대 오른쪽의 작업 버튼들 */
  actions?: ReactNode;
  defaultOpen?: boolean;
  /** 처리 실패 문구 — 막대 아래에 붉게 보인다 */
  error?: string | null;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="erp-attn" data-tone={tone}>
      <div className="erp-attn-bar" role="status">
        <span className="erp-attn-title">{title}</span>
        {description && <span>{description}</span>}
        <span className="erp-attn-sp" />
        <span className="erp-attn-actions">
          {children && (
            <button type="button" className="erp-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? "접기 ▴" : "펼치기 ▾"}
            </button>
          )}
          {actions}
        </span>
      </div>
      {error && (
        <p className="erp-attn-error" role="alert">
          {error}
        </p>
      )}
      {open && children && <div className="erp-attn-panel">{children}</div>}
    </div>
  );
}
