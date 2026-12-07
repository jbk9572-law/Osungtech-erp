"use client";

import { reloadOnceForStaleDeploy } from "@/lib/stale-deploy";
import { useEffect } from "react";
import { reportClientError } from "@/lib/report-client-error";
import Link from "next/link";

// (dashboard) 밖(로그인/회원가입/약관 등)에서 예외가 나면 여기가 대신
// 뜬다. erp-theme.css가 로드돼 있지 않은 경로에서도 동작해야 하므로
// 클래스 없이 인라인 스타일만 쓴다.
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
    if (reloadOnceForStaleDeploy(error)) return; // 새 버전 배포 뒤의 옛 화면이면 한 번 새로고침
    reportClientError(error);
  }, [error]);

  return (
    <div className="erp-u-flex erp-u-items-center erp-u-text-center erp-u-col erp-u-justify-center erp-u-p-24"
      style={{ minHeight: "100vh", fontFamily: "-apple-system, sans-serif" }}
    >
      <p className="erp-u-bold erp-u-text-xl erp-u-mb-8" style={{ color: "#182338" }}>
        일시적인 오류가 발생했습니다.
      </p>
      <p className="erp-u-text-md erp-u-mb-20" style={{ color: "#6b7280", maxWidth: 420 }}>
        잠시 후 다시 시도해주세요. 같은 문제가 반복되면 운영자에게 알려주세요.
      </p>
      <div className="erp-u-flex erp-u-gap-8">
        <button className="erp-u-semibold erp-u-pad-0-16 erp-u-text-md erp-u-border-none"
          type="button"
          onClick={() => reset()}
          style={{ height: 36, borderRadius: 4, background: "#132944", color: "#fff" }}
        >
          다시 시도
        </button>
        <Link
          href="/login"
          style={{
            height: 36,
            display: "inline-flex",
            alignItems: "center",
            padding: "0 16px",
            borderRadius: 4,
            border: "1px solid #e2e5eb",
            color: "#182338",
            fontSize: "var(--erp-font-md)",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          로그인 화면으로
        </Link>
      </div>
    </div>
  );
}
