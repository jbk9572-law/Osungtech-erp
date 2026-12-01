"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useThemeFeatures } from "@/lib/erp-theme-features";
import { ListToolbar } from "@/components/erp/list-toolbar";
import { useModalClose } from "@/lib/modal-context";

// 목록+상세 분할뷰(.erp-split-detail)에서 아무것도 선택 안 했을 때 —
// 메일함/문서양식관리/결재선처럼 "고른 걸 보여주는" 화면(할일관리·
// 기안함처럼 미선택 시 바로 작성폼을 띄우는 화면과 다름)은 그동안
// 흰 패널 맨 위에 회색 글자 한 줄("메일을 선택해주세요.")만 덩그러니
// 있어서 "너무 휑하다"는 지적을 받았다(사용자 피드백). 아이콘+안내
// 문구를 패널 한가운데에 놓는 빈 상태를 공용화해서 세 화면이 같이
// 쓴다 — 네 번째로 같은 화면이 생기면 바로 얹으면 된다.
export function SplitDetailEmpty({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <div className="erp-split-detail-empty">
      <span className="erp-split-detail-empty-icon" aria-hidden>
        {icon}
      </span>
      <p className="erp-split-detail-empty-title">{title}</p>
      {hint && <p className="erp-split-detail-empty-hint">{hint}</p>}
    </div>
  );
}

// 목록(.erp-split-list-body)에 실제 항목이 있지만 몇 건 안 돼서(결재선
// 3건 등) flex:1로 뷰포트를 꽉 채우는 박스 안에 빈 공간만 남는 문제 —
// SplitDetailEmpty와 같은 이유("너무 휑하다", 사용자 피드백)로, 실제
// 행들 뒤에 안내+등록 액션을 자연스럽게 채운다. 항목이 많아 이미
// 스크롤되는 화면에서는 맨 아래에 "+더 등록" 줄로 자연스럽게 붙는다.
export function SplitListFiller({
  icon,
  title,
  hint,
  actionHref,
  actionLabel,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="erp-split-list-filler">
      <span className="erp-split-detail-empty-icon" aria-hidden>
        {icon}
      </span>
      <p className="erp-split-detail-empty-title">{title}</p>
      {hint && <p className="erp-split-detail-empty-hint">{hint}</p>}
      {actionHref && actionLabel && (
        <Link href={actionHref} className="erp-btn erp-btn-primary" style={{ marginTop: 2 }}>
          {actionLabel}
        </Link>
      )}
    </div>
  );
}

