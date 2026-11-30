"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { TitleBar } from "@/components/erp/title-bar";
import { Ribbon } from "@/components/erp/ribbon";
import { TreeMenu } from "@/components/erp/tree-menu";
import { TabBar } from "@/components/erp/tab-bar";
import { ThemeFeaturesProvider } from "@/lib/erp-theme-features";
import { getThemeFeatures } from "@/lib/erp-theme-config";
import { TOOLBAR_SLOT_ID } from "@/components/erp/list-toolbar";
import { StatusBar } from "@/components/erp/status-bar";
import { RouteProgressBar } from "@/components/erp/route-progress-bar";
import { ModifierSubmitGuard } from "@/components/erp/modifier-submit-guard";
import { NavTimingReporter } from "@/components/erp/nav-timing-reporter";
import { MidnightRefresh } from "@/components/erp/midnight-refresh";
import { GridCellRangeStats } from "@/components/erp/grid-cell-range";
import { StickyListHeads } from "@/components/erp/sticky-list-heads";
import { NotificationToaster } from "@/components/erp/notification-toaster";
import { findMenuItem } from "@/lib/erp-menu";
import { pushRecentMenu } from "@/lib/erp-menu-history";
import { stopTenantImpersonation } from "@/app/(dashboard)/impersonation-actions";

function RecentMenuTracker() {
  const pathname = usePathname();
  useEffect(() => {
    const menu = findMenuItem(pathname);
    if (menu) pushRecentMenu(menu.href);
  }, [pathname]);
  return null;
}

