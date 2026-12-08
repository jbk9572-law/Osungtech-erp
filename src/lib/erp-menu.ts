import { findByLongestPrefix } from "@/lib/route-match";

// 실제로 존재하는 메뉴(라우트)의 단일 소스 — 트리메뉴/빠른검색/즐겨찾기/
// 최근메뉴가 전부 이 목록에서 파생된 걸 쓴다 (같은 프로그램처럼 보이려면
// 메뉴 소스가 하나여야 한다). 예전엔 트리메뉴가 이 목록과 별개로 자기
// 순서를 갖고 있어서(할일관리가 트리에서만 2번째였음) 서로 어긋났었다.
export type MenuLeaf = {
  label: string;
  href: string;
  // 빠른검색/즐겨찾기용 평평한 라벨이 "그룹 > 항목" 기계적 규칙과 다를 때만
  // 지정한다(예: "메인 대시보드 > 홈"이 아니라 그냥 "메인 대시보드").
  flatLabel?: string;
  // 화면 자체가 "이 화면은 관리자만 볼 수 있습니다"로 통째로 막혀있는
  // 항목만 true로 표시한다 — 관리자가 아니면 클릭해도 벽만 보게 되므로
  // 메뉴/빠른검색/즐겨찾기에서 애초에 노출하지 않는다. 관리자 여부와
  // 무관하게 "보는 건 누구나, 바꾸는 건 관리자만"인 화면(예:
  // 결재매트릭스)은 실제로 볼 게 있으니 여기 표시하지 않는다.
  adminOnly?: boolean;
  // 트리 메뉴에 안 보이는(hidden) 화면이 열려 있을 때 대신 켜 둘 보이는 항목의 href — 예: 창고 이동 이력 화면 → "창고" 항목.
  showAs?: string;
  // adminOnly와 같은 이유지만 기준이 "관리자만"이 아니라 "관리자 또는
  // 매니저"인 화면(예: 운영자 문의 — 일반 직원이 쓰는 채널이 아니라
  // 회사를 대표해 운영자와 소통하는 공식 채널로 보기로 함)에 쓴다.
  managerOrAdminOnly?: boolean;
  // 독립된 트리메뉴/빠른검색/즐겨찾기 진입점으로 노출할 필요가 없는
  // 화면에 표시한다(예: 창고 이동 이력 — 이제 "창고" 화면 안에서 같이
  // 보여준다). adminOnly와 달리 권한과 무관하게 항상 숨긴다. 다만
  // MENU_ITEMS(타이틀바 현재 위치 라벨, 최근메뉴 기록)에는 그대로
  // 남겨둔다 — 안 그러면 그 화면에 들어갔을 때 타이틀바가 더 짧은
  // prefix(예: "/inventory")로 잘못 매칭돼 엉뚱한 라벨을 보여준다.
  hidden?: boolean;
  // 그룹 단위 featureKey(아래)와 별개로, 한 항목만 테넌트별로 껐다 켤 수
  // 있게 한다. 대메뉴 통폐합(20개 → 13개)으로 예전엔 자기 featureKey를
  // 가진 독립 그룹이었던 화면(예: 영업관리 crm, 공문관리
  // official_documents)이 이제 항상 켜져 있는 다른 그룹(매출관리 등)
  // 안의 항목 몇 개로 들어와 있어서, 그 항목들만 따로 끌 수 있어야
  // 그룹 전체를 껐다 켰다 하던 기존 기능이 안 없어진다.
  featureKey?: string;
  // 같은 화면 묶음(예: 재고 정리 = 입고 전 출고 | 입고분 정합 | 데이터 점검)을 화면 위 두 번째 탭 줄로 오가게 할 때 쓴다.
  //  · 대표 항목(보이는 항목)에는 자기 탭 이름(subTabLabel)을, 같은 묶음의 숨김 항목에는 tabLabel 과 showAs(대표 항목 주소)를 적는다.
  //  · 트리에는 대표 항목 하나만 보이고, 묶음 안 화면은 모두 그 항목이 켜진다.
  subTabLabel?: string;
  tabLabel?: string;
};
// featureKey가 있는 그룹만 테넌트별로 껐다 켰다 할 수 있다(SaaS 판매용
// 전환 — 회사마다 쓰는 기능이 다 다르니, 예를 들어 생산 안 하는 유통사는
// 생산관리를, 오성테크가 아닌 회사는 모조지 계산을 끌 수 있어야 한다).
// 없으면 모든 테넌트에서 항상 켜져 있는 핵심 기능으로 취급한다. 실제
// on/off 값은 DB(tenants.disabled_features, migration 104)에 저장되고,
// 이 배열은 "무엇을 토글할 수 있는가"라는 카탈로그 역할만 한다.
// tabbed: true 인 묶음은 소속 화면 어디서나 화면 위에 같은 탭 줄(보이는 항목 전부)이 자동으로 나온다 — 화면마다 탭을 따로 그리지 않는다(menuTabsFor, MenuGroupTabs).
export type MenuGroup = { label: string; items: MenuLeaf[]; featureKey?: string; tabbed?: boolean };

