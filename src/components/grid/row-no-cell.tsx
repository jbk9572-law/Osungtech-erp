import type { ReactNode } from "react";

// 표의 행 번호(No) 칸. 서버 컴포넌트 화면의 표(근태·권한관리 등)도 클라이언트 훅 없이 이 두 조각만 끼우면 같은 모양이 된다.
// 머리글에는 <RowNoHead />, 각 행의 첫 칸에는 <RowNoCell n={행번호(1부터)} />.
// 선택(체크박스)이 있는 표는 checkbox를 같이 넘긴다 — 한 칸에 [체크박스 번호]로 합친다.
export function RowNoHead({ checkbox }: { checkbox?: ReactNode }) {
  return (
    <th className="erp-col-no">
      {checkbox}
      <span className="erp-row-no">No</span>
    </th>
  );
}

export function RowNoCell({ n, checkbox }: { n: number; checkbox?: ReactNode }) {
  return (
    <td className="erp-col-no">
      {checkbox}
      <span className="erp-row-no">{n}</span>
    </td>
  );
}
