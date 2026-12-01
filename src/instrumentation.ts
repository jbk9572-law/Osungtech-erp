import { reportServerError } from "@/lib/error-tracking";
import { alertIfErrorsRepeat, recordServerError } from "@/lib/server-error-log";

// Next.js는 프로덕션 빌드에서 서버 렌더링 중 예외가 나면 클라이언트로
// 내려주는 digest뿐 아니라 서버 자체 로그(Cloudflare Workers Logs 포함)
// 에서도 실제 에러 메시지를 지운다 — 보안상 의도된 동작이다. 그 결과
// "일시적인 오류로 화면을 불러오지 못했습니다"가 재현될 때 Cloudflare
// Workers Logs에 남는 건 스택트레이스뿐이고("Promise.all (index N)"),
// 정작 무엇이 왜 실패했는지는 어떤 방법으로도 확인할 수 없었다.
//
// onRequestError는 Next.js가 그 메시지를 지우기 전에 호출해주는 공식
// 훅이다 — 여기서 console.error로 찍은 내용은 마스킹되지 않은 진짜
// 에러 메시지를 포함해서 Cloudflare Workers Logs에 그대로 남는다.
//
// Cloudflare Workers Logs는 보존 기간이 짧고 검색/알림이 번거롭다 —
// 50개+ 테넌트로 늘어나면 "어느 테넌트에서 무슨 에러가 몇 번
// 났는지"를 로그를 뒤져서 찾기 어려워진다. SENTRY_DSN이 설정돼 있으면
// 같은 에러를 Sentry로도 보낸다(lib/error-tracking.ts — 가벼운 fetch
// 기반 연동, SDK 빌드 설정 변경 없음). 설정 안 돼 있으면 아무 일도
// 안 하므로 기존 동작에 영향 없다.
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string; headers: Record<string, string> },
  context: { routerKind: string; routePath: string; routeType: string }
) {
  console.error(
    JSON.stringify({
      tag: "onRequestError",
      path: request.path,
      routePath: context.routePath,
      routeType: context.routeType,
      name: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    })
  );

  // 브라우저가 요청을 취소(화면 이동·탭 닫기)해서 응답을 못 보낸 경우 — 사용자 영향이 없고 이동할 때마다 쌓여 진짜 오류를 묻어 버린다. 서버 로그에는 남기되 기록·알림·Sentry 로는 보내지 않는다.
  if (error instanceof Error && /failed to pipe response/i.test(error.message)) return;

  await recordServerError(error, {
    path: request.path,
    routePath: context.routePath,
    routeType: context.routeType,
  });

  await alertIfErrorsRepeat(context.routePath);

  await reportServerError(error, {
    path: request.path,
    routePath: context.routePath,
    routeType: context.routeType,
  });
}