// 20개였던 대메뉴를 13개로 통폐합했다(사용자 지적: "메뉴가 너무 많다,
// 상단 가로 메뉴바로 옮기는 것도 검토했지만 13개도 한 줄에 거의 꽉 차서
// 오히려 가로 넘침 문제가 생겨 트리메뉴는 그대로 두고 통폐합만 하기로
// 결정함"). 화면/라우트/서버 액션/RLS는 전부 그대로 두고, "어느 대메뉴
// 밑에 뜨는가"만 재배치했다 — 기능을 없앤 게 아니라 정리한 것.
//   - 거래처관리 → 매출관리(출고처/미수금)·매입관리(공급처/미지급금)로
//     쪼개서 흡수: 파는 것 관련은 매출관리, 사는 것 관련은 매입관리로.
//   - 영업관리(crm) → 매출관리로 흡수. 영업활동관리/견적서관리는
//     featureKey를 그룹이 아니라 항목 단위로 옮겨 달아서, 이 두 화면만
//     따로 켜고 끄던 기존 동작을 그대로 유지한다.
//   - 품목관리 → 재고관리로 흡수(품목마스터도 결국 재고 기준정보).
//   - 전자결재 + 공문관리 → "결재/문서"로 통합(공문관리가 이미 전자결재의
//     결재선/전결권 인프라를 재사용하고 있어 논리적으로도 한 묶음).
//     각각 approvals/official_documents featureKey를 항목 단위로 유지.
//   - 캘린더 + 할일관리 → "일정관리"로 통합.
//   - 시스템관리 → 환경설정으로 흡수(이미 전부 adminOnly라 위화감 없음).
//   - 공지사항 → 게시판으로 흡수(게시판이 이미 공지사항을 모아 보여주고
//     있어서 단독 메뉴가 사실상 중복이었다).
//   - 게시판/메일함/결재·문서 → "그룹웨어"로 재통합(판매용 SaaS 전환
//     시점에 커뮤니케이션·문서 관련 화면이 메뉴 여기저기(독립 그룹,
//     인사관리 하위 등)에 흩어져 있어 한 묶음처럼 안 보인다는 지적).
//     인사관리에 있던 문서함(사내 서식 발급)도 "문서"라는 성격이 같아
//     같이 옮겼다 — 근태/연차/급여만 남아도 인사관리는 여전히 온전한
//     묶음이다. 화면/라우트/서버 액션/RLS는 전혀 안 바꿨고 메뉴 배치만
//     바꿨다.
export const MENU_GROUPS: MenuGroup[] = [
  { label: "메인 대시보드", items: [{ label: "홈", href: "/dashboard", flatLabel: "메인 대시보드" }] },
  {
    label: "그룹웨어",
    items: [
      // 게시판이 공지사항/인사문서함/공문함/기안함 4개를 전부 한 화면에
      // 모아 보여주는데(board/page.tsx) 그 4개가 트리메뉴에도 각각 따로
      // 떠 있으면 "같은 걸 두 번 찾아 들어가야 하는" 중복 메뉴가 된다는
      // 지적(2026-10-15)으로, 이 4개는 독립 메뉴 항목에서 내리고
      // 게시판을 단일 진입점으로 삼는다. 화면/라우트/서버 액션/RLS는
      // 전혀 안 건드렸다 — hidden은 "창고 이동 이력"과 같은 기존
      // 패턴으로, 트리메뉴/빠른검색/즐겨찾기에서만 숨기고 직접 URL
      // 접근이나 다른 화면에서의 링크(게시판의 글쓰기 바로가기, 상세
      // 패널의 로트/문서 링크 등)는 그대로 동작한다. 각 화면은 목록
      // 화면 자체에 "새로 작성" 진입점이 이미 있어서(F2/새 글쓰기
      // 버튼), 게시판의 바로가기로 들어가면 거기서 바로 새로 쓸 수
      // 있다 — 작성 진입점을 잃는 게 아니라 게시판을 거쳐 가게
      // 바뀌었을 뿐이다.
      { label: "게시판", href: "/board", flatLabel: "게시판" },
      { label: "공지사항", href: "/announcements", hidden: true, showAs: "/board" },
      { label: "메신저", href: "/messenger", featureKey: "messenger" },
      { label: "메일함", href: "/mail", featureKey: "mail" },
      { label: "문서함", href: "/hr/documents", hidden: true, showAs: "/board" },
      { label: "문서 양식 관리", href: "/hr/documents/templates", adminOnly: true },
      { label: "기안함", href: "/approvals", featureKey: "approvals", hidden: true, showAs: "/board" },
      // 임시저장함(구 별도 화면)은 기안함의 "임시저장" 탭으로,
      // 공유결재선/결재매트릭스(구 별도 화면 2개)는 이 화면의 탭으로
      // 통폐합했다 — 감사에서 지적된 화면 통폐합(2026-09-29).
      { label: "결재선 설정", href: "/approvals/lines", featureKey: "approvals" },
      // 전자결재(사내 기안)와 결재 인프라(결재선/전결권)는 그대로
      // 재사용하되, 회사 밖으로 나가는 공식 문서를 다루는 별도 모듈이라
      // featureKey는 따로 유지한다.
      // 내 공문함/받은 공문함은 별도 메뉴 항목이 아니라 화면 안 탭으로
      // 전환한다 — 페이지 자체(official-documents-list.tsx)가 이미
      // TABS로 둘을 오갈 수 있어서, 기안함의 임시저장 탭처럼 메뉴 항목
      // 중복이었다(사용자 지적).
      { label: "공문함", href: "/official-documents", featureKey: "official_documents", hidden: true, showAs: "/board" },
    ],
  },
  {
    label: "매출관리",
    items: [
      { label: "출고관리", href: "/sales" },
      { label: "출고처관리", href: "/customers" },
      { label: "미수금현황", href: "/receivables", hidden: true, showAs: "/customers" },
      { label: "직접입력 줄 정리", href: "/sales/custom-lines", hidden: true, showAs: "/sales" },
      { label: "영업활동관리", href: "/sales-activities", featureKey: "crm" },
      { label: "견적서관리", href: "/quotes", featureKey: "crm" },
    ],
  },
  {
    label: "매입관리",
    items: [
      { label: "입고관리", href: "/purchases" },
      { label: "구매요청", href: "/purchase-requests" },
      // 재고 부족 품목을 보고 발주를 제안하는 화면 — 재고가 아니라 "사는 일"이라 매입관리에 둔다(재고현황 도구줄 링크에서도 들어간다).
      { label: "재고 부족 자동 발주 제안", href: "/inventory/reorder-suggestions" },
      { label: "구매 견적요청", href: "/purchase-quote-requests" },
      { label: "공급처관리", href: "/suppliers" },
      { label: "미지급금현황", href: "/payables", hidden: true, showAs: "/suppliers" },
    ],
  },
  {
    label: "재고관리",
    tabbed: true,
    items: [
      { label: "재고현황", href: "/inventory" },
      // 빌려줬다가 돌려받는 거래(별도 장부) — 등록은 매출 전표 등록의 "일시반출" 탭, 반납·취소는 이 화면.
      { label: "일시반출 현황", href: "/inventory/loans" },
      // 재고 실사 — QR 자동실사·QR 라벨 인쇄는 실사 도구라 이 안의 두 번째 탭으로 합쳤다(트리·탭이 따로 늘어나던 것 정리).
      { label: "재고 실사", href: "/inventory/count", subTabLabel: "재고 실사" },
      { label: "QR 자동실사", href: "/inventory/count/scan", hidden: true, showAs: "/inventory/count", tabLabel: "QR 자동실사" },
      { label: "QR 라벨 인쇄", href: "/inventory/qr-labels", hidden: true, showAs: "/inventory/count", tabLabel: "QR 라벨 인쇄" },
      // 재고 정리 — 입고 전 출고 연결 · 옛 입고분 정합(정리 기준일 포함) · 데이터 점검은 한 흐름이다(정리 기준일이 셋 모두에 영향을 준다).
      // 데이터 점검은 재고·전표·원가·세금계산서·수금/지급 기록이 서로 맞는지 20가지를 검사한다(읽기 전용).
      { label: "재고 정리", href: "/inventory/shortfalls", subTabLabel: "입고 전 출고" },
      { label: "입고분 정합", href: "/inventory/reconcile", hidden: true, showAs: "/inventory/shortfalls", tabLabel: "입고분 정합" },
      { label: "데이터 점검", href: "/inventory/data-check", hidden: true, showAs: "/inventory/shortfalls", tabLabel: "데이터 점검" },
      // 창고 관리(마스터)와 창고 이동(거래 이력)은 원래 메뉴 항목이
      // 따로 있었는데, 사용자가 "두 화면이 단절돼 보인다"고 지적해서
      // 화면 하나("창고")로 묶었다. 데이터/서버 액션/RLS는 그대로 완전히
      // 분리돼 있다 — 합친 건 진입점(메뉴)과 화면(창고 목록 아래에 창고
      // 이동 이력을 같이 보여줌)뿐이다.
      { label: "창고", href: "/inventory/warehouses" },
      { label: "창고 이동 이력", href: "/inventory/transfers", hidden: true, showAs: "/inventory/warehouses" },
      // 다른 소메뉴들과 달리 "관리번호 하나로 찾아보는" 보조 유틸리티라
      // 소메뉴에 혼자 덩그러니 있는 게 어색하다는 지적으로, 재고현황
      // 화면(가장 자연스러운 진입점) 툴바에 링크로 옮기고 트리메뉴/
      // 빠른검색에서는 숨겼다. 매입/매출 품목 로트뿐 아니라 생산지시
      // (LOT {지시번호} 관례)까지 같이 조회되게 넓혀서, 매출/매입 상세의
      // 로트 배지와 생산관리 상세의 LOT번호에서도 들어올 수 있다.
      { label: "품목·관리번호 통합조회", href: "/inventory/lot-lookup", hidden: true, showAs: "/inventory" },
      { label: "품목관리", href: "/products" },
    ],
  },
  {
    label: "생산관리",
    items: [
      { label: "거래처 발주 승인", href: "/customer-orders" },
      { label: "생산지시 내역", href: "/production" },
      { label: "하청업체관리", href: "/subcontractors" },
      { label: "외주비정산", href: "/subcontractor-payables", hidden: true, showAs: "/subcontractors" },
    ],
    featureKey: "production",
  },
  {
    label: "인사관리",
    items: [
      { label: "근태", href: "/hr/attendance" },
      { label: "연차관리", href: "/hr/leave-balances", adminOnly: true },
      // 급여 기준 설정/직원 급여정보/급여명세는 원래 메뉴 항목이 따로
      // 있었는데, 서로 참조하며 쓰는 하나의 급여 처리 흐름이라("급여
      // 기준을 먼저 등록해주세요" 식으로 actions.ts가 이미 서로를
      // 언급하고 있었다) 화면 하나("급여관리")로 합쳤다.
      { label: "급여관리", href: "/hr/payroll", adminOnly: true },
    ],
    featureKey: "hr",
  },
  {
    label: "일정관리",
    items: [
      { label: "캘린더", href: "/calendar" },
      { label: "할일관리", href: "/todos" },
    ],
  },
  {
    // 성격이 같은 회계/집계 화면 2개(지급결의양식·월별 리포트)를 한
    // 그룹으로 모았다 — 예전엔 이 둘이 "보고서"/"확장모듈"에 각각 하나씩
    // 흩어져 있어서, 정작 확장모듈엔 계산 도구가 아닌 월별 리포트가
    // 섞여 있고 "보고서"는 항목이 1개뿐인 그룹으로 쪼개지는 어색함이
    // 있었다. 전표관리(매출/매입 주문을 그대로 다시 나열만 하던 화면)는
    // 매출관리/매입관리와 정보가 중복되고 독자적인 가치가 없어 삭제.
    label: "회계·보고서",
    items: [
      { label: "지급결의양식", href: "/reports/payment-requests" },
      { label: "월별 리포트", href: "/reports/monthly" },
      { label: "수불부", href: "/reports/ledger" },
      { label: "부가세 신고 자료", href: "/reports/vat" },
      { label: "간이 손익계산서", href: "/reports/income-statement" },
    ],
  },
  {
    label: "확장모듈",
    items: [
      // findMenuItem이 가장 구체적인(긴) href를 우선하므로, 여기 순서는
      // 라우팅 정확성과 무관하게 순수히 화면 표시 우선순위로 정한다 —
      // 모조지 계산이 주 기능, 재단 배치 시뮬레이터는 그 안에서 이어지는
      // 하위 기능이라 뒤에 둔다.
      { label: "모조지 계산", href: "/paper-calc" },
      { label: "재단 배치 시뮬레이터", href: "/paper-calc/manual" },
    ],
    featureKey: "paper_calc",
  },
  {
    label: "환경설정",
    items: [
      { label: "회사정보", href: "/settings/company", adminOnly: true },
      { label: "조직도 관리", href: "/settings/departments", adminOnly: true },
      { label: "전결권 관리", href: "/settings/delegations" },
      { label: "전자서명 등록", href: "/settings/signature" },
      { label: "메일 계정 연동", href: "/settings/mail" },
      { label: "기능 관리", href: "/settings/features", adminOnly: true },
      { label: "화면별 부서 접근 권한", href: "/settings/page-access", adminOnly: true },
      { label: "비밀번호 변경", href: "/settings/password" },
      { label: "운영자 문의", href: "/settings/support", managerOrAdminOnly: true },
      { label: "구독/결제", href: "/settings/billing", adminOnly: true },
      { label: "권한관리", href: "/settings/users", adminOnly: true },
      { label: "백업/복원", href: "/settings/backup", adminOnly: true },
      { label: "변경 이력", href: "/settings/audit-log", adminOnly: true },
      { label: "샌드박스 도구", href: "/settings/sandbox", adminOnly: true },
    ],
  },
];

