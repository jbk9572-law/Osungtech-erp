"use server";

import { createClient, getUser } from "@/lib/supabase/server";
import { canViewPage } from "@/lib/department-page-access";
import { getCustomerBalance, getSupplierBalance } from "@/lib/ar-ap";

export type PartyBalanceSummary = { balance: number; overdueDays: number; unpaidCount: number };

/**
 * 전표 입력 중 거래처를 고르면 보여 주는 한 줄 요약(미수·미지급 잔액, 가장 오래된 미결제 전표의 경과일).
 * 계산은 거래처 상세와 같은 lib/ar-ap.ts 를 그대로 쓴다(저장값 = 계산값). RLS 로 내 회사 거래처만 읽힌다.
 */
export async function fetchPartyBalanceSummary(kind: "supplier" | "customer", partyId: string): Promise<PartyBalanceSummary | null> {
  if (!partyId) return null;
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  // 부서별 "잔액·연체 정보 보기" 권한(/receivables·/payables)을 거래처 화면과 똑같이 따른다 — 권한이 없으면 요약 줄은 비워 둔다.
  if (!(await canViewPage(supabase, kind === "supplier" ? "/payables" : "/receivables"))) return null;
  const r = kind === "supplier" ? await getSupplierBalance(supabase, partyId) : await getCustomerBalance(supabase, partyId);
  const unpaid = r.unpaidOrders ?? [];
  const overdueDays = unpaid.reduce((m, o) => Math.max(m, o.daysOverdue ?? 0), 0);
  return { balance: r.balance, overdueDays, unpaidCount: unpaid.length };
}
