import { requireAdmin } from "@/lib/require-admin";
import { requirePlatformAdmin } from "@/lib/require-platform-admin";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader, FormSection } from "@/components/erp/page-header";
import { AccessWall } from "@/components/erp/access-wall";
import { BackupRestoreForm } from "@/components/backup-restore-form";
import { ServerRestoreForm } from "@/components/server-restore-form";
import { listServerBackupSnapshots, RESTORE_WORKFLOW_URL } from "@/lib/github-restore";
import { getServerEnv } from "@/lib/server-env";
import { PageGuide } from "@/components/erp/page-guide";
import { BACKUP_EXCLUDED_GROUPS, BACKUP_INCLUDED_LABELS } from "@/lib/backup-tables";

export default async function BackupSettingsPage() {
  const { isAdmin } = await requireAdmin();
  if (!isAdmin) {
    return <AccessWall title="환경설정 > 백업/복원" message="이 화면은 관리자만 볼 수 있습니다." backHref="/dashboard" />;
  }

  // "재해복구(서버에서 시점 복원)"는 DB 전체(모든 테넌트)를 되돌리는
  // 파괴적 작업이라, 테넌트 관리자(isAdmin)가 아니라 플랫폼 운영자만 볼 수
  // 있어야 한다 — 실제 실행 권한 체크는 actions.ts의 restoreFromServerSnapshot이
  // 한 번 더 한다(이 화면 숨김은 UX일 뿐, 진짜 방어선은 서버 액션 쪽).
  const { isPlatformAdmin } = await requirePlatformAdmin();
  const { snapshots, error: snapshotsError } = isPlatformAdmin
    ? await listServerBackupSnapshots()
    : { snapshots: [], error: null };
  const restoreConfigured = getServerEnv("GITHUB_RESTORE_TOKEN") != null;

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/dashboard" } }} />
      <ListPageHeader title="환경설정 > 백업/복원" />

      <div className="erp-u-mt-12">
      <FormSection tabLabel="백업하기">
          <p className="mb-3 text-xs erp-u-muted">
            아래 &ldquo;포함되는 것&rdquo;을 JSON 파일 하나로 내려받습니다. 이 파일은 아래 &ldquo;복원하기&rdquo;에 다시 업로드해 실수로 지운 데이터를
            되살리는 용도로 씁니다 — 잘 보관해두세요 (거래처 정보 등 민감한 내용이 포함되니 공유 금지).
          </p>
          <PageGuide tone="warning">
            <strong>이 파일은 업무 데이터 전체가 아닙니다.</strong> 아래 &ldquo;포함되지 않는 것&rdquo;은 이 파일에 없고 복원할 수도 없습니다.
            시스템 전체는 서버에서 매시간 따로 백업되며, 그 복구는 플랫폼 운영자에게 요청하세요.
          </PageGuide>
          <p className="erp-u-mb-12 erp-u-text-xs">
            <strong>포함되는 것</strong> — {BACKUP_INCLUDED_LABELS.join(" · ")}
          </p>
          <p className="erp-u-mb-12 erp-u-text-xs erp-u-muted">
            <strong>포함되지 않는 것</strong> — {BACKUP_EXCLUDED_GROUPS.map((g) => g.label).join(" · ")}
          </p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- 파일 다운로드 API 경로라 <Link>(페이지 이동)가 아니라 일반 링크여야 한다 */}
          <a href="/api/backup/export" download className="erp-btn erp-btn-primary">
            지금 백업 다운로드
          </a>
              </FormSection>
      </div>

      <FormSection tabLabel="복원하기">
          <PageGuide>
            <strong>안전한 복원입니다.</strong> 백업 파일 안의 데이터 중 지금 DB에 없는
            것만 다시 채워넣습니다 — 실수로 지운 거래처/매출/할일 등을 되살릴 때 쓰세요.
            백업 이후 새로 등록했거나 수정한 데이터는 절대 지워지거나 덮어써지지 않습니다.
          </PageGuide>
          <p className="mb-3 text-xs erp-u-muted">
            (DB 전체가 완전히 사라진 재해 상황처럼 백업 시점 그대로 통째로 되돌려야 한다면
            이 기능이 아니라{" "}
            <code className="erp-u-text-caption">docs/db-backup-restore.md</code>의 절차를 씁니다.)
          </p>
          <BackupRestoreForm />
              </FormSection>

      {isPlatformAdmin && (
        <FormSection tabLabel="재해복구 (서버에서 시점 복원)">
            <PageGuide tone="danger" className="font-semibold">
              ⚠ 위험한 복원입니다. 이 회사만이 아니라 이 서버에 있는 모든 회사의 DB
              전체를 선택한 시점 기준으로 지우고 통째로 되돌립니다 — 그 시점 이후
              등록/수정한 데이터는 전부 사라집니다. 되돌릴 수 없으니 정말 필요할 때만
              쓰세요. (그래서 일반 회사 관리자가 아니라 플랫폼 운영자에게만 보입니다.)
            </PageGuide>
            <PageGuide>
              매시간 GitHub Actions가 자동으로 떠두는 백업 시점 중 하나를 골라, 이 화면에서
              바로 서버(GitHub Actions)에 복원을 요청합니다. 실제 복원 작업은
              GitHub Actions에서 진행되며, 완료까지 몇 분 걸릴 수 있습니다 — 진행 상황은{" "}
              <a href={RESTORE_WORKFLOW_URL} target="_blank" rel="noopener noreferrer" className="underline">
                Actions 실행 목록
              </a>
              에서 확인하세요.
            </PageGuide>
            {!restoreConfigured ? (
              <p className="erp-grid-empty erp-u-mt-0">
                이 기능을 쓰려면 배포 환경에 <code className="erp-u-text-caption">GITHUB_RESTORE_TOKEN</code>
                환경변수(이 저장소 전용, Actions 쓰기 + Contents 읽기 권한의 GitHub
                fine-grained PAT)를 등록해야 합니다. 자세한 절차는{" "}
                <code className="erp-u-text-caption">docs/db-backup-restore.md</code> 참고.
              </p>
            ) : snapshotsError ? (
              <p className="erp-grid-empty erp-u-mt-0">
                백업 시점 목록을 불러오지 못했습니다: {snapshotsError}
              </p>
            ) : snapshots.length === 0 ? (
              <p className="erp-grid-empty erp-u-mt-0">
                아직 서버에 저장된 백업 시점이 없습니다.
              </p>
            ) : (
              <ServerRestoreForm snapshots={snapshots} />
            )}
                  </FormSection>
      )}
    </div>
  );
}
