import { createClient } from "@/lib/supabase/server";
import { getCurrentActor } from "@/lib/current-actor";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { AccessWall } from "@/components/erp/access-wall";
import { FeatureToggle } from "@/components/feature-toggle";
import { toggleDepartmentPageAccess } from "@/app/(dashboard)/settings/page-access/actions";
import { RESTRICTABLE_PAGES } from "@/lib/department-page-access";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { stickyHeaderStyle, stickyCellStyle } from "@/lib/grid-sticky";

const PAGE_LABEL_WIDTH = 220;
const thSticky = stickyHeaderStyle(0, PAGE_LABEL_WIDTH, { borderRight: "1px solid var(--erp-border)" });
const tdSticky = stickyCellStyle(0, PAGE_LABEL_WIDTH, { borderRight: "1px solid var(--erp-border)" });

export default async function PageAccessSettingsPage() {
  const supabase = await createClient();
  const { isAdmin } = await getCurrentActor(supabase);

  if (!isAdmin) {
    return <AccessWall title="환경설정 > 화면별 부서 접근 권한" message="이 화면은 관리자만 볼 수 있습니다." backHref="/dashboard" />;
  }

  const [departments, accessRows] = await Promise.all([
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from("departments").select("id, name").order("sort_order", { ascending: true }).range(from, to),
    ),
    supabase.from("department_page_access").select("page_key, department_id").then((r) => r.data ?? []),
  ]);

  const allowedDeptIds = new Map<string, Set<string>>();
  for (const row of accessRows ?? []) {
    if (!allowedDeptIds.has(row.page_key)) allowedDeptIds.set(row.page_key, new Set());
    allowedDeptIds.get(row.page_key)!.add(row.department_id);
  }

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/dashboard" } }} />
      <ListPageHeader title="환경설정 > 화면별 부서 접근 권한" />

      <PageGuide>
        금액이 보이는 민감한 정보를 특정 부서만 볼 수 있게 제한합니다. [잔액·연체 정보 보기]는 출고처·공급처 목록의
        잔액·연체 열, 요약, 필터, 엑셀 금액을 가립니다(권한이 없으면 서버가 금액을 보내지도 않습니다). 한 줄에 체크된
        부서가 하나도 없으면(기본값) 전체 공개입니다 — 특정 부서만 보이게 하려면 그 부서를 체크하세요. 관리자는 이
        설정과 무관하게 항상 모든 것을 볼 수 있습니다.
      </PageGuide>

      {!departments?.length ? (
        <p className="erp-grid-empty erp-u-mt-24">
          먼저 환경설정 &gt; 조직도 관리에서 부서를 등록하세요.
        </p>
      ) : (
        <div className="erp-grid-wrap has-card-view">
          <table className="erp-grid">
            <thead>
              <tr>
                <th style={thSticky}>화면</th>
                {departments.map((d) => (
                  <th key={d.id}>{d.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {RESTRICTABLE_PAGES.map((page) => {
                const allowed = allowedDeptIds.get(page.pageKey);
                return (
                  <tr key={page.pageKey}>
                    <td style={tdSticky}>{page.label}</td>
                    {departments.map((d) => (
                      <td key={d.id}>
                        <FeatureToggle
                          featureKey={`${page.pageKey}::${d.id}`}
                          label={`${page.label} - ${d.name}`}
                          enabled={allowed?.has(d.id) ?? false}
                          action={toggleDepartmentPageAccess}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {departments?.length > 0 && (
        <div className="erp-row-card-list">
          {RESTRICTABLE_PAGES.map((page) => {
            const allowed = allowedDeptIds.get(page.pageKey);
            return (
              <div className="erp-row-card" key={page.pageKey}>
                <div className="erp-row-card-head">
                  <span className="erp-row-card-partner">{page.label}</span>
                </div>
                <div className="erp-u-flex erp-u-col erp-u-gap-4">
                  {departments.map((d) => (
                    <div className="erp-u-flex erp-u-items-center erp-u-justify-between" key={d.id}>
                      <span className="erp-u-muted erp-u-text-sm">{d.name}</span>
                      <FeatureToggle
                        featureKey={`${page.pageKey}::${d.id}`}
                        label={`${page.label} - ${d.name}`}
                        enabled={allowed?.has(d.id) ?? false}
                        action={toggleDepartmentPageAccess}
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
