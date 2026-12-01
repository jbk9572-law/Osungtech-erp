import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { PageGuide } from "@/components/erp/page-guide";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { formatNumber } from "@/lib/format-number";
import { FormSection, ListPageHeader } from "@/components/erp/page-header";
import { ListSummaryBar } from "@/components/grid/list-summary-bar";

type SuggestionRow = {
  productId: string;
  sku: string;
  name: string;
  spec: string | null;
  unit: string | null;
  quantity: number;
  reorderPoint: number;
  cost: number;
  supplierId: string | null;
  supplierName: string;
  suggestedQty: number;
};

type SupplierGroup = {
  supplierId: string | null;
  supplierName: string;
  rows: SuggestionRow[];
};

export default async function ReorderSuggestionsPage() {
  const supabase = await createClient();
  // 안전재고를 설정해둔(0보다 큰) 품목만 대상으로 한다 — 대시보드 알림과
  // 동일한 기준(lib/notifications.ts)이라 "재고위험"에 뜨는 품목과 여기
  // 목록이 항상 일치한다.
  const products = await fetchAllRows<{
    id: string;
    sku: string;
    name: string;
    spec: string | null;
    unit: string | null;
    reorder_point: number;
    cost: number;
    supplier_id: string | null;
    suppliers: { id: string; name: string } | null;
    inventory: { quantity: number }[];
  }>((from, to) =>
    supabase
      .from("products")
      .select("id, sku, name, spec, unit, reorder_point, cost, supplier_id, suppliers(id, name), inventory(quantity)")
      .gt("reorder_point", 0)
      // 파생 SKU(모품목과 재고를 공유)는 자기 재고가 늘 비어 있어 항상 "부족"으로 제안되므로 제외한다 — 발주는 모품목 기준.
      .is("parent_product_id", null)
      .order("name")
      .range(from, to),
  );

  const lowStock: SuggestionRow[] = products
    .map((p) => {
      // 창고가 여러 개면 [0]은 임의의 창고 하나만 가리켜, 실제로는
      // 재고가 충분한데도 부족으로 오판(또는 그 반대)할 수 있었다.
      const quantity = (p.inventory ?? []).reduce((sum, inv) => sum + Number(inv.quantity), 0);
      const reorderPoint = p.reorder_point;
      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        spec: p.spec,
        unit: p.unit,
        quantity,
        reorderPoint,
        cost: Number(p.cost),
        // 안전재고의 2배를 목표재고로 두고, 그만큼 채우는 데 필요한 수량을
        // 제안한다 — 재주문점(reorder point) 방식에서 흔히 쓰는 단순한
        // 버퍼 기준이다. 이미 목표재고 이상이면 제안하지 않는다.
        supplierId: p.suppliers?.id ?? null,
        supplierName: p.suppliers?.name ?? "매입처 미지정",
      };
    })
    .filter((p) => p.quantity <= p.reorderPoint)
    .map((p) => ({
      ...p,
      suggestedQty: Math.max(p.reorderPoint * 2 - p.quantity, 1),
    }));

  const groupsMap = new Map<string, SupplierGroup>();
  for (const row of lowStock) {
    const key = row.supplierId ?? "__none__";
    if (!groupsMap.has(key)) {
      groupsMap.set(key, { supplierId: row.supplierId, supplierName: row.supplierName, rows: [] });
    }
    groupsMap.get(key)!.rows.push(row);
  }
  const groups = Array.from(groupsMap.values()).sort((a, b) => b.rows.length - a.rows.length);

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/inventory" } }} />
      <ListPageHeader title="재고관리 > 재고 부족 자동 발주 제안" />
      <PageGuide>
        안전재고 이하로 떨어진 품목을 매입처별로 묶어 보여줍니다. 제안수량은 안전재고의 2배를
        목표로 부족분을 채우는 값이며, 실제 수량은 다음 화면에서 얼마든지 고칠 수 있습니다.
        결재가 필요 없으면 &quot;매입 등록&quot;으로 바로, 결재를 거쳐야 하면 &quot;구매요청
        작성&quot;으로 보내세요.
      </PageGuide>

      {groups.length > 0 && (
        <ListSummaryBar
          items={[
            { label: "부족 품목", value: `${formatNumber(lowStock.length)}개` },
            { label: "매입처", value: `${formatNumber(groups.length)}곳` },
            { label: "예상 매입금액", value: `${formatNumber(Math.round(lowStock.reduce((sum, r) => sum + r.suggestedQty * r.cost, 0)))}원` },
          ]}
        />
      )}

      {groups.length === 0 && (
        <p className="erp-grid-empty erp-u-mt-24">
          안전재고 이하로 떨어진 품목이 없습니다.
        </p>
      )}

      {groups.map((group) => {
        const totalEstimate = group.rows.reduce((sum, r) => sum + r.suggestedQty * r.cost, 0);
        const reorderItems = group.rows.map((r) => ({ productId: r.productId, quantity: r.suggestedQty }));
        const reorderItemsQuery = encodeURIComponent(JSON.stringify(reorderItems));
        const purchaseHref = group.supplierId
          ? `/purchases/new?supplier_id=${group.supplierId}&reorder_items=${reorderItemsQuery}`
          : null;
        // 승인 없이 바로 매입 등록하는 위 링크와 별개로, 결재를 거쳐야
        // 하는 회사를 위해 구매요청(purchase-requests) 작성으로도 보낼 수
        // 있게 한다 — new-purchase-form.tsx와 동일한 reorder_items 프리필
        // 쿼리를 그대로 재사용(new-purchase-request-form.tsx도 같은 형식을 읽음).
        const purchaseRequestHref = group.supplierId
          ? `/purchase-requests/new?supplier_id=${group.supplierId}&reorder_items=${reorderItemsQuery}`
          : null;

        return (
          <div key={group.supplierId ?? "none"} className="erp-u-mb-12">
            <FormSection
              tabLabel={`${group.supplierName} · ${group.rows.length}개 품목`}
              actions={
                purchaseHref && purchaseRequestHref ? (
                  <>
                    <Link href={purchaseRequestHref} className="erp-btn">
                      이 매입처로 구매요청 작성
                    </Link>
                    <Link href={purchaseHref} className="erp-btn erp-btn-primary">
                      이 매입처로 매입 등록
                    </Link>
                  </>
                ) : (
                  <span className="erp-u-muted erp-u-text-compact">품목에 매입처가 지정되어 있지 않아 바로 등록할 수 없습니다.</span>
                )
              }
            >
            <div className="erp-grid-wrap has-card-view erp-u-border-none erp-u-radius-0">
              <table className="erp-grid">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>품목명</th>
                    <th className="erp-col-xl">규격</th>
                    <th className="num erp-col-m">
                      현재재고
                    </th>
                    <th className="num erp-col-m">
                      안전재고
                    </th>
                    <th className="num erp-col-l">
                      제안수량
                    </th>
                    <th className="num erp-col-l">
                      예상 매입금액
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row) => (
                    <tr key={row.productId}>
                      <td>{row.sku}</td>
                      <td>{row.name}</td>
                      <td className="erp-u-muted">{row.spec || "-"}</td>
                      <td className="num erp-u-danger erp-u-bold">
                        {formatNumber(row.quantity)} {row.unit ?? ""}
                      </td>
                      <td className="num erp-u-muted">
                        {formatNumber(row.reorderPoint)} {row.unit ?? ""}
                      </td>
                      <td className="num erp-u-bold">
                        {formatNumber(row.suggestedQty)} {row.unit ?? ""}
                      </td>
                      <td className="num">{formatNumber(Math.round(row.suggestedQty * row.cost))}원</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="erp-u-bold erp-u-bg-page">
                    <td colSpan={6} className="erp-grid-sticky-label">
                      예상 매입금액 합계
                    </td>
                    <td className="num">{formatNumber(Math.round(totalEstimate))}원</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="erp-row-card-list">
              {group.rows.map((row) => (
                <div className="erp-row-card" key={row.productId}>
                  <div className="erp-row-card-head">
                    <span className="erp-row-card-partner">{row.name}</span>
                    <span className="erp-row-card-date">{row.sku}</span>
                  </div>
                  <dl className="erp-order-item-fields">
                    <div>
                      <dt>규격</dt>
                      <dd>{row.spec || "-"}</dd>
                    </div>
                    <div>
                      <dt>현재재고</dt>
                      <dd className="erp-u-danger erp-u-bold">
                        {formatNumber(row.quantity)} {row.unit ?? ""}
                      </dd>
                    </div>
                    <div>
                      <dt>안전재고</dt>
                      <dd>
                        {formatNumber(row.reorderPoint)} {row.unit ?? ""}
                      </dd>
                    </div>
                    <div>
                      <dt>제안수량</dt>
                      <dd className="erp-u-bold">
                        {formatNumber(row.suggestedQty)} {row.unit ?? ""}
                      </dd>
                    </div>
                  </dl>
                  <div className="erp-row-card-foot">
                    <span className="erp-u-muted">예상 매입금액</span>
                    <span className="erp-row-card-amount">{formatNumber(Math.round(row.suggestedQty * row.cost))}원</span>
                  </div>
                </div>
              ))}
              <div className="erp-row-card-foot erp-u-bold erp-u-pad-4-2">
                <span>예상 매입금액 합계</span>
                <span className="erp-row-card-amount">{formatNumber(Math.round(totalEstimate))}원</span>
              </div>
            </div>
            </FormSection>
          </div>
        );
      })}
    </div>
  );
}
