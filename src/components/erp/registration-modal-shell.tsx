"use client";

import { useCallback, useRef, useState, useEffect, type MouseEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useScrollLock } from "@/lib/use-scroll-lock";
import { ModalCloseProvider, ModalCloseHrefProvider } from "@/lib/modal-context";
import { getModalOrigin, markModalOpen, pathOf } from "@/lib/modal-origin";
import { anchorLeavesPath, notifyUserLeft } from "@/lib/nav-start";
import { softGetUrlFromSubmit } from "@/lib/soft-get-form";

const SIZE_CLASS = {
  md: "erp-modal-md",
  lg: "erp-modal-lg",
  xl: "erp-modal-xl",
} as const;

// 방금 닫은 모달 — 닫으면서 이동하는 짧은 사이에 앱이 같은 모달 칸을 한 번 더 새로 그리면, 새로 만들어진 모달은 "처음 열리는" 상태라
// 배경막이 서서히 나타났다 사라져 깜빡인다. 같은 주소에서 닫은 직후(0.8초 안) 다시 만들어지면 처음부터 숨김으로 시작한다.
const RECENT_CLOSE_MS = 800;
let lastClosed: { path: string; at: number } | null = null;
function wasJustClosed(path: string): boolean {
  return !!lastClosed && lastClosed.path === path && Date.now() - lastClosed.at < RECENT_CLOSE_MS;
}

function isInternalNavAnchor(target: EventTarget | null): boolean {
  const anchor = (target as HTMLElement | null)?.closest?.(
    "a[href]",
  ) as HTMLAnchorElement | null;
  if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download"))
    return false;
  try {
    const url = new URL(anchor.href, window.location.href);
    return url.origin === window.location.origin;
  } catch {
    return false;
  }
}

