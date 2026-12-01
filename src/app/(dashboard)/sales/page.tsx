import { Suspense } from "react";
import { DueOrdersSection } from "@/components/erp/due-orders-section";
import { loadDueFutureOrders, markCheckPending } from "@/lib/due-future-orders-query";
import { NewButton } from "@/components/erp/list-toolbar";
import { withPageTiming } from "@/lib/page-timing";
import { GuardedLink } from "@/components/erp/guarded-link";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { fetchSalesPaymentStatus } from "@/lib/order-payment-status";
import { getQuickDatePresets, getYearMonthButtons, defaultListRange, getMonthRange, shiftMonth } from "@/lib/date-presets";
import { monthRangeOf } from "@/lib/carryover";
import { DateRangeQuickFilters } from "@/components/erp/date-range-quick-filters";
import { KeyboardShortcuts } from "@/components/erp/keyboard-shortcuts";
import { ListPageHeader } from "@/components/erp/page-header";
import { PageToolbar } from "@/components/erp/page-toolbar";
import { ListFilterBar, ExtraFilters } from "@/components/erp/list-filter-bar";
import { ToolbarMenu } from "@/components/erp/toolbar-menu";
import { ToolbarKey } from "@/components/erp/list-toolbar";
import { buildListReturnParam } from "@/lib/list-return";
import {
  SalesGridTable,
  type SalesRow,
  type SalesRowItem,
} from "@/components/sales-grid-table";
import { PAPER_STOCK_SKU } from "@/modules/paper-calc/public";
import {
  formatPaperCalcSizeLines,
  mergePaperCalcInputItems,
  type PaperCalcSizeRow,
} from "@/modules/paper-calc/public";
import { fetchAllRows, selectInChunks } from "@/lib/fetch-all-rows";
import { calcVatForTaxType } from "@/lib/tax";
import { matchesSearch } from "@/lib/search-match";
import { orderItemsByLine } from "@/lib/order-item-sort";
import { buildExtraFilter } from "@/lib/extra-filters";
import { formatNumber } from "@/lib/format-number";
import { quantityLabelByUnit, type QtyItem } from "@/lib/quantity-by-unit";
import { PageGuide } from "@/components/erp/page-guide";
import { ExcelDownloadLink } from "@/components/erp/excel-download-link";
import { UnifiedSaleModalTrigger } from "@/components/unified-sale-modal";
import { loadQuickSaleData } from "@/app/(dashboard)/sales/quick-sale-data-actions";
import { todayKstStr } from "@/lib/kst-date";

type DisplayRow = SalesRow;

const DEFAULT_LIST_LIMIT = 300;
const LIST_LIMIT_STEP = 300;