// 테넌트가 끈 기능(featureKey) 그룹 및 관리자 전용 항목(adminOnly, 일반
// 사용자에게는 안 보임)을 제외한 메뉴 목록. 트리메뉴/빠른검색/최근메뉴
// 전부 이 함수를 거친 결과만 써야, 꺼진 메뉴나 관리자 전용 화면이
// 어디서는 보이고 어디서는 안 보이는 불일치가 안 생긴다. 항목을
// 걸러내고 남은 게 없는 그룹(예: 전부 관리자 전용인 시스템관리)은
// 그룹째로 사라진다 — 눌러도 아무것도 없는 빈 그룹 헤더만 남는 걸
// 막는다.
// 그룹 전체(featureKey)뿐 아니라 세부 메뉴 항목 하나하나도 각자의 href를
// 키로 켜고 끌 수 있다(환경설정 > 기능 관리 화면에서 그누보드 관리자
// 페이지 수준으로 세분화한 요청 — 그룹 단위로만 끄던 걸 항목 단위까지
// 넓혔다). disabled_features 배열에는 그룹 featureKey와 leaf href가
// 같은 배열에 섞여 들어간다 — 서로 형태가 겹치지 않아(featureKey는
// "production" 같은 짧은 단어, href는 "/production"처럼 슬래시로
// 시작) 충돌하지 않는다.
export function getVisibleMenuGroups(
  disabledFeatures: string[],
  isAdmin: boolean,
  isManagerOrAdmin: boolean = isAdmin,
): MenuGroup[] {
  return MENU_GROUPS.filter((g) => !g.featureKey || !disabledFeatures.includes(g.featureKey))
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) =>
          !disabledFeatures.includes(i.href) &&
          (isAdmin || !i.adminOnly) &&
          (isManagerOrAdmin || !i.managerOrAdminOnly) &&
          !i.hidden &&
          (!i.featureKey || !disabledFeatures.includes(i.featureKey))
      ),
    }))
    .filter((g) => g.items.length > 0);
}

