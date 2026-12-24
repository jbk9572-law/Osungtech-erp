import { PortalLinkBar } from "@/components/portal-link-bar";
import { notFound } from "next/navigation";
import { GridBadge } from "@/components/grid/badge";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CustomerPriceForm } from "@/components/customer-price-form";
import { PriceScheduleForm } from "@/components/price-schedule-form";
import { PriceScheduleRow } from "@/components/price-schedule-row";
import { loadScheduleReasons } from "@/lib/party-price-history";
import { PriceHistoryPopover } from "@/components/price-history-popover";
import { PartnerForm } from "@/components/partner-form";
import { PartyPaymentForm } from "@/components/party-payment-form";
import { PartyPaymentDeleteForm } from "@/components/party-payment-delete-form";
import { DeleteButton } from "@/components/delete-button";
import { ClickableRow } from "@/components/clickable-row";
import { AgingBadge } from "@/components/aging-badge";
import {
  updateCustomer,
  addCustomerPayment,
  deleteCustomerPayment,
  updateCustomerProductPriceNotes,
  schedulePriceChange,
  updatePriceSchedule,
  cancelPriceSchedule,
} from "@/app/(dashboard)/customers/actions";
import { PartyProductNoteForm } from "@/components/party-product-note-form";
import { PortalAccountForm, PortalAccountDisableForm } from "@/components/portal-account-form";
import { PageGuide } from "@/components/erp/page-guide";
import { applyDuePriceSchedules } from "@/lib/price-schedule";
import { getCustomerBalance } from "@/lib/ar-ap";
import { canViewPage } from "@/lib/department-page-access";
import { getCurrentActor } from "@/lib/current-actor";
import { PartyPriceEditButton } from "@/components/party-price-edit-button";
import { formatKstDate, todayKstStr } from "@/lib/kst-date";
import { formatNumOrDash } from "@/lib/format-num-or-dash";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { SalesActivityForm } from "@/components/sales-activity-form";
import { deleteActivity } from "@/app/(dashboard)/sales-activities/actions";
import { formatNumber } from "@/lib/format-number";

