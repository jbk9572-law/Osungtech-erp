import { InventorySubTabs } from "@/components/erp/inventory-sub-tabs";
import { formatKstDate, formatKstDateTime } from "@/lib/kst-date";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { InventoryCountForm, type CountRow } from "@/components/inventory-count-form";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageGuide } from "@/components/erp/page-guide";
import { GridBadge } from "@/components/grid/badge";
import { WarehouseQuerySelect } from "@/components/warehouse-query-select";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { RecalculateCacheButton } from "@/components/recalculate-cache-button";
import { formatNumber } from "@/lib/format-number";
import { findWarehouseQuantity, sumInventoryQuantity } from "@/lib/inventory-quantity";
import { loadWarehousePending, onHandFor } from "@/lib/inventory-on-hand";
import { getCurrentActor } from "@/lib/current-actor";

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
  const verifyRequested = verifyParam === "1";
  const supabase = await createClient();
  // recalculate_inventory_cache()가 DB에서 관리자 전용으로 막힌다
  // (migration 207) — 누르면 에러만 나는 버튼을 운영자(staff)에게
  // 보여주지 않는다(adminOnly 메뉴 항목과 같은, 이 앱의 기존 관례).
  const { isAdmin } = await getCurrentActor(supabase);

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

  // "실사가 말도 안 되게 벌어진다"는 지적에 대한 실측 검증용 — products.
  // inventory(캐시된 값, apply_inventory_transaction 트리거가 매번 갱신)와
  // 전체 거래이력을 직접 다시 더한 값이 실제로 일치하는지 전수 비교한다.
  // 둘이 다르면 캐시 자체가 잘못 갱신된 소프트웨어 버그이고, 둘이 같다면
  // 실사에서 보이는 큰 차이는 코드 문제가 아니라 실제 현실(파손/누락 등)의
  // 반영이라는 뜻이다 — DB에 직접 접근하지 않고도 화면에서 바로 확인된다.
  //
  // 예전엔 inventory_transactions 테이블 전체를 필터 없이 fetchAllRows로
  // Worker까지 통째로 끌어와 JS에서 다시 더했다 — 거래 이력이 쌓인
  // 테넌트에서 "무결성 검사 실행" 버튼을 누르면 Cloudflare Workers의
  // 요청당 리소스 한도를 넘겨 "Worker exceeded resource limits"로 사이트
  // 전체가 죽는 사고로 이어졌다. get_customer_balances()와 같은 방식으로
  // 합산 자체를 SQL 집계로 DB 안에서 끝내는 RPC로 옮겨서, 불일치가 있는
  // 품목 행만 받아온다(migration 155). 그래서 자동 실행 자체를 막을
  // 필요도 없어졌지만, 평소엔 안 쓰는 검증 기능을 매번 계산할 이유는
  // 없어서 버튼을 눌렀을 때(?verify=1)만 호출하는 것은 그대로 둔다.
  const warehouseNameById = new Map(warehouses.map((w) => [w.id, w.name]));
  const cacheMismatches = verifyRequested
    ? ((await supabase.rpc("get_inventory_cache_mismatches")).data ?? []).map((m) => ({
        sku: m.sku,
        name: m.name,
        spec: m.spec,
        warehouseName: warehouseNameById.get(m.warehouse_id) ?? "-",
        cached: Number(m.cached),
        computed: Number(m.computed),
      }))
    : [];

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

      {/* "실사가 말도 안 되게 벌어진다"는 지적에 대한 실측 답변 — 화면에
          보이는 전산 재고(products.inventory 캐시)가 전체 거래이력을 직접
          다시 더한 값과 실제로 일치하는지 전 품목 전수 비교한다. 여기가
          비어 있으면(정상) 실사에서 보이는 차이는 소프트웨어 버그가 아니라
          실제 현실(파손/누락 등)이 그대로 반영된 것이라는 뜻이다.
          inventory_transactions 전체를 훑는 무거운 검사라 페이지를 열
          때마다 자동으로 돌리지 않고 버튼으로 직접 실행할 때만 계산한다
          (allTx 선언부 주석 참고 — 자동 실행이 Cloudflare Workers 리소스
          한도 초과 사고의 원인이었다). */}
      <div
        className="erp-detail erp-u-mt-0 erp-u-mb-16"
        style={{ borderColor: verifyRequested
            ? cacheMismatches.length > 0
              ? "var(--erp-danger)"
              : "var(--erp-success)"
            : undefined }}
      >
        <div className="erp-detail-tabs erp-u-justify-between" style={{ paddingRight: 12 }}>
          <span className="erp-detail-tab active erp-u-cursor-default" style={{ borderRight: "none" }}>
            재고 캐시 정합성 검증
          </span>
          {verifyRequested ? (
            <GridBadge tone={cacheMismatches.length > 0 ? "danger" : "ok"}>
              {cacheMismatches.length > 0
                ? `불일치 ${cacheMismatches.length}건 발견`
                : `전체 ${products.length}개 품목 정상`}
            </GridBadge>
          ) : (
            <Link
              href={`/inventory/count?verify=1${sessionParam ? `&session=${encodeURIComponent(sessionParam)}` : ""}`}
              className="erp-btn"
              style={{ margin: 4 }}
            >
              무결성 검사 실행
            </Link>
          )}
        </div>
        <div className="erp-detail-body">
          {!verifyRequested ? (
            <PageGuide>
              전체 입출고/조정 이력을 처음부터 다시 더해 화면에 보이는 전산 재고(캐시)와 맞는지
              전 품목 비교합니다 — 거래 이력이 많을수록 시간이 걸릴 수 있어 버튼을 눌렀을 때만
              실행됩니다.
            </PageGuide>
          ) : cacheMismatches.length === 0 ? (
            <PageGuide>
              화면에 보이는 전산 재고(캐시)와 입출고/조정 이력을 처음부터 전부 다시 더한 값을 전
              품목 비교한 결과, 차이가 있는 품목이 없습니다. 즉 이 화면의 계산 로직 자체에는 문제가
              없고, 실사에서 나오는 큰 차이는 실제 재고 유실·파손·누락 등 현실이 그대로 반영된
              것입니다.
            </PageGuide>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs erp-u-danger">
                  ⚠ 아래 품목은 화면의 전산 재고와 실제 거래이력 합계가 다릅니다 — 소프트웨어
                  계산/캐시 문제일 가능성이 있으니 실사보다 먼저 이 목록부터 확인하세요.
                </p>
                {isAdmin ? (
                  <RecalculateCacheButton />
                ) : (
                  <span className="text-xs erp-u-muted erp-u-shrink-0">
                    자동 교정은 관리자 전용 기능입니다.
                  </span>
                )}
              </div>
              <div className="erp-grid-wrap has-card-view">
                <table className="erp-grid">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>품목명</th>
                      <th>규격</th>
                      <th>창고</th>
                      <th className="num erp-col-xl">
                        화면 전산 재고
                      </th>
                      <th className="num erp-col-xl">
                        이력 합계(정답)
                      </th>
                      <th className="num erp-col-m">
                        차이
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cacheMismatches.map((m) => (
                      <tr key={`${m.sku}:${m.warehouseName}`}>
                        <td>{m.sku}</td>
                        <td>{m.name}</td>
                        <td className="erp-u-muted">{m.spec || "-"}</td>
                        <td>{m.warehouseName}</td>
                        <td className="num">{formatNumber(m.cached)}</td>
                        <td className="num">{formatNumber(m.computed)}</td>
                        <td className="num erp-u-bold erp-u-danger">
                          {(m.cached - m.computed > 0 ? "+" : "") + formatNumber((m.cached - m.computed))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="erp-row-card-list">
                {cacheMismatches.map((m) => (
                  <div className="erp-row-card" key={`${m.sku}:${m.warehouseName}`}>
                    <div className="erp-row-card-head">
                      <span className="erp-row-card-partner">{m.name}</span>
                      <span className="erp-row-card-date">{m.sku}</span>
                    </div>
                    <dl className="erp-order-item-fields">
                      <div>
                        <dt>규격</dt>
                        <dd>{m.spec || "-"}</dd>
                      </div>
                      <div>
                        <dt>창고</dt>
                        <dd>{m.warehouseName}</dd>
                      </div>
                      <div>
                        <dt>화면 전산 재고</dt>
                        <dd>{formatNumber(m.cached)}</dd>
                      </div>
                      <div>
                        <dt>이력 합계(정답)</dt>
                        <dd>{formatNumber(m.computed)}</dd>
                      </div>
                      <div>
                        <dt>차이</dt>
                        <dd className="erp-u-bold erp-u-danger">
                          {(m.cached - m.computed > 0 ? "+" : "") + formatNumber(m.cached - m.computed)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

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