// 환경설정 > 기능 관리 화면 자기 자신은 꺼버리면 다시 켤 방법이
// 없어지므로(자물쇠 잠그고 열쇠도 같이 잠근 상태) 항목 단위 토글
// 목록에서 아예 빼서 항상 켜져 있게 한다.
export const MENU_TOGGLE_LOCKED_HREFS = new Set(["/settings/features", "/dashboard"]);

// MENU_GROUPS의 featureKey/leaf-href 토글은 전부 "메뉴 항목 하나를 통째로
// 숨긴다"는 공통 형태인데, 어떤 테넌트 설정은 메뉴를 숨기는 게 아니라
// 기존 화면 안의 특정 필드/동작만 켜고 끈다(예: 품목관리의 "모품목 선택"
// 필드 — 이형/삼각거래가 있는 업종만 쓰는 개념). 같은 disabled_features
// 저장소(tenants.disabled_features)와 같은 FeatureToggle/
// setTenantFeatureEnabled를 그대로 재사용하되, MENU_GROUPS와는 별도
// 카탈로그로 관리한다 — 범용 SaaS 확장 요청(불특정 다수 업종 지원)에서
// 처음 추가됨. 새로운 "화면 안 토글"이 생기면 여기에 항목만 추가하면
// 된다(해당 화면에서 require-feature-enabled.ts의 isFeatureEnabled로
// 조회).
export const BEHAVIOR_FEATURE_KEYS: { key: string; label: string; description: string }[] = [
  {
    key: "derived_sku",
    label: "파생 SKU(이형/삼각거래)",
    description:
      "품목관리의 \"모품목 선택\" 필드를 켜고 끕니다. 매입은 한 품목으로 받고 매출은 거래처별로 다른 SKU/단가로 나눠 내보내는 이형·삼각거래가 있는 업종에서만 켜면 됩니다. 꺼도 이미 등록된 파생 SKU는 그대로 동작합니다.",
  },
];

