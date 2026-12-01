import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { formatKstDate, formatKstDateTime } from "@/lib/kst-date";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { InventoryCountForm, type CountRow } from "@/components/inventory-count-form";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { GridBadge } from "@/components/grid/badge";
import { WarehouseQuerySelect } from "@/components/warehouse-query-select";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { formatNumber } from "@/lib/format-number";
import { findWarehouseQuantity, sumInventoryQuantity } from "@/lib/inventory-quantity";
import { loadWarehousePending, onHandFor } from "@/lib/inventory-on-hand";

type CountTxRow = {
  id: string;
  product_id: string;
  quantity: number;
  reference: string | null;
  note: string | null;
  created_at: string;
  products: { sku: string; name: string; spec: string | null; unit: string } | null;
  profiles: { full_name: string | null } | null;
};

type Session = {
  reference: string;
  createdAt: string;
  authorName: string | null;
  note: string | null;
  items: { id: string; productId: string; sku: string; name: string; spec: string | null; unit: string; delta: number }[];
};

// actions.ts의 submitStockCount가 사용자가 입력한 사유를 "재고실사: <사유>"
// 형태로 note에 남긴다 — 앞의 고정 문구를 떼고 사유만 보여준다.
function extractCountNote(note: string | null): string | null {
  if (!note) return null;
  const prefix = "재고실사: ";
  return note.startsWith(prefix) ? note.slice(prefix.length) : null;
}

