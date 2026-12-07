import { createClient } from "@/lib/supabase/server";
import { todayKstStr, toKstDateStr } from "@/lib/kst-date";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { calcOrderVat } from "@/lib/tax";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

// 외상잔액(미수금/미지급금)은 별도로 저장해두지 않고, 그때그때
// (매출·매입 누계) - (수금·지급 누계)로 계산한다 — 매출/매입 데이터가
// 나중에 수정/삭제돼도 잔액이 따로 안 맞는 문제가 없다.

export type UnpaidOrder = {
  id: string;
  date: string;
  docNo?: number;
  total: number;
  outstanding: number;
  daysOverdue: number;
};

// "YYYY-MM-DD" 문자열끼리는 Date.parse가 둘 다 UTC 자정으로 해석해서
// 빼주므로, 서버 타임존과 무관하게 정확한 일수 차이가 나온다.
export function daysSince(dateStr: string, today: string = todayKstStr()): number {
  const ms = Date.parse(today) - Date.parse(dateStr);
  return Math.max(0, Math.round(ms / 86400000));
}

type PartyPaymentRow = { id: string; paid_at: string; amount: string | number; method: string | null; memo: string | null };

// 외상 전표(creditOrders, date 오름차순 전제)와 결제 내역으로 잔액/미결제
// 전표 목록을 계산하는 공통 로직 — getCustomerBalance/getSupplierBalance/
// getSubcontractorBalance가 각자 거의 똑같이 들고 있던 FIFO 상계 계산을
// 한 곳으로 모았다. total이 음수인 전표(거래처의 반품)는 먼저 결제 풀에
// 합쳐 넣어야 더 이전 전표의 미수금을 정확히 되돌릴 수 있다(날짜순으로
// 섞어 훑으면 안 되는 이유는 아래 getCustomerBalance 주석 참고) — 공급처/
// 외주비처럼 반품 개념이 없는 쪽은 음수 전표가 없어 그대로 지금까지의
// 동작과 동일하다. consumeOldestFirst처럼 제네릭으로 둬서, 외주비정산의
// processName/workOrderId 같은 호출부별 추가 필드가 그대로 보존된다.
// 금액 합계의 부동소수 잡음(1.1 × 3000 = 3300.0000000000005 등)을 소수 둘째 자리에서 정리한다. DB(numeric)는 정확한 값이라
// 잡음을 그대로 두면 "정확히 수금했는데 5e-13원 미수"로 남아 DB 집계(get_customer_balances)와 화면이 어긋난다.
// 미수금·미지급금에 잡히는 전표 한 장의 금액 = 공급가액 + 부가세(과세만). DB 함수(마이그레이션 285)와 같은 규칙이다 — 화면마다 숫자가 다르면 안 된다.
// 부가세는 줄별 계산이다(calcOrderVat) — 줄 금액 목록을 받는다.
export function orderTotalWithVat(lineAmounts: number[], taxType: string | null | undefined): number {
  const supply = lineAmounts.reduce((sum, a) => sum + a, 0);
  return roundMoney(supply + calcOrderVat(lineAmounts, taxType));
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computePartyBalance<T extends { total: number; date: string }>(
  creditOrders: T[],
  payments: PartyPaymentRow[],
) {
  const totalAmount = roundMoney(creditOrders.reduce((sum, o) => sum + o.total, 0));
  const totalPaid = roundMoney(payments.reduce((sum, p) => sum + Number(p.amount), 0));
  const totalNegative = roundMoney(creditOrders.filter((o) => o.total < 0).reduce((sum, o) => sum - o.total, 0));
  const positiveOrders = creditOrders.filter((o) => o.total > 0);
  const unpaidOrders = consumeOldestFirst(positiveOrders, totalPaid + totalNegative);
  return { totalAmount, totalPaid, balance: totalAmount - totalPaid, unpaidOrders };
}

export async function getCustomerBalance(supabase: SupabaseServerClient, customerId: string) {
  const [orders, payments] = await Promise.all([
    fetchAllRows<{
      id: string;
      doc_no: number | null;
      order_date: string;
      payment_method: string | null;
      is_return: boolean;
      tax_type: string | null;
      sales_order_items: { quantity: number; unit_price: string | number }[];
    }>((from, to) =>
      supabase
        .from("sales_orders")
        .select("id, doc_no, order_date, payment_method, is_return, tax_type, sales_order_items(quantity, unit_price)")
        .eq("customer_id", customerId)
        .order("order_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<{ id: string; paid_at: string; amount: string | number; method: string | null; memo: string | null }>(
      (from, to) =>
        supabase
          .from("customer_payments")
          .select("id, paid_at, amount, method, memo")
          .eq("customer_id", customerId)
          .order("paid_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
    ),
  ]);
  // 결제방법을 "항상 외상" 대신 현금/계좌이체 등으로 등록한 주문은 그
  // 자리에서 결제가 끝난 거래이므로 미수금 계산에서 아예 뺀다. 반품은
  // 미수금을 그만큼 깎아주는 것이므로 금액을 음수로 뒤집어서 더한다 —
  // consumeOldestFirst의 FIFO 소진 로직이 그대로 "추가 상계분"으로
  // 처리해준다(음수 total은 항상 pool보다 작아서 즉시 상계됨).
  const creditOrders = (orders ?? [])
    .filter((o) => !o.payment_method)
    .map((o) => ({
      id: o.id,
      docNo: o.doc_no,
      date: o.order_date,
      total:
        orderTotalWithVat((o.sales_order_items ?? []).map((i) => i.quantity * Number(i.unit_price)), o.tax_type) *
        (o.is_return ? -1 : 1),
    }));

  // 반품(음수 total)을 그대로 날짜순 목록에 섞어서 훑으면, 반품이 원본
  // 매출보다 나중 날짜일 때(가장 흔한 경우) 이미 "미결제"로 확정해버린
  // 더 이전 전표의 미수금을 되돌리지 못한다 — pool은 그 시점 이후로만
  // 적용되기 때문이다. 그래서 반품 금액은 처음부터 결제 풀에 합쳐 넣고,
  // FIFO 소진 자체는 실제 매출 전표(양수)에만 적용한다(computePartyBalance).
  const { totalAmount: totalSales, totalPaid, balance, unpaidOrders } = computePartyBalance(
    creditOrders,
    payments ?? [],
  );

  return { totalSales, totalPaid, balance, payments: payments ?? [], unpaidOrders };
}

export async function getSupplierBalance(supabase: SupabaseServerClient, supplierId: string) {
  const [orders, payments] = await Promise.all([
    fetchAllRows<{
      id: string;
      doc_no: number | null;
      purchase_date: string;
      payment_method: string | null;
      tax_type: string | null;
      purchase_order_items: { quantity: number; unit_cost: string | number }[];
    }>((from, to) =>
      supabase
        .from("purchase_orders")
        .select("id, doc_no, purchase_date, payment_method, tax_type, purchase_order_items(quantity, unit_cost)")
        .eq("supplier_id", supplierId)
        .order("purchase_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<{ id: string; paid_at: string; amount: string | number; method: string | null; memo: string | null }>(
      (from, to) =>
        supabase
          .from("supplier_payments")
          .select("id, paid_at, amount, method, memo")
          .eq("supplier_id", supplierId)
          .order("paid_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
    ),
  ]);
  const creditOrders = (orders ?? [])
    .filter((o) => !o.payment_method)
    .map((o) => ({
      id: o.id,
      docNo: o.doc_no,
      date: o.purchase_date,
      total: orderTotalWithVat((o.purchase_order_items ?? []).map((i) => i.quantity * Number(i.unit_cost)), o.tax_type),
    }));

  const { totalAmount: totalPurchases, totalPaid, balance, unpaidOrders } = computePartyBalance(
    creditOrders,
    payments ?? [],
  );

  return { totalPurchases, totalPaid, balance, payments: payments ?? [], unpaidOrders };
}

// 전표별로 얼마가 남았는지는 따로 저장하지 않으므로, 수금/지급 총액을
// 오래된 전표(이미 date 오름차순으로 정렬된 상태)부터 순서대로 상계해서
// 계산한다 — 실제로 어느 수금이 어느 전표를 갚았는지 지정하지 않고,
// "먼저 나간 것부터 먼저 받은 걸로 친다"는 가장 단순한 가정(선입선출)이다.
export function consumeOldestFirst<T extends { total: number; date: string }>(
  orders: T[],
  totalPaid: number,
  today: string = todayKstStr()
): (T & { outstanding: number; daysOverdue: number })[] {
  let pool = totalPaid;
  const unpaid: (T & { outstanding: number; daysOverdue: number })[] = [];
  for (const order of orders) {
    if (pool >= order.total) {
      pool = roundMoney(pool - order.total);
    } else {
      unpaid.push({ ...order, outstanding: roundMoney(order.total - pool), daysOverdue: daysSince(order.date, today) });
      pool = 0;
    }
  }
  return unpaid;
}

// 미수금 연체 알림 기준 — 거의 모든 거래처가 평소에도 며칠 정도의
// "가장 오래된 미결제 전표"를 들고 있는 게 정상(월말 정산 등 보통
// 결제주기)이라, 연체일수가 조금만 있어도 알리면 매번 스팸이 된다.
// /receivables 화면 자체는 기준 없이 전부 보여주지만(담당자가 필요할
// 때 직접 들어가 확인), 이 알림은 "진짜 오래 밀린 것만" 콕 집어줘야
// 하므로 30일(한 달 이상 연체)을 기준으로 삼는다.
export const RECEIVABLE_OVERDUE_DAYS = 30;

export type PartyBalance = {
  id: string;
  name: string;
  total: number;
  paid: number;
  balance: number;
  oldestUnpaidDate?: string | null;
};

// 미수금/미지급금현황 "전체 합계"용 — 잔액이 음수(과입금/과지급으로
// 생긴 크레딧)인 거래처를 그대로 더하면, 한 거래처의 크레딧이 다른
// 거래처가 실제로 갚아야/받아야 할 금액을 상쇄해서 합계가 실제보다
// 적게 보인다. 크레딧은 그 거래처만의 별개 문제이므로 양수 잔액만
// 더한다.
export function sumOutstandingBalance(balances: { balance: number }[]): number {
  return balances.filter((b) => b.balance > 0).reduce((sum, b) => sum + b.balance, 0);
}

// 미수금현황 목록용 — 예전엔 거래처마다 따로 조회하는 대신 전체
// 매출/전체 수금을 통째로 앱 서버로 내려받아 메모리에서 합산했는데,
// 거래가 쌓일수록 그대로 느려지는 이 코드베이스의 유일한 "진짜 무제한"
// 쿼리였다. 같은 계산(외상 주문만, 반품은 마이너스로, 거래처별 합계)을
// SQL 집계로 DB 안에서 끝내는 RPC로 옮겼다 — 이제 거래처당 합계 행만
// 받아온다(supabase/migrations/00000000000090_party_balance_rpc.sql).
export async function getAllCustomerBalances(supabase: SupabaseServerClient): Promise<PartyBalance[]> {
  const { data, error } = await supabase.rpc("get_customer_balances");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    total: Number(r.total),
    paid: Number(r.paid),
    balance: Number(r.balance),
    oldestUnpaidDate: r.oldest_unpaid_date,
  }));
}

export async function getAllSupplierBalances(supabase: SupabaseServerClient): Promise<PartyBalance[]> {
  const { data, error } = await supabase.rpc("get_supplier_balances");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    total: Number(r.total),
    paid: Number(r.paid),
    balance: Number(r.balance),
    oldestUnpaidDate: r.oldest_unpaid_date,
  }));
}