// 플랫폼 관리자 > 환경설정의 "업종 템플릿" 버튼이 쓰는 일괄 적용표 —
// 신규 고객사를 받을 때마다 생산관리/확장모듈 토글을 손으로 하나하나
// 꺼주던 걸, 업종 하나만 골라 한 번에 적용하게 해 달라는 요청으로
// 추가됨. set_tenant_theme()처럼 플랫폼 관리자 전용이고, 적용은
// disabled_features 배열을 한 번 세팅해주는 "시작값"일 뿐이라 그 뒤로
// 테넌트 관리자는 환경설정 > 기능 관리에서 개별 항목을 똑같이 자유롭게
// 다시 켜고 끌 수 있다 — 이 표는 그 자유도를 제한하지 않는다.
export const INDUSTRY_PRESETS: {
  key: string;
  label: string;
  description: string;
  disable: string[];
  enable: string[];
}[] = [
  {
    key: "distribution",
    label: "유통/도소매업",
    description: "매출·매입·재고 위주로 구성합니다. 생산관리와 제조 특화 확장모듈(모조지 계산, 재단 배치 시뮬레이터)은 끕니다.",
    disable: ["production", "paper_calc"],
    enable: [],
  },
  {
    key: "manufacturing",
    label: "제조/가공업",
    description: "생산관리와 제조 특화 확장모듈(모조지 계산, 재단 배치 시뮬레이터)을 켭니다.",
    disable: [],
    enable: ["production", "paper_calc"],
  },
  {
    key: "food",
    label: "식품 제조/유통업",
    description:
      "생산관리를 켜고(소수 수량·kg 단위 품목 지원), 종이 제조 전용 확장모듈(모조지 계산, 재단 배치 시뮬레이터)과 파생 SKU는 끕니다. 재고 실사·QR 라벨은 LOT 추적에 쓰므로 켭니다.",
    disable: ["paper_calc", "derived_sku"],
    enable: ["production", "/inventory/count", "/inventory/count/scan", "/inventory/qr-labels"],
  },
  {
    key: "retail",
    label: "소매/매장업",
    description:
      "매출·매입·재고 위주로 구성하고 생산관리, 확장모듈, 영업활동·견적(CRM), 구매 견적요청은 끕니다. 반품이 잦은 흐름은 매출 화면의 반품 처리를 그대로 씁니다.",
    disable: ["production", "paper_calc", "derived_sku", "crm", "/purchase-quote-requests"],
    enable: ["/inventory/count", "/inventory/reorder-suggestions"],
  },
  {
    key: "service",
    label: "서비스/용역업",
    description:
      "재고를 거의 쓰지 않는 회사용입니다. 생산관리·확장모듈과 재고 실사·QR·자동 발주 제안을 끄고, 영업활동·견적(CRM)과 인사관리는 켭니다. 품목 없이 이름만 적는 줄은 매출·매입 입력에서 그대로 쓸 수 있습니다.",
    disable: [
      "production",
      "paper_calc",
      "derived_sku",
      "/inventory/count",
      "/inventory/count/scan",
      "/inventory/qr-labels",
      "/inventory/reorder-suggestions",
    ],
    enable: ["crm", "hr"],
  },
];

