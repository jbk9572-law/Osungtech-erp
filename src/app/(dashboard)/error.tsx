"use client";

import { reloadOnceForStaleDeploy } from "@/lib/stale-deploy";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reportClientError } from "@/lib/report-client-error";
import { StateView } from "@/components/erp/state-view";

// (dashboard) 레이아웃(타이틀바/트리메뉴) 아래 화면 하나가 렌더링 중
// 예외를 던지면 이 경계가 대신 뜬다 — 지금까지 앱 전체에 이런 에러
// 경계가 하나도 없어서, 재고실사처럼 조회량이 많은 화면에서 일시적인
// 오류(네트워크 순단, DB 응답 지연 등)가 나면 클라우드플레어/Next.js가
// 대신 내려주는 날것의 에러 화면만 보였다 — 거기엔 앱 안에서 재시도할
// 방법이 없어 브라우저 새로고침밖에 할 수 없었고, 클라우드플레어 요금제를
// 올려 CPU 시간 한도(1102의 원인)를 늘려도 이 종류의 오류는 CPU 한도와
// 무관해서 전혀 나아지지 않았다.
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    console.error(error);
    if (reloadOnceForStaleDeploy(error)) return; // 새 버전 배포 뒤의 옛 화면이면 한 번 새로고침
    reportClientError(error);
  }, [error]);

  // reset() 만으로는 서버 데이터를 다시 받지 않아 같은 오류가 반복됐다 — router.refresh()와 함께 불러 서버 화면까지 새로 그린다.
  const retry = () => {
    setTries((n) => n + 1);
    startTransition(() => {
      router.refresh();
      reset();
    });
  };
  // 메인 화면으로는 "전체 새로고침"으로 이동한다 — 화면 안에 남은 이전 회사 정보·캐시를 모두 버린다(회사 전환 직후 오류가 안 풀리던 문제).
  const goMain = () => window.location.assign("/dashboard");

  return (
    <StateView
      tone="danger"
      title="일시적인 오류로 화면을 불러오지 못했습니다."
      detail={
        error.message || error.digest ? (
          <>
            {error.message || "(메시지 없음)"}
            {error.digest && (
              <>
                <br />
                digest: {error.digest}
              </>
            )}
          </>
        ) : undefined
      }
      actions={
        <>
          <button type="button" onClick={retry} disabled={pending} className={`erp-btn ${tries >= 2 ? "" : "erp-btn-primary"}`}>
            {pending ? "다시 불러오는 중..." : "다시 시도"}
          </button>
          <button type="button" onClick={goMain} className={`erp-btn ${tries >= 2 ? "erp-btn-primary" : ""}`}>
            메인 화면으로
          </button>
        </>
      }
    >
      네트워크가 잠시 불안정했거나 데이터량이 많아 시간이 오래 걸렸을 수 있습니다. 아래 버튼으로 다시 시도해보세요.
      {tries >= 2 && <> 두 번 이상 같은 오류가 나면 [메인 화면으로]를 눌러 처음부터 다시 시작하세요(회사를 전환한 직후라면 특히 그렇습니다).</>} 같은 화면에서 반복되면 아래 내용과 함께 운영자에게 알려주세요.
    </StateView>
  );
}
