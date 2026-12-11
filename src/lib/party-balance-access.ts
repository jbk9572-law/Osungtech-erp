import { canViewPage } from "@/lib/department-page-access";
import { PARTY_BALANCE_PAGE, type PartyKind } from "@/lib/party-kind";
import type { createClient } from "@/lib/supabase/server";

/**
 * 거래처의 미수·미지급 "잔액·연체 정보"를 볼 수 있는 부서인가 — 미수금현황·미지급금현황 화면과 똑같은 부서 권한(canViewPage)이다.
 * 잔액을 읽어 화면에 보내는 모든 서버 코드(전표 입력의 요약 줄, 거래처 정보 줄, 상세 패널)가 이 함수 하나로 확인한다
 * (scripts/check-balance-access.mjs 가 잔액 함수를 쓰는 파일이 이 확인을 거치는지 검사한다).
 */
export async function canViewPartyBalance(supabase: Awaited<ReturnType<typeof createClient>>, kind: PartyKind): Promise<boolean> {
  return canViewPage(supabase, PARTY_BALANCE_PAGE[kind]);
}
