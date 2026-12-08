"use client";

import Link from "next/link";
import type { ReactNode } from "react";

// 같은 화면 안에서 "보기"를 바꾸는 탭 줄(반출 중|전체 이력, 창고 목록|창고 이동 이력 …) — 화면마다 <nav className="erp-subtabs"> 를 손으로 짜지 않는다(개발헌법 3번, check-view-tabs).
//  · href 가 있으면 링크(서버가 다시 그리는 보기 전환 — 주소로 공유·즐겨찾기 가능), onSelect 가 있으면 버튼(화면 안 상태 전환).
//  · 오른쪽 끝에 검색·분류 같은 도구(tools)를 둘 수 있다.
export type ViewTab = { key: string; label: string; href?: string; count?: number | string };

export function ViewTabs({
  tabs,
  active,
  ariaLabel,
  onSelect,
  tools,
  className,
}: {
  tabs: ViewTab[];
  active: string;
  ariaLabel: string;
  onSelect?: (key: string) => void;
  tools?: ReactNode;
  /** 모양만 바꾸는 보조 클래스(예: 둘째 줄 탭 erp-subtabs-sub) */
  className?: string;
}) {
  return (
    <nav className={`erp-subtabs${className ? ` ${className}` : ""}`} aria-label={ariaLabel}>
      {tabs.map((t) => {
        const isActive = t.key === active;
        const cls = `erp-subtab${isActive ? " active" : ""}`;
        const text = (
          <>
            {t.label}
            {t.count !== undefined ? ` ${t.count}` : ""}
          </>
        );
        return t.href ? (
          <Link key={t.key} href={t.href} className={cls} aria-current={isActive ? "page" : undefined}>
            {text}
          </Link>
        ) : (
          <button key={t.key} type="button" className={cls} aria-pressed={isActive} onClick={() => onSelect?.(t.key)}>
            {text}
          </button>
        );
      })}
      {tools && <span className="erp-subtabs-tools">{tools}</span>}
    </nav>
  );
}
