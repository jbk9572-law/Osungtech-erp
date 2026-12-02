// 모달 안의 조회 폼(<form method="get">)을 "페이지 통째로 새로 불러오기" 대신 앱 안 이동으로 바꾸기 위한 주소 만들기.
// 브라우저의 기본 제출은 문서를 새로 불러오므로, 인터셉트 라우트로 열린 모달이 풀려 전체 화면이 돼 버린다(재고현황 → 품목 입출고내역 모달에서 월 조회 시 재현).
// 기본 제출과 같은 주소를 만든다: 폼 action(없으면 현재 주소)의 쿼리를 폼 입력값으로 통째로 바꾸고, # 부분은 유지한다.

/** 같은 출처의 GET 폼 제출이면 이동할 주소(경로+쿼리+#)를, 아니면 null(= 건드리지 않음). */
export function buildGetFormUrl(
  method: string | null | undefined,
  action: string | null | undefined,
  entries: Iterable<[string, unknown]>,
  currentHref: string,
): string | null {
  if ((method ?? "").toLowerCase() !== "get") return null;
  let url: URL;
  try {
    url = new URL(action || currentHref, currentHref);
  } catch {
    return null;
  }
  if (url.origin !== new URL(currentHref).origin) return null;
  const params = new URLSearchParams();
  for (const [k, v] of entries) {
    if (typeof v === "string") params.append(k, v); // 파일 입력은 GET 에 실을 수 없다
  }
  const qs = params.toString();
  return `${url.pathname}${qs ? `?${qs}` : ""}${url.hash}`;
}

/** submit 이벤트의 폼에서 위 함수를 부른다(브라우저 전용). 제출 버튼의 formaction·formmethod 도 반영한다. */
export function softGetUrlFromSubmit(form: HTMLFormElement, submitter: HTMLElement | null | undefined): string | null {
  const method = submitter?.getAttribute("formmethod") ?? form.getAttribute("method");
  const action = submitter?.getAttribute("formaction") ?? form.getAttribute("action");
  return buildGetFormUrl(method, action, new FormData(form).entries(), window.location.href);
}