async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; q?: string; party?: string; spec?: string; limit?: string; check?: string }>;
}) {
  const { from, to, q, party, spec, limit: limitParam, check } = await searchParams;
  const parsedLimit = limitParam ? parseInt(limitParam, 10) : NaN;
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_LIST_LIMIT;
  // 날짜를 직접 안 걸었으면 "이번달" 프리셋과 똑같이 이번달 1일~말일을
  // 보여준다 — 그 이전 내역은 프리셋/날짜 필터로 직접 조회한다.
  const { from: effectiveFrom, to: effectiveTo } = defaultListRange(from, to);
  // 상세 화면에서 ESC/닫기를 누르면 지금 걸어둔 검색/필터로 되돌아오게,
  // 목록 링크에 지금 화면의 쿼리스트링을 실어 보낸다.
  const backParam = buildListReturnParam({ q, from, to, limit: limitParam });
  const supabase = await createClient();
  // 미확인(날짜가 된 미리 입력 전표) 조회는 화면 내용과 상관없이 먼저 출발시켜 다른 조회와 겹쳐 기다린다.
  const duePromise = loadDueFutureOrders(supabase, "sale").catch(() => null);

  // 전월 이월분 구간에서도 똑같은 모양의 행을 그릴 수 있게, select 문자열을
  // 상수로 빼서 두 쿼리가 같은 타입으로 추론되게 한다(아래
  // carryoverItemsQuery 참고).
  const SALE_ITEM_SELECT =
    "*, sales_orders!inner(id, order_date, memo, delivery_method, is_return, is_carryover, is_sample, doc_no, tax_type, evidence_type, invoice_status, customers(id, name, customer_code), profiles!created_by(full_name)), products(sku, name, spec, unit)";

  // 지금 보는 조회기간이 "정확히 한 달 전체"일 때만 "전월 이월분" 구간을
  // 추가로 보여준다 — 지난주/직접 지정한 임의 기간에는 "전월"이라는 개념
  // 자체가 없다(사용자 지적: 이월 건은 다음 달 실적 합계에는 잡히지만
  // 목록(업무 화면)에는 전혀 안 보여서, 담당자가 이번 달에 세금계산서를
  // 발행해야 할 이월 건을 놓치기 쉬웠다).
  const viewedMonth = monthRangeOf(effectiveFrom, effectiveTo);
  const carryoverRange = viewedMonth ? getMonthRange(shiftMonth(viewedMonth, -1)) : null;

  const keyword = q?.trim().toLowerCase();
  const extraFilter = buildExtraFilter(party, spec);
  const byExtra = <T extends { spec?: string | null; products?: { spec?: string | null } | null }>(rows: T[], partyOf: (r: T) => string | null | undefined): T[] =>
    extraFilter ? rows.filter((r) => extraFilter(partyOf(r), r.spec || r.products?.spec)) : rows;

  // 거래일자(업무상 날짜) 기준으로 최신이 위로 오게 정렬한다. 이전에는
  // 품목의 시스템 생성시각(created_at)으로 정렬했는데, 수정 시 품목을
  // 지웠다가 다시 넣는 방식이라 오래된 거래를 수정만 해도 최상단으로
  // 튀어올라 거래일자와 무관하게 뒤죽박죽으로 보였다. supabase-js의
  // `{ foreignTable }` 옵션은 상위(base) 테이블을 하위 임베드 테이블
  // 값으로 정렬하는 방향으로는 실제로 적용되지 않는 postgrest-js의
  // 알려진 제약이라(order 자체가 조용히 무시됨), PostgREST의
  // `table(column)` 표기를 컬럼명 자리에 직접 써서 우회한다.
  const buildItemQuery = () =>
    supabase
      .from("sales_order_items")
      .select(SALE_ITEM_SELECT)
      .order("sales_orders(order_date)", { ascending: false })
      .order("created_at", { ascending: false })
      .order("line_no", { ascending: true })
      .order("id", { ascending: false })
      .gte("sales_orders.order_date", effectiveFrom)
      .lte("sales_orders.order_date", effectiveTo);

  // 매출 옆에 수금 내역도 같은 목록에 섞어서 보여준다(구 ERP의 "매출"
  // 메뉴 안에 매출/수금 전표가 같이 쌓이던 방식과 동일). 실제 정산
  // 로직은 lib/ar-ap.ts 그대로 두고, 여기서는 표시용으로만 합친다.
  const buildPaymentQuery = () =>
    supabase
      .from("customer_payments")
      .select("id, paid_at, amount, memo, customers(id, name)")
      .order("paid_at", { ascending: false })
      .gte("paid_at", effectiveFrom)
      .lte("paid_at", effectiveTo);

  const buildCarryoverQuery = (range: { from: string; to: string }) =>
    supabase
      .from("sales_order_items")
      .select(SALE_ITEM_SELECT)
      .eq("sales_orders.is_carryover", true)
      .order("sales_orders(order_date)", { ascending: false })
      .gte("sales_orders.order_date", range.from)
      .lte("sales_orders.order_date", range.to);

  // 검색어(q)가 있으면 "지금 화면에 보이는 limit건" 안에서만 찾는 게
  // 아니라 조회기간 전체에서 찾아야 한다 — 예전엔 DB 단계에서 이미
  // limit(기본 300)을 걸어버려서, 조회기간 안에 300건보다 더 있으면
  // limit 밖으로 밀려난 거래는 검색 대상에서 통째로 빠졌다(사용자 지적
  // — "작성자가 다른 건은 조회가 안 된다": 실제로는 작성자와 무관하게,
  // 최신순으로 301번째 이후로 밀려난 거래 전부가 검색에서 빠지고 있었고,
  // 공교롭게 그게 다른 직원이 쓴 거래들이었던 것). 검색 중일 때만
  // fetchAllRows로 조회기간 전체를 받고, 검색이 없을 때는 기존처럼
  // DB에서 최근 limit건만 받아 일반 조회 성능을 그대로 유지한다.
  const [rawItemsUnsorted, rawPayments, rawCarryoverItemsUnsorted] = await Promise.all([
    keyword || extraFilter
      ? fetchAllRows((from, to) => buildItemQuery().range(from, to).order("id", { ascending: true }))
      : buildItemQuery()
          .limit(limit)
          .then((r) => r.data ?? []),
    keyword || extraFilter
      ? fetchAllRows((from, to) => buildPaymentQuery().range(from, to).order("id", { ascending: true }))
      : buildPaymentQuery()
          .limit(limit)
          .then((r) => r.data ?? []),
    carryoverRange
      ? keyword || extraFilter
        ? fetchAllRows((from, to) => buildCarryoverQuery(carryoverRange).range(from, to).order("id", { ascending: true }))
        : buildCarryoverQuery(carryoverRange)
            .limit(limit)
            .then((r) => r.data ?? [])
      : Promise.resolve([]),
  ]);
  // 한 전표 안의 품목은 입력한 순서(line_no)로 — 대표 품목·공유 이미지·상세가 모두 이 순서를 따른다.
  const rawItems = orderItemsByLine(rawItemsUnsorted, (r) => r.sales_order_id);
  const rawCarryoverItems = orderItemsByLine(rawCarryoverItemsUnsorted ?? [], (r) => r.sales_order_id);

  const items = byExtra(keyword
    ? rawItems.filter((item) =>
        matchesSearch(
          keyword,
          item.sales_orders?.customers?.name,
          item.products?.name,
          item.custom_name,
          item.products?.sku,
          item.spec || item.products?.spec,
          item.lot_number,
          item.remark,
          item.sales_orders?.memo,
          item.sales_orders?.delivery_method,
        ),
      )
    : rawItems, (item) => item.sales_orders?.customers?.name);
  // "더보기"는 검색 중이 아닐 때만 의미가 있다 — 검색 중에는 이미
  // fetchAllRows로 조회기간 전체를 다 받아 걸러낸 뒤라 더 가져올 게
  // 없다(기간을 넓히려면 날짜 필터를 직접 바꿔야 한다). 검색이 없을
  // 때는 DB에서 받아온 양이 상한(limit)에 꽉 찼으면 더 있을 수 있다는
  // 뜻이다.
  const hasMore =
    !keyword && !extraFilter && (rawItems.length >= limit || rawPayments.length >= limit);

  const itemRows = (items ?? []).map((item) => {
    const supplyAmount = item.quantity * Number(item.unit_price);
    // 과세구분이 면세/영세면 세액 0 — 지금까지는 전부 과세로 취급했다.
    const taxAmount = calcVatForTaxType(supplyAmount, item.sales_orders?.tax_type);
    return { ...item, supplyAmount, taxAmount };
  });

  // 모조지(TG0) 품목 줄이 있는 명세표만, 그 규격별 배치 내역을 같이 불러와서
  // 드롭다운을 펼쳤을 때 "이 연수가 어떤 규격들로 재단됐는지" 보여준다.
  const orderIdsWithPaperStock = Array.from(
    new Set(
      itemRows
        .filter((item) => item.products?.sku === PAPER_STOCK_SKU)
        .map((item) => item.sales_orders?.id)
        .filter((id): id is string => !!id),
    ),
  );
  const { data: paperCalcRows } = orderIdsWithPaperStock.length
    ? await selectInChunks(orderIdsWithPaperStock, (idChunk) =>
        supabase
          .from("paper_calculations")
          .select("sales_order_id, input_items")
          .in("sales_order_id", idChunk),
      )
    : { data: [] as { sales_order_id: string; input_items: unknown }[] };
  const paperCalcSizesByOrderId = new Map<string, PaperCalcSizeRow[]>();
  for (const calc of paperCalcRows ?? []) {
    if (!calc.sales_order_id) continue;
    paperCalcSizesByOrderId.set(
      calc.sales_order_id,
      mergePaperCalcInputItems(
        paperCalcSizesByOrderId.get(calc.sales_order_id) ?? [],
        calc.input_items,
      ),
    );
  }

  // 같은 명세표(sales_order)에 속한 품목은 검색 여부와 상관없이 한 행으로
  // 묶어서 보여준다. 품목이 여러 개면 품목명 칸에 "첫 품목명 외 N건"으로
  // 요약한다. 검색어로 일부 품목만 걸러졌다면(예: 상품명/SKU 검색) 그
  // 매칭된 품목들만 묶여서 "외 N건"에 반영된다.
  const saleRows: DisplayRow[] = Object.values(
    itemRows.reduce<Record<string, DisplayRow & { itemCount: number }>>(
      (acc, item) => {
        const orderId = item.sales_orders?.id ?? item.id;
        const paperCalcSizeLines =
          item.products?.sku === PAPER_STOCK_SKU
            ? formatPaperCalcSizeLines(
                paperCalcSizesByOrderId.get(orderId) ?? [],
              )
            : [];
        const itemDetail: SalesRowItem = {
          productLabel: item.products?.name ?? item.custom_name ?? "-",
          spec: item.spec || item.products?.spec || "-",
          lotNumber: item.lot_number,
          remark: item.remark,
          quantity: item.quantity,
          unit: item.products?.unit,
          unitPrice: Number(item.unit_price),
          supplyAmount: item.supplyAmount,
          taxAmount: item.taxAmount,
          paperCalcSizeLines: paperCalcSizeLines.length
            ? paperCalcSizeLines
            : undefined,
        };
        if (!acc[orderId]) {
          acc[orderId] = {
            key: orderId,
            kind: "sale",
            orderId,
            customerId: item.sales_orders?.customers?.id,
            docNo: item.sales_orders?.doc_no,
            customerCode: item.sales_orders?.customers?.customer_code,
            taxType: item.sales_orders?.tax_type,
            evidenceType: item.sales_orders?.evidence_type,
            invoiceStatus: item.sales_orders?.invoice_status,
            date: item.sales_orders?.order_date,
            customerName: item.sales_orders?.customers?.name,
            authorName: item.sales_orders?.profiles?.full_name,
            productLabel: item.products?.name ?? item.custom_name ?? "-",
            spec: item.spec || item.products?.spec || "-",
            lotNumber: item.lot_number,
            remark: item.remark,
            quantity: 0,
            unit: item.products?.unit,
            unitPrice: Number(item.unit_price),
            supplyAmount: 0,
            taxAmount: 0,
            deliveryMethod: item.sales_orders?.delivery_method,
            isReturn: item.sales_orders?.is_return ?? false,
            isSample: item.sales_orders?.is_sample ?? false,
            isCarryover: item.sales_orders?.is_carryover ?? false,
            itemCount: 0,
            // 품목이 2건 이상일 때만 드롭다운으로 펼쳐 보여주는 데 쓴다.
            items: [itemDetail],
          };
        } else {
          // 품목이 2건 이상이면 단가/관리번호/비고를 하나로 대표할 수 없으니 비워둔다.
          acc[orderId].unitPrice = null;
          acc[orderId].lotNumber = null;
          acc[orderId].remark = null;
          acc[orderId].items!.push(itemDetail);
        }
        acc[orderId].itemCount += 1;
        acc[orderId].quantity += item.quantity;
        acc[orderId].supplyAmount += item.supplyAmount;
        acc[orderId].taxAmount += item.taxAmount;
        return acc;
      },
      {},
    ),
  ).map((row) => ({
    ...row,
    productLabel:
      row.itemCount > 1
        ? `${row.productLabel} 외 ${row.itemCount - 1}건`
        : row.productLabel,
    // 단위가 다른 품목은 합치지 않고 단위별로 — "225 ROLL · 532 KG"(lib/quantity-by-unit.ts)
    quantityLabel: quantityLabelByUnit(row.items ?? []),
  }));

  // 전월 이월분 — 작업일(거래일자)은 전월이지만 다음 달(지금 보고 있는 달)
  // 실적으로 잡히는 건. 목록(업무 화면)에서도 보여야 담당자가 이번 달에
  // 세금계산서를 발행해야 할 건을 놓치지 않는다(사용자 지적). 메인
  // saleRows와 달리 모조지 재단 상세(paperCalcSizeLines)까지는 채우지
  // 않는다 — 참고용 구간이고, 필요하면 상세 화면에서 그대로 볼 수 있다.
  const carryoverKeywordItems = byExtra(keyword
    ? (rawCarryoverItems ?? []).filter((item) =>
        matchesSearch(
          keyword,
          item.sales_orders?.customers?.name,
          item.products?.name,
          item.custom_name,
          item.products?.sku,
          item.spec || item.products?.spec,
          item.lot_number,
          item.remark,
          item.sales_orders?.memo,
          item.sales_orders?.delivery_method,
        ),
      )
    : (rawCarryoverItems ?? []), (item) => item.sales_orders?.customers?.name);
  const carryoverItemRows = carryoverKeywordItems.map((item) => {
    const supplyAmount = item.quantity * Number(item.unit_price);
    const taxAmount = calcVatForTaxType(supplyAmount, item.sales_orders?.tax_type);
    return { ...item, supplyAmount, taxAmount };
  });
  const carryoverQtyByOrder = new Map<string, QtyItem[]>();
  // 이월 전표도 품목을 들고 있어야 공유 이미지에서 "외 N건"을 품목별로 펼칠 수 있다
  const carryoverItemsByOrder = new Map<string, SalesRowItem[]>();
  const carryoverRows: DisplayRow[] = Object.values(
    carryoverItemRows.reduce<Record<string, DisplayRow & { itemCount: number }>>((acc, item) => {
      const orderId = item.sales_orders?.id ?? item.id;
      carryoverQtyByOrder.set(orderId, [...(carryoverQtyByOrder.get(orderId) ?? []), { quantity: item.quantity, unit: item.products?.unit }]);
      carryoverItemsByOrder.set(orderId, [
        ...(carryoverItemsByOrder.get(orderId) ?? []),
        {
          productLabel: item.products?.name ?? item.custom_name ?? "-",
          spec: item.spec || item.products?.spec || "-",
          lotNumber: item.lot_number,
          remark: item.remark,
          quantity: item.quantity,
          unit: item.products?.unit,
          unitPrice: Number(item.unit_price),
          supplyAmount: item.supplyAmount,
          taxAmount: item.taxAmount,
        },
      ]);
      if (!acc[orderId]) {
        acc[orderId] = {
          key: orderId,
          kind: "sale",
          orderId,
          customerId: item.sales_orders?.customers?.id,
          docNo: item.sales_orders?.doc_no,
          customerCode: item.sales_orders?.customers?.customer_code,
          taxType: item.sales_orders?.tax_type,
          evidenceType: item.sales_orders?.evidence_type,
          invoiceStatus: item.sales_orders?.invoice_status,
          date: item.sales_orders?.order_date,
          customerName: item.sales_orders?.customers?.name,
          authorName: item.sales_orders?.profiles?.full_name,
          productLabel: item.products?.name ?? item.custom_name ?? "-",
          spec: item.spec || item.products?.spec || "-",
          lotNumber: item.lot_number,
          remark: item.remark,
          quantity: 0,
          unit: item.products?.unit,
          unitPrice: Number(item.unit_price),
          supplyAmount: 0,
          taxAmount: 0,
          deliveryMethod: item.sales_orders?.delivery_method,
          isReturn: item.sales_orders?.is_return ?? false,
          isSample: item.sales_orders?.is_sample ?? false,
          isCarryover: true,
          itemCount: 0,
        };
      } else {
        acc[orderId].unitPrice = null;
        acc[orderId].lotNumber = null;
        acc[orderId].remark = null;
      }
      acc[orderId].itemCount += 1;
      acc[orderId].quantity += item.quantity;
      acc[orderId].supplyAmount += item.supplyAmount;
      acc[orderId].taxAmount += item.taxAmount;
      return acc;
    }, {}),
  ).map((row) => ({
    ...row,
    productLabel: row.itemCount > 1 ? `${row.productLabel} 외 ${row.itemCount - 1}건` : row.productLabel,
    quantityLabel: quantityLabelByUnit(carryoverQtyByOrder.get(row.key) ?? []),
    items: carryoverItemsByOrder.get(row.key),
  }));
  const carryoverQuantityTotal = carryoverRows.reduce((sum, r) => sum + r.quantity, 0);
  const carryoverSupplyTotal = carryoverRows.reduce(
    (sum, r) => sum + (r.isReturn ? -r.supplyAmount : r.supplyAmount),
    0,
  );
  const carryoverTaxTotal = carryoverRows.reduce(
    (sum, r) => sum + (r.isReturn ? -r.taxAmount : r.taxAmount),
    0,
  );

  const payments = keyword
    ? rawPayments?.filter((p) => matchesSearch(keyword, p.customers?.name, p.memo))
    : rawPayments;
  const collectionRows: DisplayRow[] = (payments ?? []).map((p) => ({
    key: `payment-${p.id}`,
    kind: "collection",
    orderId: undefined,
    customerId: p.customers?.id,
    date: p.paid_at,
    customerName: p.customers?.name,
    authorName: undefined,
    productLabel: p.memo || "수금",
    spec: "-",
    lotNumber: null,
    remark: null,
    quantity: 0,
    unit: undefined,
    unitPrice: null,
    supplyAmount: Number(p.amount),
    taxAmount: 0,
    deliveryMethod: null,
    isReturn: false,
  }));

  const rows: DisplayRow[] = [...saleRows, ...collectionRows].sort((a, b) =>
    (b.date ?? "").localeCompare(a.date ?? ""),
  );

  // 미리 입력한 전표가 날짜가 됐는데 아직 확인 안 한 것 — 위 안내 막대와 표의 "확인 대기" 딱지가 같은 목록을 쓴다.
  const due = await duePromise;
  if (due) markCheckPending(rows, due);

  // 조회기간 합계는 위 전표 계산과 상관없으므로 지급·수금 상태 계산과 겹쳐서 기다린다.
  const totalsRowsPromise = fetchAllRows<{
    quantity: number;
    unit_price: string | number;
    spec: string | null;
    lot_number: string | null;
    remark: string | null;
    custom_name: string | null;
    sales_orders: {
      is_return: boolean;
      is_carryover: boolean;
      memo: string | null;
      delivery_method: string | null;
      tax_type: "과세" | "면세" | "영세";
      customers: { name: string | null } | null;
    } | null;
    products: { name: string | null; sku: string | null; spec: string | null; unit: string | null } | null;
  }>((rangeFrom, rangeTo) => {
    let totalsQuery = supabase
      .from("sales_order_items")
      .select(
        "quantity, unit_price, spec, lot_number, remark, custom_name, sales_orders!inner(is_return, is_carryover, memo, delivery_method, tax_type, customers(name)), products(name, sku, spec, unit)",
      )
      .gte("sales_orders.order_date", effectiveFrom)
      .range(rangeFrom, rangeTo).order("id", { ascending: true });
    totalsQuery = totalsQuery.lte("sales_orders.order_date", effectiveTo);
    return totalsQuery;
  });
  totalsRowsPromise.catch(() => {}); // 일찍 출발시킨 조회가 앞선 오류로 기다려지지 못해도 처리되지 않은 거절로 남지 않게

  // 전표별 수금 상태(DB 선입선출) — 이번에 화면에 올라가는 전표(이월분 포함)만 한 번에 계산한다.
  const paymentStatusMap = await fetchSalesPaymentStatus(
    supabase,
    [...rows, ...carryoverRows].flatMap((r) => (r.kind === "sale" && r.orderId ? [r.orderId] : [])),
  );
  for (const r of [...rows, ...carryoverRows]) {
    if (r.orderId) r.paymentStatus = paymentStatusMap.get(r.orderId);
  }

  // 합계(매출 합계/세액/수량)는 위 itemRows(더보기 limit로 잘린 화면 표시용)가
  // 아니라 조회기간 전체를 다시 훑어서 계산한다 — itemRows로 계산하면 기간 내
  // 건수가 limit(300)을 넘는 순간 "더 있을 수 있습니다" 안내와 무관하게
  // 합계 자체가 화면에 보이는 것만으로 조용히 줄어든다.
  const totalsRows = await totalsRowsPromise;
  const filteredTotalsRows = byExtra(keyword
    ? totalsRows.filter((item) =>
        matchesSearch(
          keyword,
          item.sales_orders?.customers?.name,
          item.products?.name,
          item.custom_name,
          item.products?.sku,
          item.spec || item.products?.spec,
          item.lot_number,
          item.remark,
          item.sales_orders?.memo,
          item.sales_orders?.delivery_method,
        ),
      )
    : totalsRows, (item) => item.sales_orders?.customers?.name);

  // 반품 건은 매출 합계·세액에서 차감한다(재고는 별도로 늘어나므로
  // totalQuantity는 반품 수량도 그대로 더한다 — "이동한 총 수량"의 의미).
  const totalSupply = filteredTotalsRows.reduce((sum, row) => {
    const supplyAmount = row.quantity * Number(row.unit_price);
    return sum + (row.sales_orders?.is_return ? -supplyAmount : supplyAmount);
  }, 0);
  // "이번 달 실적" 안내문용 — 다음 달로 이월 표시한 전표는 리포트상 다음 달 실적이므로 신규에서 뺀다(목록 합계는 날짜 기준 그대로).
  const reportNewSupply = filteredTotalsRows.reduce((sum, row) => {
    if (row.sales_orders?.is_carryover) return sum;
    const supplyAmount = row.quantity * Number(row.unit_price);
    return sum + (row.sales_orders?.is_return ? -supplyAmount : supplyAmount);
  }, 0);
  const totalTax = filteredTotalsRows.reduce((sum, row) => {
    const taxAmount = calcVatForTaxType(row.quantity * Number(row.unit_price), row.sales_orders?.tax_type);
    return sum + (row.sales_orders?.is_return ? -taxAmount : taxAmount);
  }, 0);
  const totalQuantity = filteredTotalsRows.reduce((sum, row) => sum + row.quantity, 0);
  const totalQuantityLabel = quantityLabelByUnit(filteredTotalsRows.map((row) => ({ quantity: row.quantity, unit: row.products?.unit })));
  const carryoverQuantityLabel = quantityLabelByUnit(carryoverItemRows.map((i) => ({ quantity: i.quantity, unit: i.products?.unit })));
  const presets = getQuickDatePresets();
  const monthButtons = getYearMonthButtons();
  const exportHref = q
    ? `/api/sales/export?q=${encodeURIComponent(q)}`
    : "/api/sales/export";
  // "더보기"는 단순히 같은 조회기간 안에서 더 많은 줄을 보여주는 게
  // 아니라, 조회 시작월을 한 달 더 앞으로 당긴다 — 안 그러면 지난달
  // 1일 이전 내역은 limit을 아무리 늘려도 애초에 쿼리 범위 밖이라 절대
  // 나오지 않는다. limit도 함께 늘려서, 늘어난 기간만큼 더 받아온
  // 데이터가 기존 상한에 다시 잘리지 않게 한다.
  const effectiveFromMonth = effectiveFrom.slice(0, 7);
  const moreFrom = getMonthRange(shiftMonth(effectiveFromMonth, -1)).from;
  const moreParams = new URLSearchParams();
  moreParams.set("from", moreFrom);
  moreParams.set("to", to || effectiveTo);
  if (q) moreParams.set("q", q);
  if (party) moreParams.set("party", party);
  if (spec) moreParams.set("spec", spec);
  moreParams.set("limit", String(limit + LIST_LIMIT_STEP));
  const moreHref = `/sales?${moreParams.toString()}`;

  return (
    <div>
      <KeyboardShortcuts
        shortcuts={{
          F2: { href: "/sales/new" },
          F5: { submitFormSelector: "#sales-search-form" },
          F8: { href: exportHref, newTab: true },
          Escape: { href: "/dashboard" },
        }}
      />
      <ListPageHeader title="매출관리" />

      <ListFilterBar
        formId="sales-search-form"
        extra={<ExtraFilters formId="sales-search-form" screenKey="sales" defs={[{ key: "party", label: "출고처", placeholder: "출고처명" }, { key: "spec", label: "규격", placeholder: "규격" }]} values={{ party, spec }} />}
        basePath="/sales"
        from={effectiveFrom}
        to={effectiveTo}
        q={q}
        searchPlaceholder="출고처, 상품명, 규격 검색…"
        presets={presets}
        monthButtons={monthButtons}
        showReset={!!(from || to || q || party || spec || limitParam)}
        actions={
          <NewButton href="/sales/new" keyHint>신규</NewButton>
        }
        tools={
          <>
            <ExcelDownloadLink
              href={exportHref}
              title={q ? `이번달 "${q}" 검색 결과를 엑셀로 다운로드` : "이번달(1일~말일) 전체 내역을 엑셀로 다운로드"}
            />
            <ToolbarMenu label="일괄 작업" iconOnly>
              <UnifiedSaleModalTrigger asMenuItem loadData={loadQuickSaleData} today={todayKstStr()} />
              <Link href="/sales/tax-invoices/export" className="erp-colmenu-item" title="발행된 세금계산서를 홈택스 일괄발급용 엑셀로 다운로드">
                홈택스 일괄발급 엑셀
              </Link>
              <Link href="/sales/tax-invoices/bulk-create" className="erp-colmenu-item" title="세금계산서가 없는 매출 건을 여러 개 골라 한 번에 작성">
                세금계산서 일괄 작성
              </Link>
            </ToolbarMenu>
          </>
        }
        after={
          <Suspense fallback={null}>
            <DueOrdersSection kind="sale" items={due} open={check === "1"} />
          </Suspense>
        }
        legacy={
          <>
      <DateRangeQuickFilters
        basePath="/sales"
        presets={presets}
        monthButtons={monthButtons}
        from={effectiveFrom}
        to={effectiveTo}
      />
      <Suspense fallback={null}>
        <DueOrdersSection kind="sale" items={due} open={check === "1"} />
      </Suspense>

      <form method="get" id="sales-search-form" className="erp-field-grid">
        <div className="erp-field erp-span-2">
          <label htmlFor="search-from">시작일</label>
          <input
            id="search-from"
            type="date"
            name="from"
            defaultValue={from ?? effectiveFrom}
            className="erp-input"
          />
        </div>
        <div className="erp-field erp-span-2">
          <label htmlFor="search-to">종료일</label>
          <input
            id="search-to"
            type="date"
            name="to"
            defaultValue={to ?? effectiveTo}
            className="erp-input"
          />
        </div>
        <div className="erp-field erp-span-4">
          <label htmlFor="search-q">출고처 / 상품 / 규격 검색</label>
          <input
            id="search-q"
            type="text"
            name="q"
            autoComplete="off"
            defaultValue={q ?? ""}
            placeholder="출고처명, 상품명, SKU, 규격, 관리번호, 배송방법, 메모, 비고"
            className="erp-input erp-u-w-full"
          />
        </div>
        <button type="submit" className="erp-btn erp-btn-primary">
          F5 조회
        </button>
        {(from || to || q || limitParam) && (
          <Link href="/sales" className="erp-btn">
            초기화
          </Link>
        )}
      </form>

      <PageToolbar
        actions={
          <NewButton href="/sales/new" keyHint>신규</NewButton>
        }
        tools={
          <>
            <ExcelDownloadLink
              href={exportHref}
              title={q ? `이번달 "${q}" 검색 결과를 엑셀로 다운로드` : "이번달(1일~말일) 전체 내역을 엑셀로 다운로드"}
            />
            <ToolbarMenu label="일괄 작업" iconOnly>
              <UnifiedSaleModalTrigger asMenuItem loadData={loadQuickSaleData} today={todayKstStr()} />
              <Link href="/sales/tax-invoices/export" className="erp-colmenu-item" title="발행된 세금계산서를 홈택스 일괄발급용 엑셀로 다운로드">
                홈택스 일괄발급 엑셀
              </Link>
              <Link href="/sales/tax-invoices/bulk-create" className="erp-colmenu-item" title="세금계산서가 없는 매출 건을 여러 개 골라 한 번에 작성">
                세금계산서 일괄 작성
              </Link>
            </ToolbarMenu>
          </>
        }
      />
      <PageGuide>
        {from ? "" : `날짜를 지정하지 않으면 이번달(${effectiveFrom} ~ ${effectiveTo})만 표시됩니다. `}
        최근 {formatNumber(limit)}줄까지 표시 중{hasMore ? " — 더 있을 수 있습니다." : "."}
      </PageGuide>
          </>
        }
      />

      {carryoverRows.length > 0 && (
        <PageGuide tone="info" className="mb-2">
          이번 달 매출 실적(리포트 기준) = <span className="erp-u-nowrap">신규 {formatNumber(reportNewSupply)}원</span> +{" "}
          <span className="erp-u-nowrap">전월 이월 {formatNumber(carryoverSupplyTotal)}원</span> ={" "}
          <strong className="erp-u-color-primary erp-u-nowrap">{formatNumber(reportNewSupply + carryoverSupplyTotal)}원</strong>{" "}
          — 전월 이월분은 아래 목록 합계(날짜 기준)에는 포함되지 않고, 별도 구간으로만 표시됩니다.
        </PageGuide>
      )}

      <SalesGridTable
        rows={rows}
        totalQuantity={totalQuantity}
        totalQuantityLabel={totalQuantityLabel}
        carryoverQuantityLabel={carryoverQuantityLabel}
        totalSupply={totalSupply}
        totalTax={totalTax}
        backParam={backParam ?? ""}
        carryoverRows={carryoverRows}
        carryoverQuantity={carryoverQuantityTotal}
        carryoverSupply={carryoverSupplyTotal}
        carryoverTax={carryoverTaxTotal}
      />

      {hasMore && (
        <div className="erp-u-flex erp-u-justify-center erp-u-mt-12">
          <Link href={moreHref} className="erp-btn">
            더보기 (다음 {formatNumber(LIST_LIMIT_STEP)}줄)
          </Link>
        </div>
      )}
    </div>
  );
}

export default withPageTiming("sales", SalesPage);
