import { notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PartnerForm } from "@/components/partner-form";
import { SupplierPriceForm } from "@/components/supplier-price-form";
import { PriceScheduleForm } from "@/components/price-schedule-form";
import { PriceScheduleRow } from "@/components/price-schedule-row";
import { loadScheduleReasons } from "@/lib/party-price-history";
import { PriceHistoryPopover } from "@/components/price-history-popover";
import { PartyPaymentForm } from "@/components/party-payment-form";
import { PartyPaymentDeleteForm } from "@/components/party-payment-delete-form";
import { ClickableRow } from "@/components/clickable-row";
import { AgingBadge } from "@/components/aging-badge";
import {
  updateSupplier,
  addSupplierPayment,
  deleteSupplierPayment,
  updateSupplierProductPriceNotes,
  schedulePurchasePriceChange,
  updatePurchasePriceSchedule,
  cancelPurchasePriceSchedule,
} from "@/app/(dashboard)/suppliers/actions";
import { PartyProductNoteForm } from "@/components/party-product-note-form";
import { PageGuide } from "@/components/erp/page-guide";
import { applyDuePurchasePriceSchedules } from "@/lib/price-schedule";
import { getSupplierBalance } from "@/lib/ar-ap";
import { canViewPage } from "@/lib/department-page-access";
import { getCurrentActor } from "@/lib/current-actor";
import { PartyPriceEditButton } from "@/components/party-price-edit-button";
import { formatKstDate, todayKstStr } from "@/lib/kst-date";
import { formatNumOrDash } from "@/lib/format-num-or-dash";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { formatNumber } from "@/lib/format-number";

