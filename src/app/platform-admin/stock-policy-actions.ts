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