// 목록 화면 위에 폼/상세 화면을 모달로 띄우는 공용 셸.
// (dashboard)/@modal 인터셉트 라우트에서만 쓰이며, 실제 페이지 컴포넌트는
// 전혀 복제하지 않고 그대로 children으로 렌더링한다 — 그 페이지를 고치면
// 모달/전체화면 두 경로 모두 자동으로 같이 바뀐다.
export function RegistrationModalShell({
  children,
  size = "xl",
  closeHref,
}: {
  children: React.ReactNode;
  size?: "md" | "lg" | "xl";
  // 이 모달 인터셉트 라우트가 항상 닫히는 고정 목적지(예: "/sales",
  // "/sales/123") — 호출부(@modal/(.)... 라우트 파일)가 자기 자신의
  // 위치만 보고 이미 알 수 있는 값이라 거의 모든 라우트가 넘긴다.
  // 아래 closeHrefRef의 "등록되기 전" 공백을 없애는 안전장치다: 이
  // 값이 있으면 마운트 즉시(= 첫 클릭부터) router.back() 대체 없이
  // push로 닫히고, 목록 화면이 조회필터(backParam)까지 유지해 돌아가야
  // 하는 화면은 KeyboardShortcuts의 Escape href 등록이 뒤이어 이
  // 값을 더 구체적인 것으로 덮어쓴다(registerCloseHref).
  closeHref?: string;
}) {
  const router = useRouter();
  // 닫기는 실제 라우트 이동이 끝나는 걸 절대 기다리지 않는다 — 클릭한
  // 순간 이 상태를 true로 바꿔서 모달 전체(배경막+카드)를 즉시 화면에서
  // 지운다. 그 아래엔 이미 그려져 있던 목록 화면(@children)이 그대로
  // 있으므로 이걸로 "닫힘"은 완성이고, 주소를 배경 화면 URL로 되돌리는
  // 실제 라우트 이동은 그 뒤에 조용히 백그라운드로 흘려보낸다(닫힘의
  // 체감 속도가 그 이동 성공/실패나 속도에 더 이상 좌우되지 않는다).
  const [closing, setClosing] = useState(() => typeof window !== "undefined" && wasJustClosed(window.location.pathname));
  // 모달 안에서 입력/저장/버튼 조작이 있었는지 — 없으면 닫을 때 배경 화면을 서버에서 다시 받지 않는다.
  const dirtyRef = useRef(false);
  // 글자를 입력해 아직 저장하지 않은 내용이 있는가 — 배경을 잘못 눌러서(또는 Esc로) 닫을 때 확인을 받기 위한 값.
  // 검색칸(type=search·combobox)에 친 글자는 "입력한 내용"으로 치지 않는다.
  const editedRef = useRef(false);
  // 이 모달의 페이지가 KeyboardShortcuts를 통해 알려주는 "진짜 닫기
  // 목적지"(그 페이지의 Escape.href와 같은 값)로 덮어쓰기 전까지는
  // 위 closeHref prop을 기본값으로 쓴다 — 그래서 그 등록을 깜빡한
  // 화면(인쇄 미리보기 등)이나 마운트 직후의 극히 짧은 순간에도
  // router.back()(이 모달을 어떤 경로로 거쳐 왔는지에 따라 엉뚱한
  // 화면으로 가버릴 수 있다) 대신 항상 올바른 곳으로 닫힌다.
  const closeHrefRef = useRef<string | null>(closeHref ?? null);
  // 로딩 셸처럼 어떤 화면의 모달인지 모르는 경우에도 router.back()(히스토리에 같은 주소가 겹쳐 쌓였을 때
  // 닫기가 다시 같은 모달로 돌아가는 원인)에 기대지 않도록, 현재 주소의 상위 경로를 기본 닫기 목적지로 쓴다.
  const pathname = usePathname();
  // 이 주소가 모달로 열려 있음을 기억 — 모달에서 모달로 바뀌어도 "열었던 화면"은 모달이 아닌 마지막 화면으로 남는다(modal-origin.ts).
  useEffect(() => {
    markModalOpen(pathname);
  }, [pathname]);
  const fallbackCloseHref = pathname.replace(/\/[^/]+\/?$/, "") || "/dashboard";
  // 예전엔 목적지를 알게 되는 즉시 router.prefetch()로 미리 데워뒀는데,
  // 매출/매입처럼 날짜+검색어로 필터링한 목록 위에서 상세를 열었다가
  // 닫으면 그 필터가 초기화된 목록으로 돌아가는 버그가 있었다(사용자
  // 재현 — "1/1~10/30 기간에 SKU110 검색 후 상세 열었다 X로 닫으면
  // 검색조건이 사라진다"). 모달이 열려 있는 동안 미리 캐시해둔 "닫기
  // 목적지" 페이로드가 실제 닫는 시점의 최신 검색조건과 어긋날 수 있다는
  // 뜻이라, 사전 캐시 없이 닫는 시점에 항상 그 URL을 서버에서 새로
  // 받아오게 한다 — 등록/수정 저장 직후처럼 아주 짧게 로딩이 보일 수
  // 있지만, 검색 조건이 날아가는 것보다는 훨씬 낫다.
  const registerCloseHref = useCallback((href: string) => {
    closeHrefRef.current = href;
  }, []);

  const beginClosing = useCallback(() => {
    setClosing(true);
  }, []);

  const close = useCallback(() => {
    // 화면에서 즉시 사라지는 건 여기서 끝 — 이 아래 라우트 이동은 이미
    // "닫힌" 사용자 눈에는 안 보이는 뒷정리일 뿐이라, 성공/실패나 속도가
    // 닫힘 자체의 체감에 더 이상 영향을 주지 않는다.
    beginClosing();
    lastClosed = { path: pathname, at: Date.now() };
    // 저장이 아직 끝나기 전이면, 저장이 뒤늦게 끝났을 때 상세 화면으로 자동 이동해서 방금 닫은 걸 덮어쓰지 않게 알린다.
    notifyUserLeft();
    // 닫을 때는 push가 아니라 replace — push로 쌓으면 브라우저 "뒤로가기"를 눌렀을 때 방금 닫은 모달이 다시 열린다.
    // 데이터를 건드린 적이 없으면(입력·저장·버튼 없이 바로 닫음) 이미 그려져 있던 배경 화면이 그대로 맞으므로 서버에 새로
    // 요청(refresh)하지 않는다 — 무거운 화면(메인·매출관리)에서 닫기가 오래 걸리던 원인이었다.
    const leave = (href: string) => {
      router.replace(href);
      if (dirtyRef.current) router.refresh();
    };
    // 목록이 아닌 곳(예: 메인 화면의 "새 판매")에서 열었으면 고정 목적지(/sales) 대신 열었던 화면으로 돌아간다.
    // 같은 목록에서 열었으면(경로가 같으면) 그 목록이 등록해 둔 조회조건 포함 목적지를 그대로 쓴다.
    const target = closeHrefRef.current ?? fallbackCloseHref;
    const origin = getModalOrigin();
    if (origin && pathOf(origin) !== pathOf(target) && pathOf(origin) !== pathname) {
      leave(origin);
      return;
    }
    // 같은 목록에서 열었는데 등록된 목적지가 조회조건 없는 기본 주소("/products")이고, 열었던 화면에는 조회조건(검색어·기간·정렬·더보기 범위)이 있었다면
    // 그 화면 그대로 돌아간다 — 안 그러면 "아트지"를 검색해 두고 상세를 열었다 닫을 때마다 검색 전 목록으로 돌아갔다(품목관리 등 back 값을 안 싣는 목록 전부).
    // 등록된 목적지가 스스로 조회조건을 갖고 있으면(back 파라미터를 싣는 매출·매입 등) 그 값을 그대로 쓴다.
    if (origin && pathOf(origin) === pathOf(target) && !target.includes("?") && origin.includes("?")) {
      leave(origin);
      return;
    }
    // 이 페이지가 등록해준 정확한 목적지(또는 마운트 직후 아직 등록 전이면 상위 경로)로 명시 이동한다 — 브라우저
    // 히스토리(router.back())에 기대지 않으므로 이 모달을 어떤 경로로 거쳐 들어왔든 항상 같은 곳으로 닫힌다.
    leave(target);
  }, [router, beginClosing, fallbackCloseHref, pathname]);

  // 실수로 닫기(배경 클릭·Esc)는 입력한 내용이 있으면 확인을 받는다 — ✕ 버튼은 사용자가 뜻을 분명히 한 것이라 바로 닫는다.
  // 매출·매입 등록처럼 임시저장이 있는 폼도 확인은 받는다(임시저장이 있어도 "닫았는데 사라졌다"는 착각을 줄인다).
  const requestClose = useCallback(() => {
    if (editedRef.current && !window.confirm("입력한 내용이 저장되지 않았습니다. 닫을까요?")) return;
    close();
  }, [close]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      const target = e.target;
      const isEditable =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isEditable) return;
      requestClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [requestClose]);

  useScrollLock(true);

  // 접근성: 모달이 열리면 포커스를 모달 안으로 옮기고(이미 안쪽 입력칸에 포커스가 있으면 그대로 둔다),
  // 닫히면 모달을 열었던 요소로 포커스를 되돌린다.
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    return () => {
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, []);

  // 탭·메뉴처럼 모달 바깥의 링크를 눌러 다른 화면으로 가는 순간에도 즉시 닫힌 모습을 보여준다 — 소프트 이동 중에는
  // 병렬 라우트 슬롯이 이전 모달을 새 화면이 도착할 때까지 붙들고 있어서, 느린 화면으로 가면 모달이 한참 떠 있다가 사라졌다.
  useEffect(() => {
    function onDocClick(e: globalThis.MouseEvent) {
      if (dialogRef.current?.contains(e.target as Node)) return;
      // 링크(탭·사이드 메뉴) 말고도, 리본의 즐겨찾기·최근 화면·메뉴 검색 항목은 링크가 아니라 버튼이 router.push로 이동한다.
      const isRibbonNavItem = (e.target as HTMLElement | null)?.closest?.(".erp-ribbon-dropdown-item, .erp-ribbon-searchitem");
      if (isInternalNavAnchor(e.target) || isRibbonNavItem) beginClosing();
    }
    document.addEventListener("click", onDocClick, true);
    return () => document.removeEventListener("click", onDocClick, true);
  }, [beginClosing]);

  function markEdited(e: { target: EventTarget | null }) {
    const el = e.target as HTMLElement | null;
    if (!el?.closest?.("input, textarea, select, [contenteditable]")) return;
    if (el.closest?.('[type="search"], [role="combobox"], [data-quick-add-search], [data-no-dirty]')) return;
    editedRef.current = true;
  }

  function markDirty(e: { target: EventTarget | null }) {
    const el = e.target as HTMLElement | null;
    if (el?.closest?.("[data-modal-close], .erp-modal-window-close")) return;
    dirtyRef.current = true;
  }

  function handleClickCapture(e: MouseEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement | null)?.closest?.("button")) markDirty(e);
    // "ESC 닫기" 링크처럼 이 모달을 벗어나는 실제 이동이 시작되는 순간,
    // 그 이동이 끝나길 기다리지 않고 즉시 닫히는 모습을 보여준다.
    // 같은 경로에서 ?옵션만 바꾸는 링크(인쇄 옵션 전환 등)는 모달 안에 머무는 이동이라 닫지 않는다 —
    // 예전엔 이것까지 "닫힘"으로 처리해 옵션 버튼을 누르면 모달이 사라진 채 먹통이 됐다.
    const anchor = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (anchor && isInternalNavAnchor(e.target) && anchorLeavesPath(anchor.href, window.location.href)) beginClosing();
  }

  return (
    <div
      className={`erp-modal-overlay${closing ? " closing" : ""}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={`erp-modal ${SIZE_CLASS[size]}${closing ? " closing" : ""}`}
        style={{ minHeight: 0, outline: "none" }}
        onClickCapture={handleClickCapture}
        onChangeCapture={(e) => {
          markDirty(e);
          markEdited(e);
        }}
        onInputCapture={markEdited}
        onSubmitCapture={markDirty}
        onSubmit={(e) => {
          // 모달 안의 조회 폼(<form method="get">)은 브라우저 기본 제출(문서 통째로 새로 불러오기)을 하면 모달이 풀려 전체 화면이 된다 — 앱 안 이동으로 바꿔 모달에 머문다.
          if (e.defaultPrevented || !(e.target instanceof HTMLFormElement)) return;
          const url = softGetUrlFromSubmit(e.target, (e.nativeEvent as SubmitEvent).submitter);
          if (!url) return;
          e.preventDefault();
          router.replace(url);
        }}
      >
        <button
          type="button"
          className="erp-modal-window-close print:hidden"
          onClick={close}
          aria-label="닫기"
        >
          ✕
        </button>
        <div className="erp-modal-body erp-u-flex-1 erp-u-minh-0">
          <ModalCloseProvider value={close}>
            <ModalCloseHrefProvider value={registerCloseHref}>{children}</ModalCloseHrefProvider>
          </ModalCloseProvider>
        </div>
      </div>
    </div>
  );
}
