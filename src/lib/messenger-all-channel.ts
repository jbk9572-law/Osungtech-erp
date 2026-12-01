import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

// 그룹웨어 메신저 "전체" 채널을 찾고, 없으면 만든다 — 세션 없는 크론(admin 클라이언트)이 시스템봇 알림을 올릴 때 쓰는 공용 조회.
// 안전재고·할일·미수금 알림(messenger-system-alerts)과 데이터 점검 알림(data-check-alert)이 같은 함수를 쓴다.
export async function resolveAllChannel(admin: AdminClient, tenantId: string, isDemo: boolean): Promise<string | null> {
  const { data: existing } = await admin
    .from("messenger_channels")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("is_demo", isDemo)
    .eq("type", "all")
    .maybeSingle();
  if (existing?.id) return existing.id;
  const { data: created, error } = await admin
    .from("messenger_channels")
    .insert({ tenant_id: tenantId, is_demo: isDemo, type: "all" })
    .select("id")
    .single();
  if (error) console.error("전체 채널 생성 실패:", error.message);
  return created?.id ?? null;
}
