"use server";

import { createClient, getUser } from "@/lib/supabase/server";
import { getCustomerBalance, getSubcontractorBalance, getSupplierBalance } from "@/lib/ar-ap";
import { PARTY_BALANCE_PAGE, type PartyKind } from "@/lib/party-kind";
import { canViewPage } from "@/lib/department-page-access";

// 미수금/미지급금현황 오른쪽 상세 패널 — 고른 거래처 한 곳의 연락처·결제조건·미결제 전표(오래된 순)·최근 수금(지급)만 불러온다.
// 목록은 거래처별 합계만 갖고 있고, 전표 단위 내역은 이 한 곳 분량만 그때그때 가져온다(응답속도 기준).
// 화면 접근 권한이 없는 부서가 서버 액션 주소로 직접 호출해도 못 보게 화면과 같은 권한(canViewPage)을 확인한다.
export type BalanceDetail = {
  representativeName: string | null;
  phone: string | null;
  paymentTerms: string | null;
  total: number;
  paid: number;
  balance: number;
  unpaid: { id: string; docNo: number | null; date: string; outstanding: number; daysOverdue: number }[];
  payments: { id: string; paidAt: string; amount: number; method: string | null }[];
};

export async function loadBalanceDetail(kind: PartyKind, partyId: string): Promise<BalanceDetail | null> {
  if ((kind !== "customer" && kind !== "supplier" && kind !== "subcontractor") || !partyId || !(await getUser())) return null;
  try {
    const supabase = await createClient();
    if (!(await canViewPage(supabase, PARTY_BALANCE_PAGE[kind]))) return null;
    // 하청업체는 대표·결제조건 칸이 없어 담당자·연락처만 읽는다(담당자는 대표 자리에 보인다).
    const profile =
      kind === "subcontractor"
        ? supabase.from("subcontractors").select("contact_name, phone").eq("id", partyId).maybeSingle().then((r) => ({ representativeName: r.data?.contact_name ?? null, phone: r.data?.phone ?? null, paymentTerms: null as string | null }))
        : supabase
            .from(kind === "customer" ? "customers" : "suppliers")
            .select("representative_name, phone, payment_terms")
            .eq("id", partyId)
            .maybeSingle()
            .then((r) => ({ representativeName: r.data?.representative_name ?? null, phone: r.data?.phone ?? null, paymentTerms: r.data?.payment_terms ?? null }));
    const [bal, party] = await Promise.all([
      kind === "customer" ? getCustomerBalance(supabase, partyId) : kind === "supplier" ? getSupplierBalance(supabase, partyId) : getSubcontractorBalance(supabase, partyId),
      profile,
    ]);
    const total = "totalSales" in bal ? bal.totalSales : "totalPurchases" in bal ? bal.totalPurchases : bal.totalFees;
    const unpaidList = "unpaidOrders" in bal ? bal.unpaidOrders : bal.unpaidSteps;
    return {
      representativeName: party.representativeName,
      phone: party.phone,
      paymentTerms: party.paymentTerms,
      total,
      paid: bal.totalPaid,
      balance: bal.balance,
      unpaid: [...unpaidList]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((o) => ({ id: o.id, docNo: o.docNo ?? null, date: o.date, outstanding: o.outstanding, daysOverdue: o.daysOverdue })),
      payments: [...bal.payments]
        .sort((a, b) => b.paid_at.localeCompare(a.paid_at))
        .slice(0, 3)
        .map((p) => ({ id: p.id, paidAt: p.paid_at, amount: Number(p.amount), method: p.method })),
    };
  } catch {
    return null;
  }
}
