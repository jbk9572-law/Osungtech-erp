"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/require-platform-admin";
import type { FormState } from "@/components/form-message";

const STOCK_POLICIES = ["off", "warn", "block"] as const;

// 회사별 재고 시간축 검사 정책 — off(지금 동작 그대로) / warn(저장 허용 + 걸린 건 기록) / block(저장 거절). 새 규칙은 warn 으로 먼저 영향을 재고 나서 block 으로 올린다.
export async function setTenantStockPolicy(_prevState: FormState, formData: FormData): Promise<FormState> {
  const { isPlatformAdmin, supabase } = await requirePlatformAdmin();
  if (!isPlatformAdmin) return { error: "플랫폼 운영자만 변경할 수 있습니다." };

  const tenantId = String(formData.get("tenantId") ?? "");
  const policy = String(formData.get("policy") ?? "");
  if (!tenantId) return { error: "회사를 먼저 선택해주세요." };
  if (!STOCK_POLICIES.includes(policy as (typeof STOCK_POLICIES)[number])) return { error: "알 수 없는 정책입니다." };

  const { error } = await supabase.rpc("set_tenant_stock_policy", { p_tenant_id: tenantId, p_policy: policy });
  if (error) return { error: `변경에 실패했습니다: ${error.message}` };

  revalidatePath(`/platform-admin/${tenantId}`);
  return { success: policy === "off" ? "검사를 껐습니다(지금 동작 그대로)." : policy === "warn" ? "경고 모드로 켰습니다 — 저장은 되고 걸린 건만 기록됩니다." : "차단 모드로 켰습니다 — 재고가 모자라는 날짜의 판매는 저장되지 않습니다." };
}

// 회사별 "입고 전 판매 허용(음수 재고)" 스위치 — 켜면 재고가 모자라도 판매가 저장돼 재고가 마이너스로 쌓일 수 있다(입고 전 출고 업종용). 끌 때는 확인이 필요 없고, 켤 때는 위험을 이해했다는 확인(confirm)이 있어야 한다.
// 권한(플랫폼 운영자)은 DB 함수가 최종으로 막고, 바꾼 사실은 tenants 변경 이력에 남는다(마이그레이션 315).
export async function setTenantAllowNegativeStock(_prevState: FormState, formData: FormData): Promise<FormState> {
  const { isPlatformAdmin, supabase } = await requirePlatformAdmin();
  if (!isPlatformAdmin) return { error: "플랫폼 운영자만 변경할 수 있습니다." };

  const tenantId = String(formData.get("tenantId") ?? "");
  const allow = String(formData.get("allow") ?? "") === "1";
  if (!tenantId) return { error: "회사를 먼저 선택해주세요." };
  if (allow && formData.get("confirm") !== "1") return { error: "켜려면 \"재고가 마이너스가 될 수 있음을 이해했습니다\"에 체크해 주세요." };

  const { error } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }> }).rpc("set_tenant_allow_negative_stock", { p_tenant_id: tenantId, p_allow: allow });
  if (error) return { error: `변경에 실패했습니다: ${error.message}` };

  revalidatePath(`/platform-admin/${tenantId}`);
  return { success: allow ? "입고 전 판매를 허용했습니다 — 재고가 모자라도 판매가 저장되고, 재고가 마이너스가 될 수 있습니다." : "입고 전 판매를 껐습니다 — 재고가 모자라면 판매가 거절됩니다." };
}