export type MenuItem = { label: string; href: string };

// 지금 주소(pathname)에서 트리 메뉴가 켜 둘 항목의 href — 모든 메뉴 항목(숨김 포함) 중 "주소 마디 단위로 앞부분이 일치하는 가장 긴 것" 하나.
// 예전에는 항목마다 pathname.startsWith(href) 로 따로 판단해서 /inventory/count 에서 "재고현황"(/inventory)과 "재고 실사"가 같이 켜졌다.
// 숨김 항목이 가장 길게 맞으면 showAs 로 지정한 보이는 항목을 대신 켠다(없으면 null).
export function activeMenuHref(pathname: string, groups: MenuGroup[] = MENU_GROUPS): string | null {
  let best: MenuLeaf | null = null;
  for (const g of groups) {
    for (const i of g.items) {
      if (pathname !== i.href && !pathname.startsWith(`${i.href}/`)) continue;
      if (!best || i.href.length > best.href.length) best = i;
    }
  }
  if (!best) return null;
  return best.hidden ? (best.showAs ?? null) : best.href;
}

function flatten(groups: MenuGroup[]): MenuItem[] {
  return groups.flatMap((group) =>
    group.items.map((item) => ({
      label: item.flatLabel ?? (group.items.length === 1 && group.label === item.label
        ? group.label
        : `${group.label} > ${item.label}`),
      href: item.href,
    }))
  );
}

