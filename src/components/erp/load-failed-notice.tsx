import { PageGuide } from "@/components/erp/page-guide";

// 목록·화면 데이터를 불러오지 못했을 때의 안내 — 화면마다 빨간 글자 한 줄(<p className="erp-u-danger">)을 따로 만들지 않고 이 부품 하나만 쓴다(check-load-failed-notice).
// 위험 톤 안내 박스(PageGuide)라 모던 틀의 "경고·위험은 박스로" 규칙과 정렬·간격이 같다. detail 은 서버가 돌려준 실제 오류 문구(원인 파악용).
export function LoadFailedNotice({ what = "목록", detail }: { what?: string; detail?: string | null }) {
  return (
    <PageGuide tone="danger">
      {what}을(를) 불러오지 못했습니다{detail ? `: ${detail}` : ""}. 잠시 뒤 다시 열어 주세요.
    </PageGuide>
  );
}