// 거래처관리 화면(customers/page.tsx)의 좌측 목록에서 행을 선택했을 때
// 우측 패널에 이 컴포넌트를 그대로 렌더링한다. 모달/직접 URL 접근
// (customers/[id]/page.tsx)도 같은 컴포넌트를 쓴다 — 상세 내용은 한
// 군데(여기)에만 있고, 어느 경로로 열렸는지에 따라 감싸는 틀만 다르다.
export async function CustomerDetailPanel({ id }: { id: string }) {
  const supabase = await createClient();
  const { isManagerOrAdmin: canEditPrice } = await getCurrentActor(supabase);

  // 이 거래처 화면을 열 때마다, 오늘 이미 도래한 단가 예약을 먼저 반영한다
  // (별도 크론 없이 "그 날짜가 된 뒤 누군가 화면을 열면 그때 적용"되는 방식).
  await applyDuePriceSchedules(supabase, id);

  const [
    { data: customer },
    { data: prices },
    products,
    { data: schedules },
    balance,
    { data: activities },
    { data: portalAccounts },
    canViewReceivables,
  ] =
    await Promise.all([
      supabase.from("customers").select("*").eq("id", id).maybeSingle(),
      supabase
        .from("customer_product_prices")
        .select("*, products(sku, name, unit, spec)")
        .eq("customer_id", id)
        .order("updated_at", { ascending: false }),
      fetchAllRows<{ id: string; sku: string; name: string; spec: string | null }>((from, to) =>
        supabase.from("products").select("id, sku, name, spec").order("name").range(from, to),
      ),
      supabase
        .from("price_change_schedules")
        .select("id, product_id, new_unit_price, effective_date, products(sku, name, spec)")
        .eq("customer_id", id)
        .is("applied_at", null)
        .order("effective_date", { ascending: true }),
      getCustomerBalance(supabase, id),
      supabase
        .from("sales_activities")
        .select("id, activity_type, subject, content, activity_date, next_action_date, next_action_memo")
        .eq("customer_id", id)
        .order("activity_date", { ascending: false }),
      supabase
        .from("customer_portal_accounts")
        .select("id, username, disabled, created_at")
        .eq("customer_id", id)
        .order("created_at", { ascending: false }),
      // /receivables 화면을 부서별로 막아도, 이 상세패널에서 똑같은 거래처별
      // 미수금 누계/미결제 전표를 그대로 보여주면 그 제한이 무력화된다 —
      // 같은 page_key로 요약 섹션만 따로 게이팅한다(전체 패널을 막으면
      // 출고처 정보 수정 등 무관한 기능까지 같이 막혀버려서, 섹션 단위로만).
      // 나머지 쿼리와 무관해서 전엔 Promise.all 밖에 따로 await 돼 있었다.
      canViewPage(supabase, "/receivables"),
    ]);

  if (!customer) {
    notFound();
  }

  // 예약 목록 줄마다 "왜 바꾸는지"(사유)를 같이 보여 준다.
  const reasons = await loadScheduleReasons(supabase, (schedules ?? []).map((s) => s.id));

  // 단가 예약 목록에 "기존가 → 변경가 (차액)"을 보여주려면 상품별 현재
  // 판매단가가 필요하다. customer_product_prices는 거래처+상품당 최신
  // 단가 하나만 남기는 구조라 이 맵으로 바로 조회할 수 있다.
  const currentPriceByProduct: Record<string, number> = {};
  for (const price of prices ?? []) {
    if (price.product_id) currentPriceByProduct[price.product_id] = Number(price.unit_price);
  }

  return (
    <>
      <h1 className="mb-1 erp-h1">{customer.name}</h1>
      <p className="mb-4 text-xs text-[var(--erp-text-muted)]">
        {customer.business_number ?? "사업자번호 미등록"} · {customer.contact_name ?? "담당자 미등록"}
      </p>

      <div className="erp-detail erp-u-mt-0">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">출고처 정보 수정</span>
        </div>
        <div className="erp-detail-body">
          <PartnerForm
            action={updateCustomer}
            idFieldValue={customer.id}
            initial={customer}
            showDocumentType
            submitLabel="저장"
          />
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">영업활동</span>
        </div>
        <div className="erp-detail-body">
          <SalesActivityForm today={todayKstStr()} fixedCustomerId={customer.id} />

          {activities && activities.length > 0 && (
            <div className="erp-grid-wrap erp-u-mt-16">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th className="erp-col-m">일자</th>
                    <th className="erp-col-xs">유형</th>
                    <th>제목</th>
                    <th className="erp-col-xl">다음 팔로우업</th>
                    <th className="erp-col-xs"  />
                  </tr>
                </thead>
                <tbody>
                  {activities.map((a) => (
                    <tr key={a.id}>
                      <td>{a.activity_date.replaceAll("-", ".")}</td>
                      <td>{a.activity_type}</td>
                      <td>
                        {a.subject}
                        {a.content && (
                          <span className="block text-xs erp-u-muted">
                            {a.content}
                          </span>
                        )}
                      </td>
                      <td>{a.next_action_date ? a.next_action_date.replaceAll("-", ".") : "-"}</td>
                      <td>
                        <DeleteButton action={deleteActivity} id={a.id} confirmMessage="이 활동 기록을 삭제하시겠습니까?" label="삭제" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {canViewReceivables && (
      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">미수금 현황</span>
        </div>
        <div className="erp-detail-body">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm erp-u-muted">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>매출 누계: {formatNumber(balance.totalSales)}원</span>
              <span>수금 누계: {formatNumber(balance.totalPaid)}원</span>
              <span className="erp-u-bold" style={{ color: balance.balance > 0 ? "var(--erp-danger)" : "var(--erp-text)" }}>
                잔액: {formatNumber(balance.balance)}원
              </span>
            </div>
            <Link
              href={`/reports/monthly/company?company=${encodeURIComponent(`c:${customer.id}`)}`}
              className="text-xs underline"
              style={{ color: "var(--erp-text)" }}
            >
              전체거래내역 보기 →
            </Link>
          </div>

          {balance.unpaidOrders.length > 0 && (
            <div className="erp-u-mb-12">
              <p className="mb-1.5 text-xs erp-u-muted">
                미결제 전표 (오래된 순, 수금은 오래된 전표부터 상계 처리)
              </p>
              <div className="erp-grid-wrap">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th className="erp-col-m">일자</th>
                    <th className="erp-col-m">전표번호</th>
                    <th className="num erp-col-xl">
                      전표 금액
                    </th>
                    <th className="num erp-col-xl">
                      미수 잔액
                    </th>
                    <th className="erp-col-l">경과</th>
                  </tr>
                </thead>
                <tbody>
                  {balance.unpaidOrders.map((o) => (
                    <ClickableRow key={o.id} href={`/sales/${o.id}`}>
                      <td>{o.date.replaceAll("-", ".")}</td>
                      <td>{o.docNo}</td>
                      <td className="num">{formatNumber(o.total)}</td>
                      <td className="num erp-u-danger erp-u-bold">
                        {formatNumber(o.outstanding)}
                      </td>
                      <td>
                        <AgingBadge days={o.daysOverdue} />
                      </td>
                    </ClickableRow>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          <PartyPaymentForm
            action={addCustomerPayment}
            partyIdField="customer_id"
            partyId={customer.id}
            today={todayKstStr()}
            label="수금"
          />

          {balance.payments.length > 0 && (
            <div className="erp-grid-wrap erp-u-mt-12">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th className="erp-col-m">일자</th>
                    <th className="num erp-col-xl">
                      금액
                    </th>
                    <th className="erp-col-m">방법</th>
                    <th>메모</th>
                    <th className="erp-col-xs"  />
                  </tr>
                </thead>
                <tbody>
                  {balance.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{p.paid_at.replaceAll("-", ".")}</td>
                      <td className="num">{formatNumber(Number(p.amount))}</td>
                      <td>{p.method ?? "-"}</td>
                      <td className="erp-u-muted">{p.memo ?? "-"}</td>
                      <td>
                        <PartyPaymentDeleteForm
                          action={deleteCustomerPayment}
                          id={p.id}
                          partyIdField="customer_id"
                          partyId={customer.id}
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

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">판매단가 등록/수정</span>
        </div>
        <div className="erp-detail-body">
          {canEditPrice ? (
            <>
              <PageGuide>같은 상품에 새 단가를 등록하면 기존 단가는 최신 단가로 자동 갱신됩니다. 여러 품목을 한 번에 바꾸려면 [품목 전체 단가 일괄 변경]을 쓰세요.</PageGuide>
              <CustomerPriceForm customerId={customer.id} products={products ?? []} />
              <div className="erp-u-mt-8">
                <PartyPriceEditButton kind="customer" partyId={customer.id} partyName={customer.name} />
              </div>
            </>
          ) : (
            <PageGuide>단가 등록·수정은 관리자·매니저만 할 수 있습니다.</PageGuide>
          )}
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">단가 예약 (미래 적용)</span>
        </div>
        <div className="erp-detail-body">
          <p className="mb-3 text-xs erp-u-muted">
            지정한 날짜가 되면 자동으로 위 판매단가에 반영됩니다(그 전까지는 기존 단가 그대로 적용).
          </p>
          {canEditPrice && (
            <PriceScheduleForm
            action={schedulePriceChange}
            partyIdField="customer_id"
            partyId={customer.id}
            unitFieldName="new_unit_price"
            products={products ?? []}
          />
          )}

          {schedules && schedules.length > 0 && (
            <div className="mt-3 flex flex-col gap-1.5">
              {schedules.map((s) => (
                <PriceScheduleRow
                  key={s.id}
                  id={s.id}
                  partyIdField="customer_id"
                  partyId={customer.id}
                  unitFieldName="new_unit_price"
                  productId={s.product_id}
                  productLabel={`${s.products?.sku} · ${s.products?.name}${s.products?.spec ? ` (${s.products.spec})` : ""}`}
                  currentUnitPrice={currentPriceByProduct[s.product_id] ?? null}
                  newUnitPrice={Number(s.new_unit_price)}
                  effectiveDate={s.effective_date}
                  reason={reasons[s.id] ?? null}
                  updateAction={updatePriceSchedule}
                  cancelAction={cancelPriceSchedule}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">거래 품목 및 단가</span>
        </div>
        <div className="erp-detail-body erp-u-p-0">
          <div className="erp-grid-wrap">
            <table className="erp-grid">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>상품명</th>
                  <th>규격</th>
                  <th className="num">판매단가</th>
                  <th>특이사항</th>
                  <th>최근 수정</th>
                </tr>
              </thead>
              <tbody>
                {prices?.map((price) => (
                  <tr key={price.id}>
                    <td>{price.products?.sku}</td>
                    <td>{price.products?.name}</td>
                    <td>{price.products?.spec}</td>
                    <td className="num">{formatNumOrDash(price.unit_price)}</td>
                    <td>
                      <PartyProductNoteForm
                        action={updateCustomerProductPriceNotes}
                        id={price.id}
                        partyIdFieldName="customer_id"
                        partyId={customer.id}
                        initialNotes={price.notes}
                      />
                    </td>
                    <td className="erp-u-muted">
                      {formatKstDate(price.updated_at)}
                      <PriceHistoryPopover tableName="customer_product_prices" recordId={price.id} />
                    </td>
                  </tr>
                ))}
                {!prices?.length && (
                  <tr>
                    <td colSpan={6} className="erp-grid-empty">
                      등록된 판매단가가 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">거래처 포털 계정</span>
        </div>
        <div className="erp-detail-body">
          <PageGuide>
            이 거래처가 외부에서 직접 로그인해 발주를 넣고 진행 상태를
            조회할 수 있는 포털 계정입니다(내부 직원 계정과는 완전히
            분리되어 있어, 자사 데이터는 이 거래처 범위 밖은 보이지
            않습니다). 판매단가가 등록된 품목만 포털 카탈로그에 노출됩니다.
          </PageGuide>
          <PortalLinkBar audience="거래처" />
          <PortalAccountForm targetId={customer.id} />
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
                      <td>{!a.disabled && <PortalAccountDisableForm id={a.id} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
