import { isValidBearer } from "@/lib/verify-bearer";
import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/server-env";
import { runDataChecksForAllTenants } from "@/lib/data-check-cron";

// GitHub Actions 스케줄(.github/workflows/data-check.yml)이 매일 새벽 호출하는 크론 엔드포인트 — messenger-alerts와 같은 방식(CRON_SECRET 인증).
// 회사마다 데이터 점검(읽기 전용)을 돌려 이력에 남기고, 문제가 새로 생겼을 때만 메신저로 알린다.
export async function POST(request: Request) {
  const secret = getServerEnv("CRON_SECRET");
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET이 설정되지 않았습니다." }, { status: 500 });
  }
  if (!isValidBearer(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runDataChecksForAllTenants());
  } catch (err) {
    console.error("데이터 점검 크론 실패:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