export function ErpShell({
  isDemo,
  companyName,
  logoUrl,
  email,
  notificationBell,
  usageWidget,
  disabledFeatures,
  isAdmin,
  isManagerOrAdmin,
  isPlatformAdmin,
  platformAdminTenants,
  platformAnnouncements,
  quotaBanner,
  impersonatingTenantName,
  theme,
  children,
  modal,
}: {
  isDemo?: boolean;
  companyName?: string | null;
  logoUrl?: string | null;
  email: string | null;
  notificationBell: React.ReactNode;
  usageWidget: React.ReactNode;
  disabledFeatures: string[];
  isAdmin: boolean;
  isManagerOrAdmin: boolean;
  isPlatformAdmin?: boolean;
  // 리본의 "회사 전환"(migration 225) 검색 목록 — isPlatformAdmin일
  // 때만 layout.tsx가 실제 데이터를 채워서 내려준다.
  platformAdminTenants?: { id: string; name: string }[];
  // 플랫폼 운영자가 platform-admin > 공지사항에서 등록해 켜둔 전체
  // 테넌트 공지 — 회사 구분 없이 로그인한 모든 사용자에게 보인다.
  platformAnnouncements?: { id: string; title: string }[];
  // DB 50MB/파일 저장소 1GB 쿼터가 80%를 넘으면 뜨는 안내 배너 —
  // (dashboard)/layout.tsx의 buildQuotaBannerMessage()가 이미 톤/문구를
  // 전부 정해서 내려준다(여기서는 그대로 그리기만 한다).
  quotaBanner?: { tone: "warn" | "danger"; message: string } | null;
  // 플랫폼 관리자가 "이 회사로 들어가기"(migration 225)로 이 회사
  // 화면을 대신 보고 있을 때만 값이 있다 — 있으면 배너 + 나가기
  // 버튼을 띄운다.
  impersonatingTenantName?: string | null;
  // 이 회사에 플랫폼 운영자가 지정한 화면 테마(tenants.theme) — 루트 .erp에 data-theme으로 얹는다(erp-theme.css의 [data-theme="…"] 블록).
  // 기본 테마(classic-light)는 속성을 달지 않는다 — :root 값이 곧 기본 테마다.
  theme?: string | null;
  children: React.ReactNode;
  modal?: React.ReactNode;
}) {
  // 드롭다운·팝오버처럼 body로 포털되는 요소는 .erp 바깥에 그려져 [data-theme]을 못 물려받는다 — 그래서 같은 속성을 <html>에도 단다
  // (테마 값 블록은 [data-theme="…"] 선택자라 html과 .erp 어느 쪽에 있어도 적용된다). 기본 테마는 속성이 없다.
  useEffect(() => {
    const root = document.documentElement;
    if (theme && theme !== "classic-light") root.dataset.theme = theme;
    else delete root.dataset.theme;
    return () => {
      delete root.dataset.theme;
    };
  }, [theme]);
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  // 모바일/좁은 화면에서는 240px 고정 사이드바가 화면 폭 대부분을
  // 차지해버려서, 폭이 768px 아래로 내려가면 자동으로 접고 이후엔
  // 오버레이 방식(드로어)으로 열리게 한다.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from matchMedia on mount
    setIsMobile(mq.matches);
    // 처음 열 때 화면 폭이 1400px보다 좁으면 메뉴를 접어 둔다(표가 넓게) — 사용자가 펼치면 그대로 둔다
    setCollapsed(mq.matches || window.innerWidth < 1400);
    const handleChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      setCollapsed(e.matches);
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  // 모바일에서 드로어가 열려있는 상태로 다른 메뉴로 이동하면 자동으로 닫는다.
  useEffect(() => {
    if (isMobile) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 경로 변경에 반응해 드로어를 닫는 동기화
      setCollapsed(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pathname 변경에만 반응한다
  }, [pathname]);

  // "/print"로 끝나는 라우트는 원래 전체 화면 이동(새 탭)이라 셸 자체를
  // 렌더링하지 않고 인쇄용 내용만 그렸다. 이제 명세표 인쇄처럼 옵션이
  // 있는 인쇄 화면은 모달(@modal 인터셉트 라우트)로도 뜨는데, 그때는
  // usePathname()이 똑같이 "/print"로 끝나는 값을 돌려주면서도 이
  // 컴포넌트가 그리는 건 배경 화면(children)과 모달(modal) 둘 다다 —
  // 여기서 그대로 조기 반환하면 modal 자체가 통째로 안 그려진다. 모달이
  // 있을 때는 평소처럼 전체 셸을 그리고, 인쇄 시 크롬/배경을 감추는 건
  // erp-theme.css의 @media print 규칙(.erp-modal-overlay 존재 시
  // .erp-body 숨김)에 맡긴다.
  if (pathname.endsWith("/print") && !modal) {
    return <>{children}</>;
  }

  const foldRibbon = getThemeFeatures(theme).appChrome && !isMobile;
  const ribbon = (
    <Ribbon
      disabledFeatures={disabledFeatures}
      isAdmin={isAdmin}
      isManagerOrAdmin={isManagerOrAdmin}
      isPlatformAdmin={isPlatformAdmin}
      platformAdminTenants={platformAdminTenants}
    />
  );

  return (
    <ThemeFeaturesProvider theme={theme}>
    <div className={`erp${getThemeFeatures(theme).appChrome ? " erp-chrome-modern" : ""}${getThemeFeatures(theme).listFrameV2 ? " erp-frame-v2" : ""}`} data-theme={theme && theme !== "classic-light" ? theme : undefined}>
      <a href="#erp-main-content" className="erp-skip-link">
        본문으로 바로가기
      </a>
      {isDemo && (
        <div className="erp-demo-banner">
          데모 모드 — 실제 데이터가 아니며, 여기서 등록/수정/삭제해도 실제 운영 데이터에는 영향을 주지 않습니다.
        </div>
      )}
      {impersonatingTenantName && (
        <div className="erp-impersonation-banner">
          <span>플랫폼 관리자가 &quot;{impersonatingTenantName}&quot; 회사를 대신 보는 중 — 여기서 등록/수정하면 그 회사의 실제 데이터가 바뀝니다.</span>
          <form action={stopTenantImpersonation}>
            <button type="submit">나가기</button>
          </form>
        </div>
      )}
      {quotaBanner && <div className={`erp-quota-banner erp-quota-banner-${quotaBanner.tone}`}>{quotaBanner.message}</div>}
      {(platformAnnouncements ?? []).map((a) => (
        <div className="erp-platform-announcement-banner" key={a.id}>
          <strong>공지</strong>
          <div className="erp-platform-announcement-banner-track">
            <span className="erp-platform-announcement-banner-text">{a.title}</span>
          </div>
        </div>
      ))}
      <NotificationToaster />
      <GridCellRangeStats scope="list" />
      <StickyListHeads />
      <RecentMenuTracker />
      <MidnightRefresh />
      {/* 모던 틀(넓은 화면): 리본 버튼은 상단바 오른쪽 아이콘으로, 화면 도구 줄은 상단바 바로 아래 전체 폭 한 줄로 둔다(시안은 두 줄). */}
      <TitleBar
        logoUrl={logoUrl}
        companyName={companyName}
        email={email}
        notificationBell={notificationBell}
        isMobile={isMobile}
        onToggleMenu={() => setCollapsed((c) => !c)}
        isPlatformAdmin={isPlatformAdmin}
        tools={foldRibbon ? ribbon : undefined}
      />
      {!foldRibbon && ribbon}
      {foldRibbon && !getThemeFeatures(theme).listFrameV2 && <div id={TOOLBAR_SLOT_ID} className="erp-toolbar-slot" />}
      <div className="erp-body">
        <TreeMenu
          usageWidget={usageWidget}
          collapsed={collapsed}
          isMobile={isMobile}
          onToggleCollapsed={() => setCollapsed((c) => !c)}
          disabledFeatures={disabledFeatures}
          isAdmin={isAdmin}
          isManagerOrAdmin={isManagerOrAdmin}
        />
        <div className="erp-workspace">
          <RouteProgressBar />
          <ModifierSubmitGuard />
          <NavTimingReporter />
          {/* 회사 전환·대신 보기가 바뀌면 열려 있던 탭(이전 회사 화면 주소)을 버리고 메인만 남긴다 — 안 그러면 탭을 눌러 이전 회사의 상세 주소로 가서 오류가 난다 */}
          <TabBar key={`${companyName ?? ""}|${impersonatingTenantName ?? ""}`} />
          {/* pathname을 key로 줘서 이동할 때마다 이 div를 새로 마운트시킨다 —
              안 그러면(그냥 내용만 바뀌면) 최초 진입 때 딱 한 번만 애니메이션이
              재생되고, 그 다음부터는 메뉴를 옮겨도 다시 재생되지 않는다. */}
          <div className="erp-page" id="erp-main-content" tabIndex={-1} key={pathname}>
            {children}
          </div>
        </div>
      </div>
      <StatusBar email={email} companyName={companyName} />
      {modal}
    </div>
    </ThemeFeaturesProvider>
  );
}