// 목록/등록 화면 공통 헤더 — 제목이 툴바 위에 단독 줄로 오는 레이아웃.
// 지금까지 화면마다 <h1 className="mb-3 erp-h1">를
// 손으로 반복해서 짰는데, 여백 값이나 클래스가 한 곳만 바뀌고 다른 곳은
// 그대로 남는 식으로 "같은 화면 종류인데 미묘하게 다른" 상태가 되기
// 쉬웠다. 이 레이아웃을 쓰는 화면은 전부 이 컴포넌트만 쓴다.
// 제목(왼쪽) + 툴바(오른쪽) 한 줄 헤더 — 모던 테마의 A/B형 화면 공통 제목줄. 화면마다 `erp-page-toolbar erp-detail-header-row` 마크업을 다시 짜지 않는다.
export function ListTitleBar({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  // 모던 틀(시안 A·B형): 화면 이름은 상단바 경로·탭에 이미 있고 제목 박스는 없다 — 제목은 화면 낭독용으로만 남기고,
  // 화면이 넘긴 버튼은 시안의 도구 줄 자리에 둔다.
  const { appChrome } = useThemeFeatures();
  if (appChrome) {
    return (
      <>
        <h1 className="erp-h1 erp-sr-only">{title}</h1>
        {actions && <ListToolbar actions={actions} />}
      </>
    );
  }
  return (
    <div className="erp-page-toolbar erp-detail-header-row">
      <h1 className="erp-h1">{title}</h1>
      {actions && <div className="erp-toolbar erp-u-mb-0">{actions}</div>}
    </div>
  );
}

export function ListPageHeader({
  title,
  actions,
  eyebrow,
  description,
  actionsInFilterBar = false,
}: {
  title: string;
  actions?: ReactNode;
  /** 같은 화면의 ListFilterBar가 모던 틀에서 이 버튼들을 자기 도구 줄에 함께 그린다 — 그때는 제목줄 쪽에 도구 줄을 또 만들지 않는다(도구 줄은 화면에 하나). 클래식은 기존 그대로 여기서 그린다. */
  actionsInFilterBar?: boolean;
  // 둘 다 선택값 — 안 넘기면 지금까지와 똑같이 제목 한 줄만 나온다.
  // 기존 36개 호출부를 전부 고치지 않아도 되게 하려고 선택값으로 둠.
  eyebrow?: ReactNode;
  description?: ReactNode;
}) {
  // 모던 테마는 제목 줄 오른쪽에 툴바를 둔다(A/B형 공통 제목줄과 같은 모양) — 클래식은 기존 그대로(제목 아래 툴바).
  const { listSidePanel, appChrome } = useThemeFeatures();
  const inModal = useModalClose() !== null;
  if (listSidePanel) {
    // 모던 틀: "새 ○○" 같은 버튼은 제목줄 오른쪽이 아니라 모든 목록 화면 공통의 도구 줄에 둔다(R-007). 모달 안의 화면은 제자리.
    const merged = actionsInFilterBar && appChrome && !inModal;
    const toolbarActions = appChrome && !inModal && !merged && actions;
    return (
      <>
        {eyebrow && <span className="erp-eyebrow">{eyebrow}</span>}
        <div className="erp-page-head">
          <h1 className="erp-h1">{title}</h1>
          {actions && !toolbarActions && !merged && <div className="erp-page-head-actions">{actions}</div>}
        </div>
        {toolbarActions && <ListToolbar actions={actions} />}
        {description && <p className="erp-page-desc erp-u-mb-12">{description}</p>}
      </>
    );
  }
  return (
    <>
      {eyebrow && <span className="erp-eyebrow">{eyebrow}</span>}
      <h1 className="mb-3 erp-h1">{title}</h1>
      {description && <p className="erp-page-desc erp-u-mb-12" style={{ marginTop: -8 }}>{description}</p>}
      {actions && <div className="erp-toolbar">{actions}</div>}
    </>
  );
}

// 상세 화면 공통 헤더 — 제목과 툴바가 한 줄에 나란히 오고, 그 아래
// "작성자 · 일시 · 상태" 같은 메타 정보 한 줄이 붙는 레이아웃. title을
// ReactNode로 받는다 — 매출/매입 상세처럼 제목 옆에 반품/샘플/이월
// 뱃지가 붙는 화면이 있어서(문자열만 받으면 이 화면들이 공용 컴포넌트를
// 못 쓰고 손으로 재구현하게 된다), flex 정렬을 기본으로 둬 뱃지가
// 와도 줄바꿈 없이 나란히 붙는다.
export function DetailPageHeader({
  title,
  meta,
  actions,
}: {
  title: ReactNode;
  meta?: ReactNode;
  // 상세화면은 거의 항상 뒤로가기/수정 같은 액션이 있지만, 입출고내역처럼
  // 액션 없이 제목+메타만 있는 화면도 있어 선택값으로 둔다.
  actions?: ReactNode;
}) {
  return (
    <>
      <div className="mb-1 erp-detail-header-row">
        <h1 className="flex items-center gap-2 erp-h1">{title}</h1>
      </div>
      {/* 버튼 줄은 제목 바로 아래 왼쪽 — ListPageHeader와 같은 자리라 화면마다 버튼 위치가 다르지 않다. */}
      {actions && <div className="erp-toolbar">{actions}</div>}
      {meta && <p className="mb-4 text-xs text-[var(--erp-text-muted)]">{meta}</p>}
    </>
  );
}

// 상세 패널의 "라벨 · 값" 한 줄짜리 정보행 — sales/[id], purchases/[id]
// 같은 화면이 각각 5번씩 style={{display:"flex",...,minHeight:26,
// marginBottom:8}}을 복붙하고 있던 패턴(헌법검사에서 발견)을 공용화했다.
export function DetailInfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="erp-info-row">
      <span className="erp-info-row-label">{label}</span>
      <span>{children}</span>
    </div>
  );
}

// 단일 탭짜리 등록/설정 폼을 담는 카드 — erp-detail + erp-detail-tabs +
// erp-detail-body 세 겹 마크업을 화면마다 다시 조립하지 않게 한다. 탭이
// 여러 개인 화면(예: 기안 상세의 "기안 내용"/"결재선")은 이 컴포넌트
// 대신 erp-detail을 여러 번 직접 써서 탭 여러 개를 표현한다.
export function FormSection({ tabLabel, actions, children }: { tabLabel: string; /** 카드 머리 오른쪽 끝에 둘 버튼·상태 문구(예: 매입처별 [구매요청 작성] [매입 등록]). 모달 안에서는 본문 위 오른쪽 줄로 둔다. */ actions?: ReactNode; children: ReactNode }) {
  // 새 틀(모던)의 입력 모달 안에서는 탭 하나짜리 카드(클래식 모양)를 그리지 않는다 — 모달 자체가 카드이므로 박스 안에 박스가 되지 않게 안쪽만 그린다.
  const { listFrameV2 } = useThemeFeatures();
  const inModal = useModalClose() !== null;
  if (listFrameV2 && inModal) {
    return (
      <section className="erp-modal-section" aria-label={tabLabel}>
        {actions && <div className="erp-detail-tabs-actions erp-u-mb-8">{actions}</div>}
        {children}
      </section>
    );
  }
  return (
    <div className="erp-detail erp-u-mt-0">
      <div className={`erp-detail-tabs${actions ? " erp-detail-tabs-with-actions" : ""}`}>
        <span className="erp-detail-tab active">{tabLabel}</span>
        {actions && <div className="erp-detail-tabs-actions">{actions}</div>}
      </div>
      <div className="erp-detail-body">{children}</div>
    </div>
  );
}
