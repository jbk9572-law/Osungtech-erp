import { selectInChunks } from "@/lib/fetch-all-rows";
import Link from "next/link";
import { GridBadge } from "@/components/grid/badge";
import { requirePlatformAdmin } from "@/lib/require-platform-admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { TenantStockPolicyForm } from "@/components/tenant-stock-policy-form";
import { EditCompanyForm } from "@/components/edit-company-form";
import { TenantStatusControls } from "@/components/tenant-status-controls";
import { TenantPointsPanel } from "@/components/tenant-points-panel";
import { ResetTenantUserPasswordForm } from "@/components/reset-tenant-user-password-form";
import { TenantQuotaPanel } from "@/components/tenant-quota-panel";
import { TenantAddonPanel } from "@/components/tenant-addon-panel";
import { DeleteTenantForm } from "@/components/delete-tenant-form";
import { EnterTenantButton } from "@/components/enter-tenant-button";
import { DetailPageHeader, FormSection } from "@/components/erp/page-header";
import { currentKstYearMonth, formatKstDate, isoDaysAgo } from "@/lib/kst-date";

const ROLE_LABELS: Record<string, string> = { admin: "관리자", manager: "매니저", staff: "직원" };

// 고객사 목록(platform-admin/page.tsx)의 분할뷰 오른쪽 칸과, 직접 링크로
// 들어오는 /platform-admin/[tenantId] 둘 다 같은 상세 내용을 보여준다 —
// 예전엔 [tenantId]/page.tsx 하나에만 이 5개 섹션이 있었는데, 목록을
// 분할뷰(공지사항과 같은 .erp-split3-shell)로 바꾸면서 두 군데에서 같은
// 마크업이 필요해졌다. 그대로 복붙하지 않고 이 컴포넌트로 뽑아 하나만
// 유지한다(개발헌법 3번 — 두 번째로 똑같이 쓰려는 순간 공용화).
export async function TenantDetailPanel({ tenantId, closeHref }: { tenantId: string; closeHref?: string }) {
  // 이 화면 전체가 회사(테넌트)를 넘나드는 조회/수정이라 RLS로는 표현할
  // 수 없다 — 대신 상위 platform-admin/layout.tsx에서 이미 플랫폼 운영자
  // 권한을 확인했으므로, 여기서는 service_role 클라이언트로 직접
  // 조회한다(플랫폼 관리자 화면 전용 패턴).
  // 레이아웃 가드와 병렬로 렌더링되므로, service_role을 쓰기 전에 여기서도 한 번 더 확인한다.
  const { isPlatformAdmin } = await requirePlatformAdmin();
  if (!isPlatformAdmin) return null;
  const admin = createAdminClient();

  const [{ data: tenant }, { data: plans }, { data: pointTransactions }, { data: members }] = await Promise.all([
    admin
      .from("tenants")
      .select(
        "id, name, slug, created_at, disabled_at, plan, plan_key, plan_started_at, plan_expires_at, points_balance, db_quota_bytes, file_quota_bytes, vendor_limit, monthly_email_quota, monthly_fax_quota, monthly_tax_invoice_quota, monthly_alimtalk_quota, custom_domain_mail, is_platform_operator, is_sandbox, stock_timeline_policy, allow_negative_stock",
      )
      .eq("id", tenantId)
      .maybeSingle(),
    admin
      .from("platform_plans")
      .select("plan_key, name")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .limit(200),
    admin
      .from("point_transactions")
      .select("id, delta, action_type, reason, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(50),
    admin.from("tenant_members").select("user_id").eq("tenant_id", tenantId).limit(1000),
  ]);

  // 애드온 카탈로그(부착 가능한 상품 목록)와 이 테넌트가 이미 부착한
  // 애드온 목록 — TenantAddonPanel의 "카탈로그에서 부착" 섹션에 넘긴다.
  const [{ data: addonCatalog }, { data: addonSubscriptions }] = await Promise.all([
    admin
      .from("add_on_products")
      .select("id, key, name, kind, capacity, monthly_price")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .limit(200),
    admin
      .from("tenant_addon_subscriptions")
      .select("add_on_product_id, quantity, add_on_products(key, name, kind, capacity, monthly_price)")
      .eq("tenant_id", tenantId)
      .limit(200),
  ]);

  if (!tenant) {
    return <p className="erp-grid-empty">회사를 찾을 수 없습니다.</p>;
  }

  const userIds = (members ?? []).map((m) => m.user_id);

  const { data: users } = userIds.length
    ? await selectInChunks(userIds, (idChunk) => admin.from("profiles").select("id, username, full_name, role, is_demo").in("id", idChunk))
    : { data: [] };

  // 회사별 사용 현황 — 실제 업무 데이터 내용은 안 보여주고(플랫폼 운영자가
  // 볼 필요 없는 개인정보/영업정보), 활동 규모를 가늠할 개수만 센다.
  const [
    { count: salesCount },
    { count: purchasesCount },
    { count: customersCount },
    { data: usage },
    { count: vendorCount },
    { data: monthlyUsage },
    { count: stockWarnCount },
  ] = await Promise.all([
    admin.from("sales_orders").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId),
    admin.from("purchase_orders").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId),
    admin.from("customers").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId),
    admin.from("tenant_usage").select("db_bytes_used, file_bytes_used").eq("tenant_id", tenantId).maybeSingle(),
    admin.from("subcontractors").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId),
    admin
      .from("tenant_monthly_usage")
      .select("email_sent_count, fax_sent_count, invoice_issued_count, alimtalk_sent_count")
      .eq("tenant_id", tenantId)
      .eq("year_month", currentKstYearMonth())
      .maybeSingle(),
    admin
      .from("stock_timeline_events")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .gte("created_at", isoDaysAgo(30)),
  ]);

  return (
    <div>
      <DetailPageHeader
        title={tenant.name}
        actions={
          <>
            <EnterTenantButton tenantId={tenant.id} />
            {closeHref && (
              <Link href={closeHref} className="erp-btn">
                목록으로
              </Link>
            )}
          </>
        }
      />

      <div className="erp-kpi-row erp-u-mb-s5">
        <div className="erp-home-panel erp-kpi-card">
          <div className="erp-kpi-label">매출 건수</div>
          <div className="erp-kpi-value">{salesCount ?? 0}</div>
        </div>
        <div className="erp-home-panel erp-kpi-card">
          <div className="erp-kpi-label">매입 건수</div>
          <div className="erp-kpi-value">{purchasesCount ?? 0}</div>
        </div>
        <div className="erp-home-panel erp-kpi-card">
          <div className="erp-kpi-label">거래처 수</div>
          <div className="erp-kpi-value">{customersCount ?? 0}</div>
        </div>
        <div className="erp-home-panel erp-kpi-card">
          <div className="erp-kpi-label">계정 수 / 가입일</div>
          <div className="erp-kpi-value">{userIds.length}명</div>
          <div className="erp-u-muted erp-u-text-xs erp-u-mt-2">
            {formatKstDate(tenant.created_at)}
          </div>
        </div>
      </div>

      <div className="erp-detail erp-u-mt-0 erp-u-mb-s5">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">회사 정보</span>
        </div>
        <div className="erp-detail-body">
          <EditCompanyForm tenantId={tenant.id} name={tenant.name} slug={tenant.slug} />
        </div>
      </div>

      <div className="erp-detail erp-u-mt-0 erp-u-mb-s5">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">이용 상태</span>
        </div>
        <div className="erp-detail-body">
          <TenantStatusControls
            tenantId={tenant.id}
            disabled={tenant.disabled_at !== null}
            plan={tenant.plan}
            planKey={tenant.plan_key}
            plans={plans ?? []}
            planStartedAt={tenant.plan_started_at}
            planExpiresAt={tenant.plan_expires_at}
            isSandbox={tenant.is_sandbox}
          />
        </div>
      </div>

      <FormSection tabLabel="재고 시간축 검사">
        <TenantStockPolicyForm
          tenantId={tenant.id}
          policy={tenant.stock_timeline_policy}
          warnCount30d={stockWarnCount ?? 0}
          allowNegative={tenant.allow_negative_stock}
        />
      </FormSection>

      <div className="erp-detail erp-u-mt-0 erp-u-mb-s5">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">포인트</span>
        </div>
        <div className="erp-detail-body">
          <TenantPointsPanel tenantId={tenant.id} balance={tenant.points_balance} transactions={pointTransactions ?? []} />
        </div>
      </div>

      <div className="erp-detail erp-u-mt-0 erp-u-mb-s5">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">저장 공간 쿼터</span>
        </div>
        <div className="erp-detail-body">
          <TenantQuotaPanel
            tenantId={tenant.id}
            dbQuotaBytes={tenant.db_quota_bytes}
            fileQuotaBytes={tenant.file_quota_bytes}
            dbBytesUsed={usage?.db_bytes_used ?? 0}
            fileBytesUsed={usage?.file_bytes_used ?? 0}
          />
        </div>
      </div>

      <div className="erp-detail erp-u-mt-0 erp-u-mb-s5">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">애드온</span>
        </div>
        <div className="erp-detail-body">
          <TenantAddonPanel
            tenantId={tenant.id}
            vendorLimit={tenant.vendor_limit}
            vendorCount={vendorCount ?? 0}
            monthlyEmailQuota={tenant.monthly_email_quota}
            emailSentThisMonth={monthlyUsage?.email_sent_count ?? 0}
            monthlyFaxQuota={tenant.monthly_fax_quota}
            faxSentThisMonth={monthlyUsage?.fax_sent_count ?? 0}
            monthlyInvoiceQuota={tenant.monthly_tax_invoice_quota}
            invoiceIssuedThisMonth={monthlyUsage?.invoice_issued_count ?? 0}
            monthlyAlimtalkQuota={tenant.monthly_alimtalk_quota}
            alimtalkSentThisMonth={monthlyUsage?.alimtalk_sent_count ?? 0}
            customDomainMail={tenant.custom_domain_mail}
            addonCatalog={addonCatalog ?? []}
            addonSubscriptions={(addonSubscriptions ?? [])
              .filter((s) => s.add_on_products)
              .map((s) => ({
                addOnProductId: s.add_on_product_id,
                quantity: s.quantity,
                key: s.add_on_products!.key,
                name: s.add_on_products!.name,
                kind: s.add_on_products!.kind,
                capacity: s.add_on_products!.capacity,
                monthlyPrice: s.add_on_products!.monthly_price,
              }))}
          />
        </div>
      </div>

      <div className="erp-detail erp-u-mt-0">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">소속 계정 ({(users ?? []).length})</span>
        </div>
        <div className="erp-detail-body">
          <p className="erp-u-muted erp-u-mb-s4">
            체험·시연용 데모 계정은 이 회사 안에 따로 만들지 않고, 샌드박스 회사(설정 &gt; 샌드박스)에서 진행합니다.
          </p>
          {!users?.length ? (
            <p className="erp-grid-empty">소속 계정이 없습니다.</p>
          ) : (
            <div className="erp-card-feed erp-card-feed-compact">
              {users.map((u) => (
                <div className="erp-u-flex erp-u-items-center erp-u-justify-between erp-u-gap-s5 erp-u-bg-panel erp-u-flex-none erp-u-border-comm-border erp-u-radius-comm-row erp-u-shadow-comm-row"
                  key={u.id}
                  style={{ padding: "11px 16px" }}
                >
                  <div className="erp-u-minw-0">
                    <div className="erp-u-semibold erp-u-text erp-u-text-md">
                      {u.full_name}
                      {u.is_demo && (
                        <span className="erp-u-ml-s2">
                          <GridBadge tone="warn">데모</GridBadge>
                        </span>
                      )}
                      <span className="erp-u-ml-s2">
                        <GridBadge tone="muted">{ROLE_LABELS[u.role] ?? u.role}</GridBadge>
                      </span>
                    </div>
                    <div className="erp-u-muted erp-u-text-sm erp-u-mt-3">{u.username}</div>
                  </div>
                  <ResetTenantUserPasswordForm tenantId={tenant.id} userId={u.id} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {!tenant.is_platform_operator && (
        <div className="erp-detail erp-u-mt-0">
          <div className="erp-detail-tabs">
            <span className="erp-detail-tab active">위험 구역</span>
          </div>
          <div className="erp-detail-body">
            <DeleteTenantForm tenantId={tenant.id} tenantName={tenant.name} />
          </div>
        </div>
      )}
    </div>
  );
}