export async function getAllSubcontractorBalances(supabase: SupabaseServerClient): Promise<PartyBalance[]> {
  const { data, error } = await supabase.rpc("get_subcontractor_balances");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    total: Number(r.total),
    paid: Number(r.paid),
    balance: Number(r.balance),
  }));
}

// 외주비 정산 — 매입채무(getSupplierBalance)와 똑같은 방식: 가공비
// 누계(단가*(지시수량-반품수량), 반품으로 종료된 단계는 제외) - 지급
// 누계로 그때그때 계산한다. 전표별 FIFO 상계 대신 공정단계를 "전표"
// 취급해 같은 consumeOldestFirst를 재사용한다(날짜는 완료일 우선, 없으면
// 생산지시일).
export async function getSubcontractorBalance(supabase: SupabaseServerClient, subcontractorId: string) {
  const [steps, payments] = await Promise.all([
    fetchAllRows<{
      id: string;
      unit_cost: string | number | null;
      returned_quantity: string | number;
      status: string;
      process_name: string;
      completed_at: string | null;
      work_orders: { id: string; doc_no: number | null; order_date: string; quantity: string | number } | null;
    }>((from, to) =>
      supabase
        .from("work_order_process_steps")
        .select(
          "id, unit_cost, returned_quantity, status, process_name, completed_at, work_orders(id, doc_no, order_date, quantity)",
        )
        .eq("subcontractor_id", subcontractorId)
        .eq("assignee_kind", "subcontractor")
        .neq("status", "returned")
        .order("completed_at", { ascending: true, nullsFirst: true })
        .range(from, to),
    ),
    fetchAllRows<{ id: string; paid_at: string; amount: string | number; method: string | null; memo: string | null }>(
      (from, to) =>
        supabase
          .from("subcontractor_payments")
          .select("id, paid_at, amount, method, memo")
          .eq("subcontractor_id", subcontractorId)
          .order("paid_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
    ),
  ]);

  const feeLines = (steps ?? [])
    .filter((s) => s.work_orders && s.unit_cost != null)
    .map((s) => ({
      id: s.id,
      workOrderId: s.work_orders!.id,
      docNo: s.work_orders!.doc_no,
      processName: s.process_name,
      date: s.completed_at ? toKstDateStr(new Date(s.completed_at)) : s.work_orders!.order_date.slice(0, 10), // timestamptz 는 KST 날짜로(UTC 로 자르면 새벽 완료가 전날로 보인다)
      total: Number(s.unit_cost) * (Number(s.work_orders!.quantity) - Number(s.returned_quantity)),
    }));

  const { totalAmount: totalFees, totalPaid, balance, unpaidOrders: unpaidSteps } = computePartyBalance(
    feeLines,
    payments ?? [],
  );

  return { totalFees, totalPaid, balance, payments: payments ?? [], unpaidSteps };
}