export default async function InventoryCountPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string; verify?: string; warehouseId?: string }>;
}) {
  const { session: sessionParam, verify: verifyParam, warehouseId: warehouseIdParam } = await searchParams;
  // 예전 "무결성 검사 실행"(?verify=1) 주소로 온 링크·즐겨찾기는 데이터 점검 화면으로 보낸다.
  if (verifyParam === "1") redirect("/inventory/data-check");
  const supabase = await createClient();

  const [products, warehouses, countTx] = await Promise.all([
    fetchAllRows<{
      id: string;
      sku: string;
      name: string;
      spec: string | null;
      unit: string;
      reorder_point: number | null;
      base_package_qty: number | null;
      package_type: string | null;
      parent_product_id: string | null;
      inventory: { quantity: number; warehouse_id: string }[];
    }>((from, to) =>
      supabase
        .from("products")
        .select("id, sku, name, spec, unit, reorder_point, base_package_qty, package_type, parent_product_id, inventory(quantity, warehouse_id)")
        .order("name")
        .range(from, to),
    ),
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabase.from("warehouses").select("id, name").order("created_at", { ascending: true }).range(from, to),
    ),
    // 재고실사(submitStockCount)가 남긴 조정만 대상으로 한다 — reference에
    // "stock_count:" 접두어를 붙여두는 게 이 화면을 위한 표식이다(actions.ts
    // 참고). 단발성 수기 조정(재고조정 화면)은 reference가 없어 여기 안 잡힌다.
    fetchAllRows<CountTxRow>((from, to) =>
      supabase
        .from("inventory_transactions")
        .select(
          "id, product_id, quantity, reference, note, created_at, products(sku, name, spec, unit), profiles!created_by(full_name)",
        )
        .like("reference", "stock_count:%")
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
  ]);

  // 실사는 실제로 물건을 세는 그 창고 하나를 대상으로 한다 — 창고가
  // 1개면 그 창고, 2개 이상이면 쿼리 파라미터(?warehouseId=)로 고른
  // 창고 기준으로 "전산 재고"를 계산한다(실사 진행 폼 제출도 이 창고로
  // 간다).
  const selectedWarehouseId = warehouseIdParam || warehouses[0]?.id || "";

  // 전산 재고 = 오늘까지의 실재고(미래 날짜로 미리 입력한 입출고는 뺀다) — 저장 쪽 계산 기준과 같다. 예정분은 따로 보여 준다.
  const pendingByProduct = await loadWarehousePending(supabase, selectedWarehouseId);
  const rows: CountRow[] = products.map((p) => {
    const h = onHandFor(findWarehouseQuantity(p.inventory, selectedWarehouseId), pendingByProduct.get(p.id));
    return {
      productId: p.id,
      sku: p.sku,
      name: p.name,
      spec: p.spec,
      unit: p.unit,
      systemQuantity: h.onHand,
      pendingIn: h.pendingIn,
      pendingOut: h.pendingOut,
      basePackageQty: p.base_package_qty,
      packageType: p.package_type,
    };
  });

  // 안전재고 이하 경고는 실사 대상 창고와 무관하게 회사 전체(모든 창고
  // 합계) 기준이다 — 알림종/대시보드 배너(src/lib/notifications.ts)와
  // 같은 기준. 이 화면은 어차피 전체 품목을 이미 불러와 놓은 상태라
  // 별도 조회 없이 그대로 필터링한다.
  const lowStockProducts = products
    // 파생 SKU(모품목과 재고 공유)는 자기 재고가 늘 비어 있어 항상 부족으로 뜨므로 제외한다(알림종과 같은 기준).
    .filter((p) => !p.parent_product_id)
    .map((p) => ({
      name: p.name,
      quantity: sumInventoryQuantity(p.inventory),
      reorderPoint: p.reorder_point ?? 0,
    }))
    .filter((p) => p.reorderPoint > 0 && p.quantity <= p.reorderPoint);

  const sessionsByRef = new Map<string, Session>();
  for (const t of countTx) {
    const ref = t.reference ?? "";
    let session = sessionsByRef.get(ref);
    if (!session) {
      session = {
        reference: ref,
        createdAt: t.created_at,
        authorName: t.profiles?.full_name ?? null,
        note: extractCountNote(t.note),
        items: [],
      };
      sessionsByRef.set(ref, session);
    }
    session.items.push({
      id: t.id,
      productId: t.product_id,
      sku: t.products?.sku ?? "-",
      name: t.products?.name ?? "(삭제된 품목)",
      spec: t.products?.spec ?? null,
      unit: t.products?.unit ?? "",
      delta: t.quantity,
    });
  }

  const sessions = Array.from(sessionsByRef.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  // "전산-실사 최대 오차" — 지금까지의 모든 실사 조정 중 절댓값이 가장 큰
  // 단일 품목 하나를 요약 카드에 보여준다. 회차별 합계가 아니라 개별 품목의
  // 오차라, 어느 품목이 특히 자주/크게 틀리는지 한눈에 보인다.
  const largestMiss = countTx.reduce<CountTxRow | null>(
    (best, t) => (!best || Math.abs(t.quantity) > Math.abs(best.quantity) ? t : best),
    null,
  );

  const selectedSession = sessionParam ? (sessionsByRef.get(sessionParam) ?? null) : null;

  // 선택한 회차에서 조정된 품목들의 "이전/이후" 수량은 그 회차의 조정분
  // (delta)만으로는 알 수 없다 — 그 사이 다른 매출/매입으로도 재고가
  // 바뀌었을 수 있어서, 해당 품목의 전체 이력을 처음부터 누적해야 그
  // 시점의 정확한 잔량이 나온다(/inventory/[productId]와 같은 계산).
  let detailRows: {
    productId: string;
    sku: string;
    name: string;
    spec: string | null;
    unit: string;
    before: number;
    after: number;
    delta: number;
  }[] = [];

  if (selectedSession) {
    const productIds = Array.from(new Set(selectedSession.items.map((i) => i.productId)));
    // get_product_ledger_rows가 품목별 전체 입출고 이력을 거래일자
    // 오름차순 + 재고실사 리셋까지 반영해 정확한 잔량으로 계산해 돌려준다
    // (/inventory/[productId]와 같은 계산을 재사용).
    const balanceAfterById = new Map<string, number>();
    await Promise.all(
      productIds.map(async (pid) => {
        const { data } = await supabase.rpc("get_product_ledger_rows", { p_product_id: pid });
        for (const t of data ?? []) balanceAfterById.set(t.id, t.balance_after);
      }),
    );

    detailRows = selectedSession.items.map((item) => {
      const after = balanceAfterById.get(item.id) ?? 0;
      return {
        productId: item.productId,
        sku: item.sku,
        name: item.name,
        spec: item.spec,
        unit: item.unit,
        before: after - item.delta,
        after,
        delta: item.delta,
      };
    });
  }

  return (
    <div>
      <KeyboardShortcuts shortcuts={{ Escape: { href: "/inventory" } }} />
      <ListPageHeader title="재고관리 > 재고 실사" />
      <InventorySubTabs />
      <PageGuide>
        전산 실재고(오늘까지 들어오고 나간 것만 합친 수량)와 실제로 센 수량을 비교해 맞추고, 지금까지의 실사 이력을 함께 확인합니다. 날짜가 아직 안 된 입출고(예: 12/8 입고 예정)는 실재고에 넣지 않고 수량 아래에 따로 적습니다.
      </PageGuide>

      <div className="erp-kpi-row">
        <div className="erp-hero-card">
          <div className="erp-hero-label">총 실사 횟수</div>
          <div className="erp-hero-value">{sessions.length}회</div>
          {sessions.length > 0 && (
            <div className="erp-hero-sub">누적 조정 {countTx.length}건</div>
          )}
        </div>
        <div className="erp-hero-card">
          <div className="erp-hero-label">최근 실사일</div>
          {sessions.length > 0 ? (
            <>
              <div className="erp-hero-value" style={{ fontSize: 17 }}>
                {formatKstDate(sessions[0].createdAt)}
              </div>
              <div className="erp-hero-sub">
                {sessions[0].authorName ?? "-"} · {sessions[0].items.length}건 조정
              </div>
            </>
          ) : (
            <div className="erp-hero-value erp-u-muted" style={{ fontSize: 17 }}>
              -
            </div>
          )}
        </div>
        <div className="erp-hero-card">
          <div className="erp-hero-label">전산-실사 최대 오차</div>
          {largestMiss ? (
            <>
              <div className="erp-hero-value">
                {largestMiss.quantity > 0 ? "+" : ""}
                {formatNumber(largestMiss.quantity)}
              </div>
              <div className="erp-hero-sub">
                {largestMiss.products?.name ?? "-"}
                {largestMiss.products?.spec ? ` (${largestMiss.products.spec})` : ""} ({largestMiss.products?.sku ?? "-"})
              </div>
            </>
          ) : (
            <div className="erp-hero-value erp-u-muted">
              -
            </div>
          )}
        </div>
        <div className="erp-hero-card" style={lowStockProducts.length > 0 ? { borderLeftColor: "var(--erp-warning)" } : undefined}>
          <div className="erp-hero-label">안전재고 이하 품목</div>
          <div
            className="erp-hero-value"
            style={lowStockProducts.length > 0 ? { color: "var(--erp-warning)" } : undefined}
          >
            {lowStockProducts.length}건
          </div>
          <div className="erp-hero-sub">
            {lowStockProducts.length > 0
              ? lowStockProducts.slice(0, 2).map((p) => p.name).join(" · ")
              : "없음"}
          </div>
        </div>
      </div>

      {/* 재고 캐시 정합성 검증은 "데이터 점검" 화면(재고관리 > 데이터 점검)으로 옮겨 17가지 검사로 넓혔다. 이 화면에서는 안내만 한다. */}
      <PageGuide>
        저장 재고와 입출고 기록이 서로 맞는지는 <Link href="/inventory/data-check" className="underline">데이터 점검</Link>에서 확인합니다(전표·원가·세금계산서까지 17가지 검사).
      </PageGuide>


      <div className="mb-2 mt-6 flex items-baseline justify-between">
        <h2 className="text-sm font-bold text-[var(--erp-text)]">실사 이력</h2>
        {sessions.length > 0 && (
          <span className="text-[11.5px] erp-u-muted">
            회차를 클릭하면 그때 조정된 품목이 펼쳐집니다
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {sessions.map((session) => {
          const isSelected = session.reference === sessionParam;
          return (
            <Link
              key={session.reference}
              href={
                isSelected
                  ? "/inventory/count"
                  : `/inventory/count?session=${encodeURIComponent(session.reference)}`
              }
              className="erp-item-card"
              style={isSelected ? { borderColor: "var(--erp-primary)", boxShadow: "var(--erp-shadow-md)" } : undefined}
            >
              <div className="erp-avatar">{(session.authorName ?? "-").slice(0, 1)}</div>
              <div className="erp-u-flex-1 erp-u-minw-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold erp-u-text-md">
                    {formatKstDateTime(session.createdAt)}
                  </span>
                  <GridBadge tone="info">{session.items.length}건 조정</GridBadge>
                </div>
                <div className="mt-0.5 text-[11.5px] erp-u-muted">
                  작성자 {session.authorName ?? "-"}
                  {session.note ? ` · 사유: ${session.note}` : " · 사유 기록 없음"}
                </div>

                {isSelected && (
                  <>
                    <div className="erp-grid-wrap has-card-view erp-u-mt-10">
                      <table className="erp-grid">
                        <thead>
                          <tr>
                            <th>SKU</th>
                            <th>품목명</th>
                            <th>규격</th>
                            <th className="num erp-col-l">
                              이전 수량
                            </th>
                            <th className="num erp-col-l">
                              조정 후
                            </th>
                            <th className="num erp-col-m">
                              차이
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailRows.map((row) => (
                            <tr key={row.productId}>
                              <td>{row.sku}</td>
                              <td>{row.name}</td>
                              <td className="erp-u-muted">{row.spec || "-"}</td>
                              <td className="num">
                                {formatNumber(row.before)} {row.unit}
                              </td>
                              <td className="num">
                                {formatNumber(row.after)} {row.unit}
                              </td>
                              <td
                                className="num erp-u-bold"
                                style={{ color: row.delta > 0 ? "var(--erp-success)" : "var(--erp-danger)" }}
                              >
                                {row.delta > 0 ? "+" : ""}
                                {formatNumber(row.delta)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="erp-row-card-list erp-u-mt-10">
                      {detailRows.map((row) => (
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
                              <dt>이전 수량</dt>
                              <dd>
                                {formatNumber(row.before)} {row.unit}
                              </dd>
                            </div>
                            <div>
                              <dt>조정 후</dt>
                              <dd>
                                {formatNumber(row.after)} {row.unit}
                              </dd>
                            </div>
                            <div>
                              <dt>차이</dt>
                              <dd className="erp-u-bold" style={{ color: row.delta > 0 ? "var(--erp-success)" : "var(--erp-danger)" }}>
                                {row.delta > 0 ? "+" : ""}
                                {formatNumber(row.delta)}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div className="text-[11px] erp-u-muted erp-u-shrink-0">
                {isSelected ? "▲ 접기" : "▾ 펼치기"}
              </div>
            </Link>
          );
        })}
        {!sessions.length && (
          <p className="text-sm erp-u-muted">
            진행한 재고 실사가 없습니다.
          </p>
        )}
      </div>

      <div className="mb-2 mt-6 flex items-center justify-between">
        <h2 className="text-sm font-bold text-[var(--erp-text)]">새 실사 진행</h2>
        {warehouses.length > 1 && <WarehouseQuerySelect warehouses={warehouses} value={selectedWarehouseId} />}
      </div>
      <InventoryCountForm rows={rows} warehouseId={selectedWarehouseId} />
    </div>
  );
}
