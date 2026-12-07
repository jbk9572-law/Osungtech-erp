// 새 버전이 배포된 뒤에도 브라우저에 옛 화면이 열려 있으면, 그 화면이 부르는 서버 동작(Server Action)의 주소가 서버에서 바뀌어
// "Server Action ... was not found on the server" 오류가 난다. 코드 문제가 아니라 화면이 오래된 것이라, 새로고침하면 해결된다 —
// 날것의 영어 오류를 그대로 보여 주지 않고 쉬운 안내로 바꾸고, 오류 화면에서는 한 번만 자동으로 새로고침한다.
export const STALE_DEPLOY_MESSAGE = "새 버전이 배포되어 이 화면이 오래된 상태입니다. 새로고침(Ctrl+F5) 후 다시 시도해 주세요.";

const PATTERN = /Server Action .* was not found on the server|Failed to find Server Action/i;
const RELOAD_KEY = "erp.stale-deploy-reloaded";

export function isStaleDeployError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return PATTERN.test(message);
}

/** 오래된 화면 오류면 한 번만 자동으로 새로고침한다(무한 반복 방지: 같은 탭에서 한 번). 새로고침을 시작했으면 true. */
export function reloadOnceForStaleDeploy(error: unknown): boolean {
  if (!isStaleDeployError(error)) return false;
  try {
    if (window.sessionStorage.getItem(RELOAD_KEY)) return false;
    window.sessionStorage.setItem(RELOAD_KEY, "1");
  } catch {
    return false; // 저장소를 못 쓰면 반복 방지를 보장할 수 없어 자동 새로고침은 하지 않는다
  }
  window.location.reload();
  return true;
}