// suppliers/page.tsx의 목록+상세 분할 화면에서, 목록 옆 패널에 이
// 컴포넌트를 그대로 렌더링한다. 모달/직접 URL 접근(suppliers/[id]/page.tsx)도
// 같은 컴포넌트를 쓴다.
export async function SupplierDetailPanel({ id }: { id: string }) {
  const supabase = await createClient();
  const { isManagerOrAdmin: canEditPrice } = await getCurrentActor(supabase);

  // 이 공급업체 화면을 열 때마다, 오늘 이미 도래한 매입단가 예약을 먼저
  // 반영한다 (거래처 상세 화면의 applyDuePriceSchedules와 동일한 방식).
  await applyDuePurchasePriceSchedules(supabase, id);

  const [{ data: supplier }, { data: prices }, products, { data: schedules }, balance, canViewPayables] =
    await Promise.all([
      supabase.from("suppliers").select("*").eq("id", id).maybeSingle(),
      supabase
        .from("supplier_product_prices")
        .select("*, products(sku, name, unit, spec)")
        .eq("supplier_id", id)
        .order("updated_at", { ascending: false }),
      fetchAllRows<{ id: string; sku: string; name: string; spec: string | null }>((from, to) =>
        supabase.from("products").select("id, sku, name, spec").order("name").range(from, to),
      ),
      supabase
        .from("purchase_price_change_schedules")
        .select("id, product_id, new_unit_cost, effective_date, products(sku, name, spec)")
        .eq("supplier_id", id)
        .is("applied_at", null)
        .order("effective_date", { ascending: true }),
      getSupplierBalance(supabase, id),
      // /payables 화면을 부서별로 막아도 이 상세패널이 똑같은 미지급금
      // 누계/미결제 전표를 보여주면 제한이 무력화된다 — customer-detail-panel.tsx
      // 와 동일한 이유로 요약 섹션만 같은 page_key로 게이팅한다. 나머지
      // 쿼리와 무관해서 전엔 Promise.all 밖에 따로 await 돼 있었다.
      canViewPage(supabase, "/payables"),
    ]);

  if (!supplier) {
    notFound();
  }

  // 예약 목록 줄마다 "왜 바꾸는지"(사유)를 같이 보여 준다.
  const reasons = await loadScheduleReasons(supabase, (schedules ?? []).map((s) => s.id));

  // 단가 예약 목록에 "기존가 → 변경가 (차액)"을 보여주려면 상품별 현재
  // 매입단가가 필요하다. supplier_product_prices는 공급처+상품당 최신 단가
  // 하나만 남기는 구조라 이 맵으로 바로 조회할 수 있다.
  const currentPriceByProduct: Record<string, number> = {};
  for (const price of prices ?? []) {
    if (price.product_id) currentPriceByProduct[price.product_id] = Number(price.unit_cost);
  }

  return (
    <>
      <h1 className="mb-1 erp-h1">{supplier.name}</h1>
      <p className="mb-4 text-xs text-[var(--erp-text-muted)]">
        {supplier.business_number ?? "사업자번호 미등록"} · {supplier.contact_name ?? "담당자 미등록"}
      </p>

      <div className="erp-detail erp-u-mt-0">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">공급처 정보 수정</span>
        </div>
        <div className="erp-detail-body">
          <PartnerForm action={updateSupplier} idFieldValue={supplier.id} initial={supplier} submitLabel="저장" />
        </div>
      </div>

      {canViewPayables && (
      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">미지급금 현황</span>
        </div>
        <div className="erp-detail-body">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm erp-u-muted">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>매입 누계: {formatNumber(balance.totalPurchases)}원</span>
              <span>지급 누계: {formatNumber(balance.totalPaid)}원</span>
              <span className="erp-u-bold" style={{ color: balance.balance > 0 ? "var(--erp-danger)" : "var(--erp-text)" }}>
                잔액: {formatNumber(balance.balance)}원
              </span>
            </div>
            <Link
              href={`/reports/monthly/company?company=${encodeURIComponent(`s:${supplier.id}`)}`}
              className="text-xs underline"
              style={{ color: "var(--erp-text)" }}
            >
              전체거래내역 보기 →
            </Link>
          </div>

          {balance.unpaidOrders.length > 0 && (
            <div className="erp-u-mb-12">
              <p className="mb-1.5 text-xs erp-u-muted">
                미결제 전표 (오래된 순, 지급은 오래된 전표부터 상계 처리)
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
                      미지급 잔액
                    </th>
                    <th className="erp-col-l">경과</th>
                  </tr>
                </thead>
                <tbody>
                  {balance.unpaidOrders.map((o) => (
                    <ClickableRow key={o.id} href={`/purchases/${o.id}`}>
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
            action={addSupplierPayment}
            partyIdField="supplier_id"
            partyId={supplier.id}
            today={todayKstStr()}
            label="지급"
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
                          action={deleteSupplierPayment}
                          id={p.id}
                          partyIdField="supplier_id"
                          partyId={supplier.id}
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
          <span className="erp-detail-tab active">매입단가 등록/수정</span>
        </div>
        <div className="erp-detail-body">
          {canEditPrice ? (
            <>
              <PageGuide>같은 상품에 새 단가를 등록하면 기존 단가는 최신 단가로 자동 갱신됩니다. 여러 품목을 한 번에 바꾸려면 [품목 전체 단가 일괄 변경]을 쓰세요.</PageGuide>
              <SupplierPriceForm supplierId={supplier.id} products={products ?? []} />
              <div className="erp-u-mt-8">
                <PartyPriceEditButton kind="supplier" partyId={supplier.id} partyName={supplier.name} />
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
            지정한 날짜가 되면 자동으로 위 매입단가에 반영됩니다(그 전까지는 기존 단가 그대로 적용).
          </p>
          {canEditPrice && (
            <PriceScheduleForm
            action={schedulePurchasePriceChange}
            partyIdField="supplier_id"
            partyId={supplier.id}
            unitFieldName="new_unit_cost"
            products={products ?? []}
          />
          )}

          {schedules && schedules.length > 0 && (
            <div className="mt-3 flex flex-col gap-1.5">
              {schedules.map((s) => (
                <PriceScheduleRow
                  key={s.id}
                  id={s.id}
                  partyIdField="supplier_id"
                  partyId={supplier.id}
                  unitFieldName="new_unit_cost"
                  productId={s.product_id}
                  productLabel={`${s.products?.sku} · ${s.products?.name}${s.products?.spec ? ` (${s.products.spec})` : ""}`}
                  currentUnitPrice={currentPriceByProduct[s.product_id] ?? null}
                  newUnitPrice={Number(s.new_unit_cost)}
                  effectiveDate={s.effective_date}
                  reason={reasons[s.id] ?? null}
                  updateAction={updatePurchasePriceSchedule}
                  cancelAction={cancelPurchasePriceSchedule}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="erp-detail">
        <div className="erp-detail-tabs">
          <span className="erp-detail-tab active">매입 품목 및 단가</span>
        </div>
        <div className="erp-detail-body erp-u-p-0">
          <div className="erp-grid-wrap">
            <table className="erp-grid">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>상품명</th>
                  <th>규격</th>
                  <th className="num">매입단가</th>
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
                    <td className="num">{formatNumOrDash(price.unit_cost)}</td>
                    <td>
                      <PartyProductNoteForm
                        action={updateSupplierProductPriceNotes}
                        id={price.id}
                        partyIdFieldName="supplier_id"
                        partyId={supplier.id}
                        initialNotes={price.notes}
                      />
                    </td>
                    <td className="erp-u-muted">
                      {formatKstDate(price.updated_at)}
                      <PriceHistoryPopover tableName="supplier_product_prices" recordId={price.id} />
                    </td>
                  </tr>
                ))}
                {!prices?.length && (
                  <tr>
                    <td colSpan={6} className="erp-grid-empty">
                      등록된 매입단가가 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
