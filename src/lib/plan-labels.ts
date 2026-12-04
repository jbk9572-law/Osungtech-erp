// 회사 이용 상태(요금제) 라벨 — 플랫폼 관리자 화면 3곳이 같은 사전을 각자 복붙해 갖고 있었다(감사에서 발견). 한 곳에서만 정한다.
export const PLAN_LABELS: Record<string, string> = {
  trial: "체험",
  active: "정상 이용",
  suspended: "이용 중지",
};
