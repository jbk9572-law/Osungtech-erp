#!/usr/bin/env node
// 서비스 키 클라이언트(createAdminClient)는 RLS(회사 격리)를 통째로 우회한다 — 쓰는 곳이 조용히 늘면 "다른 회사 데이터를 건드리는" 구멍이 생길 수 있다.
// 그래서 이 클라이언트를 가져다 쓰는 파일은 아래 목록에 이유와 함께 올라 있어야 하고, 목록에 없는 새 파일은 lint가 막는다(개발헌법 5번 보안위험성).
// 새 사용처를 추가하려면 먼저 아래를 직접 확인한 뒤 목록에 한 줄 추가한다:
//   ① 호출한 사람이 관리자/플랫폼 운영자/비밀(cron secret·token)로 확인되는가  ② 다룰 행의 회사가 "호출자의 회사"로 걸러지는가(RLS로 먼저 조회해 보거나 tenant_id 조건)
// 2026-12-02 감사: reviewed = 코드를 직접 읽고 ①②를 확인한 곳, internal = 다른 서버 코드(크론·액션)가 부르는 내부 함수라 호출부에서 확인해야 하는 곳.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ALLOW = {
  "src/app/(dashboard)/settings/users/actions.ts": "reviewed — 관리자만 + 대상 계정을 RLS로 먼저 조회해 같은 회사만",
  "src/app/(dashboard)/official-documents/actions.ts": "reviewed — 작성자/관리자 + 수신처를 문서 소속 조건으로 한정",
  "src/app/(dashboard)/official-documents/send-action.ts": "reviewed — 작성자 본인 + RLS로 읽은 수신처만",
  "src/app/(dashboard)/settings/backup/actions.ts": "reviewed — 관리자만, 업로드 행의 tenant_id/is_demo는 호출자 값으로 덮어씀, 기존 행은 건드리지 않음(ignoreDuplicates)",
  "src/app/api/backup/export/route.ts": "reviewed — 관리자만 + tenant_id/is_demo 필터",
  "src/app/(dashboard)/settings/sandbox/actions.ts": "reviewed — 관리자 + 샌드박스 회사만(DB 함수가 확인한 뒤에만 도달)",
  "src/app/api/calendar/feed/route.ts": "reviewed — 추측 불가 토큰(UUID)으로 그 토큰 회사의 달력만",
  "src/app/login/actions.ts": "reviewed — 로그인 전 계정 조회(anon 직접 호출 차단용), 시도 횟수 제한 있음",
  "src/app/signup/actions.ts": "reviewed — 공개 가입: 허니팟·일회용 메일 차단·IP 횟수 제한·Turnstile",
  "src/app/platform-admin/actions.ts": "reviewed — 모든 액션이 requirePlatformAdmin 확인(enterTenant은 확인하는 startTenantImpersonation에 위임)",
  "src/components/tenant-detail-panel.tsx": "reviewed — 플랫폼 운영자 확인 후에만",
  "src/app/portal/(app)/new/actions.ts": "reviewed — 포털 계정의 RPC로 만든 주문의 알림용 읽기",
  "src/app/portal/(app)/assignments/actions.ts": "reviewed — RPC 결과의 회사로만 시스템 메시지",
  "src/lib/portal-account-actions.ts": "reviewed — 관리자만 + 대상(거래처/업체)을 RLS로 먼저 조회",
  "src/app/portal/login/actions.ts": "internal — 포털 로그인(계정 조회)",
  "src/lib/mail/sync-all.ts": "internal — CRON_SECRET 인증 크론에서만 호출",
  "src/lib/notify.ts": "internal — 서버 코드가 알림 대상 회사를 지정해 호출",
  "src/lib/messenger-all-channel.ts": "internal — 타입만 가져옴",
  "src/lib/server-error-log.ts": "internal — 오류 기록(플랫폼 운영자 알림)",
  "src/lib/messenger-system-alerts.ts": "internal — CRON_SECRET 인증 크론에서만 호출",
  "src/lib/data-check-cron.ts": "internal — CRON_SECRET 인증 크론에서만 호출",
};

// 허용되는 dangerouslySetInnerHTML 사용 파일 — 외부 HTML은 반드시 sanitizeRichText(RichTextView)를 거치거나 QR 생성 라이브러리의 출력만 넣는다.
const HTML_ALLOW = {
  "src/components/erp/rich-text-view.tsx": "sanitizeRichText 적용",
  "src/components/qr-label-card.tsx": "QR 라이브러리가 만든 SVG만",
};

const ROOT = process.cwd();
const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "node_modules" || n.startsWith(".")) return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) && !/\.test\.(ts|tsx)$/.test(n) ? [p] : [];
  });

const problems = [];
const seenAdmin = new Set();
for (const f of walk(join(ROOT, "src"))) {
  const rel = relative(ROOT, f).split("\\").join("/");
  if (rel.startsWith("src/lib/dev-seed/") || rel === "src/lib/supabase/admin.ts") continue;
  const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  if (/createAdminClient/.test(code)) {
    seenAdmin.add(rel);
    if (!ALLOW[rel]) problems.push(`${rel}: createAdminClient를 쓰는 새 파일입니다 — 호출자 권한·회사 격리를 확인한 뒤 scripts/check-admin-client-usage.mjs 의 ALLOW 에 이유와 함께 추가하세요`);
  }
  if (/dangerouslySetInnerHTML/.test(code) && !HTML_ALLOW[rel]) {
    problems.push(`${rel}: dangerouslySetInnerHTML를 쓰는 새 파일입니다 — 외부 HTML은 RichTextView(sanitizeRichText)를 쓰고, 정말 필요하면 HTML_ALLOW 에 이유와 함께 추가하세요`);
  }
}
for (const rel of Object.keys(ALLOW)) if (!seenAdmin.has(rel)) problems.push(`${rel}: ALLOW 목록에 있는데 더 이상 createAdminClient를 쓰지 않습니다 — 목록에서 빼세요`);

if (problems.length) {
  console.error("서비스 키·HTML 삽입 사용처 검사 실패:\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log(`서비스 키·HTML 삽입 검사 통과 (서비스 키 사용 파일 ${seenAdmin.size}개 모두 목록에 있음)`);