export const MENU_ITEMS: MenuItem[] = flatten(MENU_GROUPS);

// tabbed 묶음 소속 화면 위에 그릴 탭 줄 — 트리 메뉴 정의 한 곳에서만 뽑는다(트리와 탭이 따로 적혀 어긋난다는 지적).
//  · top: 묶음의 보이는 항목 전부(트리와 같은 이름·순서). 지금 화면이 속한 항목이 active.
//  · sub: 지금 항목이 같은 묶음 화면(숨김 항목 + subTabLabel/tabLabel)을 가졌을 때만 두 번째 줄.
// 묶음 소속이 아니거나 인쇄 화면이면 null — 탭을 안 그린다.
export type MenuTabs = {
  top: { label: string; href: string; active: boolean }[];
  sub: { label: string; href: string; active: boolean }[] | null;
};
export function menuTabsFor(pathname: string, groups: MenuGroup[] = MENU_GROUPS): MenuTabs | null {
  if (/\/print(\/|$)/.test(pathname)) return null;
  let group: MenuGroup | null = null;
  let best: MenuLeaf | null = null;
  for (const g of groups) {
    for (const i of g.items) {
      if (pathname !== i.href && !pathname.startsWith(`${i.href}/`)) continue;
      if (!best || i.href.length > best.href.length) {
        best = i;
        group = g;
      }
    }
  }
  if (!group?.tabbed || !best) return null;
  const activeTop = best.hidden ? (best.showAs ?? null) : best.href;
  const visible = group.items.filter((i) => !i.hidden);
  const top = visible.map((i) => ({ label: i.label, href: i.href, active: i.href === activeTop }));
  const parent = visible.find((i) => i.href === activeTop);
  const children = parent ? group.items.filter((i) => i.hidden && i.showAs === parent.href && i.tabLabel) : [];
  const sub =
    parent?.subTabLabel && children.length
      ? [{ label: parent.subTabLabel, href: parent.href }, ...children.map((c) => ({ label: c.tabLabel as string, href: c.href }))].map((t) => ({ ...t, active: t.href === best!.href }))
      : null;
  return { top, sub };
}

// 빠른검색처럼 "지금 이 사람이 실제로 들어갈 수 있는 메뉴"만 보여줘야
// 하는 곳에서 쓴다. 타이틀바 현재 위치 라벨(labelFor류)은 일부러 이
// 함수를 안 쓰고 전체 MENU_ITEMS를 그대로 쓴다 — 꺼진 기능/관리자 전용
// 페이지에 어쩌다 남아있는 링크로 들어가도 타이틀바 라벨 자체는 정상
// 표시돼야 한다.
export function getVisibleMenuItems(
  disabledFeatures: string[],
  isAdmin: boolean,
  isManagerOrAdmin: boolean = isAdmin,
): MenuItem[] {
  return flatten(getVisibleMenuGroups(disabledFeatures, isAdmin, isManagerOrAdmin));
}

export function findMenuItem(pathname: string): MenuItem | undefined {
  return findByLongestPrefix(MENU_ITEMS, pathname, (m) => m.href);
}
