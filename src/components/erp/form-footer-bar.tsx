import type { ReactNode } from "react";

/**
 * 폼 맨 아래 "요약 + 버튼" 바 — 모달·화면의 하단 바는 이 부품(또는 전표 틀의 DocSubmitBar) 하나로만 그린다.
 * 위치(스크롤해도 맨 아래에 남음)·가장자리 맞춤·배경은 erp-theme.css 의 .erp-footerbar 한 곳이 정하므로,
 * 폼마다 .erp-form-actions 를 직접 쓰거나 sticky 를 따로 만들지 않는다(scripts/check-form-footer.mjs 가 막는다).
 * 버튼은 <form> 안에 그대로 두어야 제출·F7·useActionState 가 그대로 동작한다.
 */
export function FormFooterBar({ summary, children }: { /** 왼쪽 요약(건수·단축키 안내 등) */ summary?: ReactNode; /** 오른쪽 버튼·결과 메시지 */ children: ReactNode }) {
  return (
    <div className="erp-footerbar">
      {summary && <div className="erp-footerbar-summary">{summary}</div>}
      <div className="erp-footerbar-actions">{children}</div>
    </div>
  );
}
