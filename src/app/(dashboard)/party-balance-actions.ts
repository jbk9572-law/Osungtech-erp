"use server";

import { createClient, getUser } from "@/lib/supabase/server";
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
  const r = kind === "supplier" ? await getSupplierBalance(supabase, partyId) : await getCustomerBalance(supabase, partyId);
  const unpaid = r.unpaidOrders ?? [];
  const overdueDays = unpaid.reduce((m, o) => Math.max(m, o.daysOverdue ?? 0), 0);
  return { balance: r.balance, overdueDays, unpaidCount: unpaid.length };
}
