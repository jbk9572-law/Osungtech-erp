import { PortalLinkBar } from "@/components/portal-link-bar";
import Link from "next/link";
import { GridBadge } from "@/components/grid/badge";
import { createClient } from "@/lib/supabase/server";
import { SubcontractorForm } from "@/components/subcontractor-form";
import { PortalAccountForm, PortalAccountDisableForm } from "@/components/portal-account-form";
import { PartyPaymentForm } from "@/components/party-payment-form";
import { PartyPaymentDeleteForm } from "@/components/party-payment-delete-form";
import { PageGuide } from "@/components/erp/page-guide";
import { formatNumber } from "@/lib/format-number";
import { formatKstDate, todayKstStr } from "@/lib/kst-date";
import { getSubcontractorBalance } from "@/lib/ar-ap";
import { canViewPartyBalance } from "@/lib/party-balance-access";
import { buildBackHref } from "@/lib/list-return";
import {
  updateSubcontractor,
  addSubcontractorPayment,
  deleteSubcontractorPayment,
} from "@/app/(dashboard)/subcontractors/actions";

export async function SubcontractorDetailPanel({
  id,
  selfHref,
}: {
  id: string;
  // 생산지시 상세를 눌렀다가 닫으면 하청업체 목록이 아니라 지금 이
  // 상세로 돌아와야 한다(사용자 지적). 없으면(선택) 교차 링크에 back을
  // 안 붙인다 — 기존 동작 그대로.
  selfHref?: string;
}) {
  const supabase = await createClient();

  const [{ data: subcontractor }, { data: portalAccounts }, { data: assignedSteps }, { data: custody }, balance, canViewBalance] =
    await Promise.all([
      supabase.from("subcontractors").select("*").eq("id", id).maybeSingle(),
      supabase
        .from("customer_portal_accounts")
        .select("id, username, disabled, created_at")
        .eq("subcontractor_id", id)
        .order("created_at", { ascending: false }),
      supabase
        .from("work_order_process_steps")
        .select("id, process_name, status, unit_cost, returned_quantity, work_orders(id, doc_no, quantity, products(name))")
        .eq("subcontractor_id", id)
        .order("sort_order"),
      supabase
        .from("subcontractor_inventory")
        .select("product_id, quantity, products(name, spec, unit)")
        .eq("subcontractor_id", id)
        .gt("quantity", 0)
        .order("updated_at", { ascending: false }),
      getSubcontractorBalance(supabase, id),
      canViewPartyBalance(supabase, "subcontractor"),
    ]);

  if (!subcontractor) {
    return <p className="p-3 text-xs erp-u-muted">업체를 찾을 수 없습니다.</p>;
  }

  return (
    <>
      <h1 className="mb-1 erp-h1">{subcontractor.name}</h1>
      <p className="mb-4 text-xs text-[var(--erp-text-muted)]">
        {subcontractor.contact_name ?? "담당자 미등록"} · {subcontractor.phone ?? "연락처 미등록"}
      </p>

      <div className="erp-detail erp-u-mt-0">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">업체 정보</span>
        </div>
        <div className="erp-detail-body">
          <SubcontractorForm action={updateSubcontractor} idFieldValue={subcontractor.id} initial={subcontractor} embedded />
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">업체 포털 계정</span>
        </div>
        <div className="erp-detail-body">
          <PageGuide>
            이 업체가 직접 로그인해 배정된 공정의 진행 상태(시작/완료/배송)를
            올릴 수 있는 포털 계정입니다. 거래처 포털과 같은 방식(아이디+
            비밀번호)으로 로그인하며, 내부 직원 계정과는 완전히 분리됩니다.
          </PageGuide>
          <PortalLinkBar audience="하청업체" />
          <PortalAccountForm targetId={subcontractor.id} kind="subcontractor" />
          {portalAccounts && portalAccounts.length > 0 && (
            <div className="erp-grid-wrap erp-u-mt-12">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>아이디</th>
                    <th className="erp-col-m">상태</th>
                    <th className="erp-col-l">발급일</th>
                    <th className="erp-col-m"  />
                  </tr>
                </thead>
                <tbody>
                  {portalAccounts.map((a) => (
                    <tr key={a.id}>
                      <td>{a.username}</td>
                      <td>
                        <GridBadge tone={a.disabled ? "muted" : "ok"}>
                          {a.disabled ? "비활성" : "사용중"}
                        </GridBadge>
                      </td>
                      <td>{formatKstDate(a.created_at)}</td>
                      <td>{!a.disabled && <PortalAccountDisableForm id={a.id} kind="subcontractor" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">배정된 공정</span>
        </div>
        <div className="erp-detail-body">
          {assignedSteps && assignedSteps.length > 0 ? (
            <div className="erp-grid-wrap">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th className="erp-col-m">지시번호</th>
                    <th>완제품</th>
                    <th>공정</th>
                    <th  className="num erp-col-m">단가</th>
                    <th  className="num erp-col-m">반품수량</th>
                    <th className="erp-col-m">상태</th>
                  </tr>
                </thead>
                <tbody>
                  {assignedSteps.map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.work_orders?.id ? (
                          <Link href={`/production/${s.work_orders.id}${selfHref ? `?back=${buildBackHref(selfHref)}` : ""}`}>
                            {s.work_orders.doc_no}
                          </Link>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td>{s.work_orders?.products?.name ?? "-"}</td>
                      <td>{s.process_name}</td>
                      <td className="num">{s.unit_cost != null ? `${formatNumber(Number(s.unit_cost))}원` : "-"}</td>
                      <td className="num">{Number(s.returned_quantity) > 0 ? formatNumber(Number(s.returned_quantity)) : "-"}</td>
                      <td>
                        <GridBadge tone={s.status === "returned" ? "danger" : "muted"}>
                          {STEP_STATUS_LABEL[s.status] ?? s.status}
                        </GridBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageGuide>
              아직 이 업체에 배정된 공정이 없습니다. 생산지시 상세에서 공정
              단계를 이 업체로 배정할 수 있습니다.
            </PageGuide>
          )}
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">외주 보유재고</span>
        </div>
        <div className="erp-detail-body">
          <PageGuide>
            첫 공정이 이 업체로 배정된 생산지시에서 &ldquo;외주
            자재출고&rdquo;로 보낸 자재 중, 아직 업체가 작업을
            완료(투입소비)하지 않은 수량입니다.
          </PageGuide>
          {custody && custody.length > 0 ? (
            <div className="erp-grid-wrap">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>품목</th>
                    <th  className="num erp-col-l">보유수량</th>
                  </tr>
                </thead>
                <tbody>
                  {custody.map((c) => (
                    <tr key={c.product_id}>
                      <td>
                        {c.products?.name ?? "-"}
                        {c.products?.spec && ` (${c.products.spec})`}
                      </td>
                      <td className="num">
                        {formatNumber(Number(c.quantity))} {c.products?.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-3 text-xs erp-u-muted">
              보유 중인 자재가 없습니다.
            </p>
          )}
        </div>
      </div>

      {/* 외주비 지급 현황을 부서별로 막아 둔 경우(/subcontractor-payables) 이 상세 패널이 같은 잔액을 보여 주면 제한이 무력화된다 — 거래처·공급처 상세 패널과 같은 권한으로 이 섹션을 감춘다. */}
      {canViewBalance && (
      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">외주비 정산</span>
        </div>
        <div className="erp-detail-body">
          <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm erp-u-muted">
            <span>가공비 누계: {formatNumber(balance.totalFees)}원</span>
            <span>지급 누계: {formatNumber(balance.totalPaid)}원</span>
            <span className="erp-u-bold" style={{ color: balance.balance > 0 ? "var(--erp-danger)" : "var(--erp-text)" }}>
              잔액: {formatNumber(balance.balance)}원
            </span>
          </div>

          {balance.unpaidSteps.length > 0 && (
            <div className="erp-u-mb-12">
              <p className="mb-1.5 text-xs erp-u-muted">
                미정산 공정 (오래된 순, 지급은 오래된 것부터 상계 처리)
              </p>
              <div className="erp-grid-wrap">
                <table className="erp-grid">
                  <thead>
                    <tr>
                      <th className="erp-col-m">일자</th>
                      <th>공정</th>
                      <th className="num">미정산액</th>
                    </tr>
                  </thead>
                  <tbody>
                    {balance.unpaidSteps.map((s) => (
                      <tr key={s.id}>
                        <td>{s.date.replaceAll("-", ".")}</td>
                        <td>
                          {s.docNo ? `${s.docNo} · ` : ""}
                          {s.processName}
                        </td>
                        <td className="num">{formatNumber(s.outstanding)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <PartyPaymentForm
            action={addSubcontractorPayment}
            partyIdField="subcontractor_id"
            partyId={subcontractor.id}
            today={todayKstStr()}
            label="지급"
          />

          {balance.payments.length > 0 && (
            <div className="erp-grid-wrap erp-u-mt-12">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th className="erp-col-m">일자</th>
                    <th className="num">금액</th>
                    <th className="erp-col-m">방법</th>
                    <th>적요</th>
                    <th className="erp-col-s"  />
                  </tr>
                </thead>
                <tbody>
                  {balance.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{p.paid_at.replaceAll("-", ".")}</td>
                      <td className="num">{formatNumber(Number(p.amount))}</td>
                      <td>{p.method ?? "-"}</td>
                      <td>{p.memo ?? "-"}</td>
                      <td>
                        <PartyPaymentDeleteForm
                          action={deleteSubcontractorPayment}
                          id={p.id}
                          partyIdField="subcontractor_id"
                          partyId={subcontractor.id}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      )}
    </>
  );
}

const STEP_STATUS_LABEL: Record<string, string> = {
  pending: "입고 대기",
  received: "입고완료",
  in_progress: "작업중",
  done: "완료",
  shipped: "출고완료",
  returned: "반품됨",
};
