"use server";

import { revalidatePath } from "next/cache";
import { createClient, getUser } from "@/lib/supabase/server";
import type { FormState } from "@/components/form-message";
import { todayKstStr } from "@/lib/kst-date";
import { requireMutatedRow } from "@/lib/require-mutated-row";
import { notifyApprovalDocumentEvent } from "@/lib/push-notify";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { calcLocalIncomeTax, lookupIncomeTax, type WithholdingTaxBracket } from "@/lib/withholding-tax";
import { readExcelRows, cellNumber, summarize, type ImportRowError } from "@/lib/excel-import";
import { requireAdmin } from "@/lib/require-admin";

// 위치 값은 브라우저 navigator.geolocation이 넘겨준 값을 그대로 믿고
// 숫자로만 파싱한다 — 권한을 거부했거나 위치 확인에 실패한 경우 빈
// 문자열/누락으로 넘어오는데, 그때는 null로 저장해 "위치 확인 안 됨"과
// "위치를 확인했더니 회사와 멀다"를 구분할 수 있게 한다(둘 다 출퇴근
// 처리 자체는 막지 않는다 — 실내 GPS 오차나 권한 거부로 정상 근무자가
// 체크를 못 하게 되는 걸 막기 위함).
function parseCoord(formData: FormData, key: string): number | null {
  const raw = formData.get(key);
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// 출근은 찍었는데 퇴근을 아직 안 찍은 근무 기록을 날짜 상관없이 찾는다.
// 자정을 넘겨 근무하는 경우(예: 23:30 출근 → 다음날 00:30 퇴근) "오늘"
// 날짜로만 찾으면 전날 생성된 레코드를 못 찾아 퇴근 처리가 막히므로,
// clock_in_at은 있고 clock_out_at은 없는 가장 최근 레코드를 그대로
// 찾아서 쓴다(사용자당 이런 열린 레코드는 최대 1개만 있어야 정상).
async function findOpenAttendanceRecord(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data } = await supabase
    .from("attendance_records")
    .select("id, work_date, clock_in_at, clock_out_at")
    .eq("user_id", userId)
    .not("clock_in_at", "is", null)
    .is("clock_out_at", null)
    .order("work_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}

export async function clockIn(_prevState: FormState, formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return { error: "로그인이 필요합니다." };

  const lat = parseCoord(formData, "lat");
  const lng = parseCoord(formData, "lng");
  const accuracyM = parseCoord(formData, "accuracy_m");

  const today = todayKstStr();

  // 전날 퇴근 처리를 안 한 채 새로 출근을 찍으면 전날 기록이 영원히
  // clock_out_at이 비어있는 상태로 남아 근무시간 집계에서 조용히
  // 빠지게 된다 — 오늘 날짜 기록이 아니라면 먼저 그 기록부터 닫게 한다.
  const openRecord = await findOpenAttendanceRecord(supabase, user.id);
  if (openRecord && openRecord.work_date !== today) {
    return { error: "전날 퇴근 처리가 안 된 근무 기록이 있습니다. 먼저 퇴근 처리해주세요." };
  }

  const { data: existing } = await supabase
    .from("attendance_records")
    .select("id, clock_in_at")
    .eq("user_id", user.id)
    .eq("work_date", today)
    .maybeSingle();

  if (existing?.clock_in_at) {
    return { error: "이미 출근 처리되었습니다." };
  }

  const clockInFields = {
    clock_in_at: new Date().toISOString(),
    clock_in_lat: lat,
    clock_in_lng: lng,
    clock_in_accuracy_m: accuracyM,
  };
  const { error } = existing
    ? await supabase.from("attendance_records").update(clockInFields).eq("id", existing.id)
    : await supabase.from("attendance_records").insert({ user_id: user.id, work_date: today, ...clockInFields });

  if (error) return { error: `출근 처리에 실패했습니다: ${error.message}` };

  for (const path of ["/hr/attendance", "/dashboard"]) revalidatePath(path); // 메인 화면 "오늘 근태" 위젯도 같이 갱신
  return { success: "출근 처리했습니다." };
}

export async function clockOut(_prevState: FormState, formData: FormData): Promise<FormState> {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return { error: "로그인이 필요합니다." };

  const lat = parseCoord(formData, "lat");
  const lng = parseCoord(formData, "lng");
  const accuracyM = parseCoord(formData, "accuracy_m");

  const existing = await findOpenAttendanceRecord(supabase, user.id);

  if (!existing) {
    return { error: "출근 기록이 없습니다. 먼저 출근 처리해주세요." };
  }

  const { error } = await supabase
    .from("attendance_records")
    .update({
      clock_out_at: new Date().toISOString(),
      clock_out_lat: lat,
      clock_out_lng: lng,
      clock_out_accuracy_m: accuracyM,
    })
    .eq("id", existing.id);

  if (error) return { error: `퇴근 처리에 실패했습니다: ${error.message}` };

  for (const path of ["/hr/attendance", "/dashboard"]) revalidatePath(path);
  return { success: "퇴근 처리했습니다." };
}

// 휴가 신청 + 결재선을 submit_leave_request() RPC(마이그레이션 115)
// 하나로 원자적으로 만든다 — 결재선 없이 신청만 되는 반쪽 상태를
// 막는다. 기안서와 똑같이 조직도에서 고른 결재자를 그대로 결재선으로 쓴다.
export async function requestLeave(_prevState: FormState, formData: FormData): Promise<FormState> {
  const startDate = String(formData.get("start_date") ?? "");
  const endDate = String(formData.get("end_date") ?? "");
  const days = Number(formData.get("days") ?? 0);
  const leaveUnit = String(formData.get("leave_unit") ?? "full");
  const reason = String(formData.get("reason") ?? "").trim() || null;
  const approverIds = formData.getAll("approver_id").map(String).filter(Boolean);
  const referenceIds = formData.getAll("reference_id").map(String).filter(Boolean);

  if (!startDate || !endDate || !(days > 0)) {
    return { error: "기간과 일수를 올바르게 입력해주세요." };
  }
  if (endDate < startDate) {
    return { error: "종료일이 시작일보다 빠를 수 없습니다." };
  }
  if (leaveUnit !== "full" && startDate !== endDate) {
    return { error: "반차/반반차는 하루만 신청할 수 있습니다." };
  }
  if (approverIds.length === 0) {
    return { error: "결재선(승인자)을 1명 이상 지정해주세요." };
  }

  const supabase = await createClient();
  const { data: leaveId, error } = await supabase.rpc("submit_leave_request", {
    p_start_date: startDate,
    p_end_date: endDate,
    p_days: days,
    p_reason: reason,
    p_approver_ids: approverIds,
    p_reference_ids: referenceIds,
    p_leave_unit: leaveUnit,
  });

  if (error || !leaveId) {
    return { error: `신청에 실패했습니다: ${error?.message ?? "알 수 없는 오류"}` };
  }

  const { data: leaveRow } = await supabase
    .from("leave_requests")
    .select("approval_document_id")
    .eq("id", leaveId)
    .maybeSingle();
  if (leaveRow?.approval_document_id) await notifyApprovalDocumentEvent(supabase, leaveRow.approval_document_id);

  revalidatePath("/hr/attendance");
  revalidatePath("/approvals");
  return { success: "휴가를 신청했습니다. 결재 진행 상황은 전자결재 기안함에서도 확인할 수 있습니다." };
}

// 결재선이 연결된(approval_document_id가 있는) 휴가 신청은 전자결재
// 화면(/approvals/[id])에서 decide_approval_step()으로만 처리한다 — 이
// 함수는 그 인프라가 생기기 전(마이그레이션 115 이전)에 등록된 레거시
// 신청만 관리자가 직접 처리하는 경로로 남겨둔다.
export async function decideLeaveRequest(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!id || (decision !== "approved" && decision !== "rejected")) {
    return { error: "잘못된 요청입니다." };
  }

  const supabase = await createClient();
  const user = await getUser();
  const result = await supabase
    .from("leave_requests")
    .update({ status: decision, decided_at: new Date().toISOString(), decided_by: user?.id ?? null })
    .eq("id", id)
    .eq("status", "pending")
    .is("approval_document_id", null)
    .select("id");
  const mutationError = requireMutatedRow(result, {
    onError: "처리에 실패했습니다",
    onForbidden: "관리자만 처리할 수 있거나 이미 처리된 신청입니다.",
  });
  if (mutationError) return mutationError;

  revalidatePath("/hr/attendance");
  return { success: decision === "approved" ? "승인했습니다." : "반려했습니다." };
}

// 결재선이 연결된 신청을 취소할 땐, 연결된 기안 문서도 함께 회수한다 —
// 안 그러면 휴가 신청은 지워졌는데 결재자 기안함에는 "내 차례"로 계속
// 남아있는 유령 문서가 생긴다.
export async function cancelLeaveRequest(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "잘못된 요청입니다." };

  const supabase = await createClient();
  const { data: leave } = await supabase
    .from("leave_requests")
    .select("approval_document_id")
    .eq("id", id)
    .maybeSingle();

  if (leave?.approval_document_id) {
    const { error: recallError } = await supabase.rpc("recall_approval_document", {
      p_id: leave.approval_document_id,
    });
    if (recallError) {
      return { error: `취소에 실패했습니다: ${recallError.message}` };
    }
  }

  const result = await supabase.from("leave_requests").delete().eq("id", id).select("id");
  const mutationError = requireMutatedRow(result, {
    onError: "취소에 실패했습니다",
    onForbidden: "결재 대기 중인 본인 신청만 취소할 수 있습니다.",
  });
  if (mutationError) return mutationError;

  revalidatePath("/approvals");
  revalidatePath("/hr/attendance");
  return { success: "취소했습니다." };
}

// 근태 정정 신청 — 본인이 attendance_records를 직접 고치지 못하게 하고
// (부정 출퇴근 조작 방지) 휴가 신청과 같은 방식으로 결재선을 거치게
// 한다. 시:분 입력값은 work_date와 합쳐 한국 시간(KST, UTC+9 고정)
// 기준 시각으로 만든다 — 이 시스템은 한국에서만 쓰이므로 오프셋을
// +09:00으로 고정해도 안전하다(kst-date.ts의 다른 헬퍼들과 같은 전제).
export async function requestAttendanceCorrection(_prevState: FormState, formData: FormData): Promise<FormState> {
  const workDate = String(formData.get("work_date") ?? "");
  const clockInTime = String(formData.get("clock_in_time") ?? "").trim();
  const clockOutTime = String(formData.get("clock_out_time") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  const approverIds = formData.getAll("approver_id").map(String).filter(Boolean);
  const referenceIds = formData.getAll("reference_id").map(String).filter(Boolean);

  if (!workDate) {
    return { error: "정정할 날짜를 입력해주세요." };
  }
  if (!clockInTime && !clockOutTime) {
    return { error: "정정할 출근 또는 퇴근 시간을 하나 이상 입력해주세요." };
  }
  if (!reason) {
    return { error: "정정 사유를 입력해주세요." };
  }
  if (approverIds.length === 0) {
    return { error: "결재선(승인자)을 1명 이상 지정해주세요." };
  }

  const requestedClockInAt = clockInTime ? new Date(`${workDate}T${clockInTime}:00+09:00`).toISOString() : null;
  const requestedClockOutAt = clockOutTime ? new Date(`${workDate}T${clockOutTime}:00+09:00`).toISOString() : null;

  const supabase = await createClient();
  const { data: requestId, error } = await supabase.rpc("submit_attendance_correction", {
    p_work_date: workDate,
    p_requested_clock_in_at: requestedClockInAt,
    p_requested_clock_out_at: requestedClockOutAt,
    p_reason: reason,
    p_approver_ids: approverIds,
    p_reference_ids: referenceIds,
  });

  if (error || !requestId) {
    return { error: `신청에 실패했습니다: ${error?.message ?? "알 수 없는 오류"}` };
  }

  const { data: correctionRow } = await supabase
    .from("attendance_correction_requests")
    .select("approval_document_id")
    .eq("id", requestId)
    .maybeSingle();
  if (correctionRow?.approval_document_id) {
    await notifyApprovalDocumentEvent(supabase, correctionRow.approval_document_id);
  }

  revalidatePath("/hr/attendance");
  revalidatePath("/approvals");
  return { success: "근태 정정을 신청했습니다. 결재 진행 상황은 전자결재 기안함에서도 확인할 수 있습니다." };
}

// 정정 신청 취소 — 연결된 기안 문서도 함께 회수한다(cancelLeaveRequest와
// 같은 이유).
export async function cancelAttendanceCorrection(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "잘못된 요청입니다." };

  const supabase = await createClient();
  const { data: request } = await supabase
    .from("attendance_correction_requests")
    .select("approval_document_id")
    .eq("id", id)
    .maybeSingle();

  if (request?.approval_document_id) {
    const { error: recallError } = await supabase.rpc("recall_approval_document", {
      p_id: request.approval_document_id,
    });
    if (recallError) {
      return { error: `취소에 실패했습니다: ${recallError.message}` };
    }
  }

  const result = await supabase.from("attendance_correction_requests").delete().eq("id", id).select("id");
  const mutationError = requireMutatedRow(result, {
    onError: "취소에 실패했습니다",
    onForbidden: "결재 대기 중인 본인 신청만 취소할 수 있습니다.",
  });
  if (mutationError) return mutationError;

  revalidatePath("/approvals");
  revalidatePath("/hr/attendance");
  return { success: "취소했습니다." };
}

export async function setLeaveBalance(_prevState: FormState, formData: FormData): Promise<FormState> {
  const userId = String(formData.get("user_id") ?? "");
  const year = Number(formData.get("year") ?? 0);
  const totalDays = Number(formData.get("total_days") ?? NaN);

  if (!userId || !year || !Number.isFinite(totalDays) || totalDays < 0) {
    return { error: "값을 올바르게 입력해주세요." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("leave_balances")
    .upsert(
      { user_id: userId, year, total_days: totalDays, updated_at: new Date().toISOString() },
      { onConflict: "user_id,year" },
    );

  if (error) return { error: `저장에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/leave-balances");
  revalidatePath("/hr/attendance");
  return { success: "저장했습니다." };
}

// 연차 신청이 잔여일수 부족으로 막혔을 때(submit_leave_request의 하드
// 블록), 관리자가 사유와 함께 추가 연차를 부여한다. setLeaveBalance처럼
// 총일수를 덮어쓰는 게 아니라 기존 총일수에 더하는 증분형이고, 누가
// 언제 왜 부여했는지가 leave_grants에 이력으로 남는다.
export async function grantExtraLeave(_prevState: FormState, formData: FormData): Promise<FormState> {
  const userId = String(formData.get("user_id") ?? "");
  const year = Number(formData.get("year") ?? 0);
  const days = Number(formData.get("days") ?? NaN);
  const reason = String(formData.get("reason") ?? "").trim();

  if (!userId || !year || !Number.isFinite(days) || days <= 0) {
    return { error: "부여할 일수를 올바르게 입력해주세요." };
  }
  if (!reason) {
    return { error: "부여 사유를 입력해주세요." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("grant_extra_leave", {
    p_user_id: userId,
    p_year: year,
    p_days: days,
    p_reason: reason,
  });

  if (error) return { error: `부여에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/leave-balances");
  revalidatePath("/hr/attendance");
  return { success: `${days}일을 추가로 부여했습니다.` };
}

// 연차 자동 계산(leave-accrual.ts)의 유일한 입력값. profiles.hire_date를
// 저장만 하면 연차관리 화면이 그 값으로 법정 연차/사용촉진 시점을 다시
// 계산해 보여준다 — 여기서는 날짜 형식 검증만 하고 계산은 하지 않는다.
export async function setHireDate(_prevState: FormState, formData: FormData): Promise<FormState> {
  const userId = String(formData.get("user_id") ?? "");
  const hireDate = String(formData.get("hire_date") ?? "");

  if (!userId) return { error: "잘못된 요청입니다." };
  if (hireDate && !/^\d{4}-\d{2}-\d{2}$/.test(hireDate)) {
    return { error: "입사일 형식이 올바르지 않습니다." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ hire_date: hireDate || null })
    .eq("id", userId);

  if (error) return { error: `저장에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/leave-balances");
  return { success: "저장했습니다." };
}

// 연차 사용촉진(근로기준법 61조) 1차/2차 통지를 보냈다는 기록을 남긴다.
// 실제 통지 문구·발송 채널은 이 기능의 책임이 아니고(직접 서면·메신저 등
// 회사가 이미 쓰는 방법으로 통지), "언제 누구에게 잔여 며칠을 통지했다"는
// 증빙만 저장한다 — 미사용 연차수당 지급 의무를 면하려면 이 통지 자체가
// 요건이라 이력이 남아야 한다.
export async function sendLeavePromotionNotice(_prevState: FormState, formData: FormData): Promise<FormState> {
  const userId = String(formData.get("user_id") ?? "");
  const year = Number(formData.get("year") ?? 0);
  const stage = Number(formData.get("stage") ?? 0);
  const remainingDays = Number(formData.get("remaining_days") ?? NaN);

  if (!userId || !year || (stage !== 1 && stage !== 2) || !Number.isFinite(remainingDays)) {
    return { error: "잘못된 요청입니다." };
  }

  const supabase = await createClient();
  const user = await getUser();
  const { error } = await supabase.from("leave_promotion_notices").upsert(
    {
      user_id: userId,
      year,
      stage,
      remaining_days: remainingDays,
      sent_by: user?.id ?? null,
      sent_at: new Date().toISOString(),
    },
    { onConflict: "user_id,year,stage" },
  );

  if (error) return { error: `저장에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/leave-balances");
  return { success: `${stage}차 촉진 통지를 발송 처리했습니다.` };
}

// 급여계산 1차 범위 — 4대보험 공제까지만 계산한다. 소득세/지방소득세
// 원천징수(국세청 간이세액표)는 부양가족 수 등 별도 정보가 필요한
// 영역이라 이번 범위에서 뺐다(화면에 "소득세 별도" 명시).
export async function setPayrollRateSettings(_prevState: FormState, formData: FormData): Promise<FormState> {
  const year = Number(formData.get("year") ?? 0);
  const minWageHourly = Number(formData.get("min_wage_hourly") ?? NaN);
  const nationalPensionRate = Number(formData.get("national_pension_rate") ?? NaN);
  const healthInsuranceRate = Number(formData.get("health_insurance_rate") ?? NaN);
  const longTermCareRate = Number(formData.get("long_term_care_rate") ?? NaN);
  const employmentInsuranceRate = Number(formData.get("employment_insurance_rate") ?? NaN);
  const lastConfirmedAt = String(formData.get("last_confirmed_at") ?? "").trim() || null;
  const sourceNote = String(formData.get("source_note") ?? "").trim() || null;

  if (
    !year ||
    [minWageHourly, nationalPensionRate, healthInsuranceRate, longTermCareRate, employmentInsuranceRate].some(
      (v) => !Number.isFinite(v) || v < 0,
    )
  ) {
    return { error: "값을 올바르게 입력해주세요." };
  }

  const supabase = await createClient();
  const user = await getUser();
  const { error } = await supabase.from("payroll_rate_settings").upsert(
    {
      year,
      min_wage_hourly: minWageHourly,
      national_pension_rate: nationalPensionRate,
      health_insurance_rate: healthInsuranceRate,
      long_term_care_rate: longTermCareRate,
      employment_insurance_rate: employmentInsuranceRate,
      last_confirmed_at: lastConfirmedAt,
      source_note: sourceNote,
      updated_at: new Date().toISOString(),
      updated_by: user?.id ?? null,
    },
    { onConflict: "tenant_id,year,is_demo" },
  );

  if (error) return { error: `저장에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/payroll");
  return { success: "요율을 저장했습니다." };
}

export async function setEmployeePaySetting(_prevState: FormState, formData: FormData): Promise<FormState> {
  const userId = String(formData.get("user_id") ?? "");
  const monthlyBasePay = Number(formData.get("monthly_base_pay") ?? NaN);
  const dependentsCount = Number(formData.get("dependents_count") ?? NaN);

  if (
    !userId ||
    !Number.isFinite(monthlyBasePay) ||
    monthlyBasePay < 0 ||
    !Number.isInteger(dependentsCount) ||
    dependentsCount < 1
  ) {
    return { error: "값을 올바르게 입력해주세요(부양가족 수는 본인 포함 1 이상 정수)." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("employee_pay_settings").upsert(
    {
      user_id: userId,
      monthly_base_pay: monthlyBasePay,
      dependents_count: dependentsCount,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );

  if (error) return { error: `저장에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/payroll");
  return { success: "저장했습니다." };
}

// 4대보험 계산 기준(gross)에서 순수 급여/공제 항목만 다시 계산한다 —
// generatePayroll(새로 생성)과 setPayslipBonus(성과금/특별상여금 수정)가
// 똑같은 계산식을 각자 들고 있으면 나중에 하나만 고치고 잊어버리기
// 쉬우므로 하나로 모은다. 소득세는 4대보험처럼 %가 아니라 간이세액표
// 조회(withholding-tax.ts)로 구한다.
function calcPayslipAmounts(
  basePay: number,
  bonusPerformance: number,
  bonusSpecial: number,
  rates: {
    national_pension_rate: number;
    health_insurance_rate: number;
    long_term_care_rate: number;
    employment_insurance_rate: number;
  },
  dependentsCount: number,
  taxBrackets: WithholdingTaxBracket[],
) {
  const gross = basePay + bonusPerformance + bonusSpecial;
  const pension = Math.round(gross * Number(rates.national_pension_rate));
  const health = Math.round(gross * Number(rates.health_insurance_rate));
  const longTermCare = Math.round(health * Number(rates.long_term_care_rate));
  const employment = Math.round(gross * Number(rates.employment_insurance_rate));
  const incomeTax = lookupIncomeTax(taxBrackets, gross, dependentsCount);
  const localIncomeTax = calcLocalIncomeTax(incomeTax);
  const totalDeduction = pension + health + longTermCare + employment + incomeTax + localIncomeTax;
  return {
    gross,
    pension,
    health,
    longTermCare,
    employment,
    incomeTax,
    localIncomeTax,
    totalDeduction,
    netPay: gross - totalDeduction,
  };
}

// 급여명세 생성 — 이미 확정(confirmed)된 명세는 덮어쓰지 않는다(급여
// 지급 후 요율이나 기본급이 바뀌어도 지난달 확정 명세는 그대로 유지).
// 이미 초안이 있는 상태에서 다시 생성하면(기본급이 바뀌었을 때 등) 그
// 초안에 이미 입력해둔 성과금/특별상여금은 0으로 날리지 않고 그대로
// 이어받아 재계산한다.
export async function generatePayroll(_prevState: FormState, formData: FormData): Promise<FormState> {
  const payMonth = String(formData.get("pay_month") ?? "");
  if (!/^\d{4}-\d{2}$/.test(payMonth)) {
    return { error: "급여월을 올바르게 선택해주세요." };
  }
  const rateYear = Number(payMonth.slice(0, 4));

  const supabase = await createClient();
  const [{ data: rates }, { data: paySettings }, { data: existing }, { data: leaveBalances }, leaveUsedRows, taxBrackets] =
    await Promise.all([
      supabase.from("payroll_rate_settings").select("*").eq("year", rateYear).maybeSingle(),
      supabase.from("employee_pay_settings").select("user_id, monthly_base_pay, dependents_count"),
      supabase
        .from("payslips")
        .select("user_id, status, bonus_performance, bonus_special")
        .eq("pay_month", payMonth),
      supabase.from("leave_balances").select("user_id, total_days").eq("year", rateYear),
      fetchAllRows<{ user_id: string; days: number }>((from, to) =>
        supabase
          .from("leave_requests")
          .select("user_id, days")
          .eq("status", "approved")
          .gte("start_date", `${rateYear}-01-01`)
          .lte("start_date", `${rateYear}-12-31`)
          .range(from, to).order("id", { ascending: true }),
      ),
      fetchAllRows<WithholdingTaxBracket>((from, to) =>
        supabase.from("withholding_tax_brackets").select("*").order("salary_from").range(from, to),
      ),
    ]);

  if (!rates) {
    return { error: `${rateYear}년 급여 요율이 설정되지 않았습니다. 위 "${rateYear}년 급여 기준"에서 먼저 등록해주세요.` };
  }
  if (!paySettings || paySettings.length === 0) {
    return { error: '등록된 직원 급여정보가 없습니다. 위 "직원 급여정보"에서 먼저 등록해주세요.' };
  }

  const confirmedUserIds = new Set((existing ?? []).filter((p) => p.status === "confirmed").map((p) => p.user_id));
  const existingBonusByUser = new Map(
    (existing ?? []).map((p) => [p.user_id, { performance: Number(p.bonus_performance), special: Number(p.bonus_special) }]),
  );
  const leaveTotalByUser = new Map((leaveBalances ?? []).map((b) => [b.user_id, Number(b.total_days)]));
  const leaveUsedByUser = new Map<string, number>();
  for (const row of leaveUsedRows) {
    leaveUsedByUser.set(row.user_id, (leaveUsedByUser.get(row.user_id) ?? 0) + Number(row.days));
  }

  const rows = paySettings
    .filter((p) => !confirmedUserIds.has(p.user_id))
    .map((p) => {
      const basePay = Number(p.monthly_base_pay);
      const dependentsCount = Number(p.dependents_count ?? 1);
      const carriedBonus = existingBonusByUser.get(p.user_id) ?? { performance: 0, special: 0 };
      const amounts = calcPayslipAmounts(
        basePay,
        carriedBonus.performance,
        carriedBonus.special,
        rates,
        dependentsCount,
        taxBrackets,
      );
      return {
        user_id: p.user_id,
        pay_month: payMonth,
        base_pay: basePay,
        gross_pay: amounts.gross,
        bonus_performance: carriedBonus.performance,
        bonus_special: carriedBonus.special,
        pension_deduction: amounts.pension,
        health_deduction: amounts.health,
        long_term_care_deduction: amounts.longTermCare,
        employment_deduction: amounts.employment,
        income_tax_deduction: amounts.incomeTax,
        local_income_tax_deduction: amounts.localIncomeTax,
        total_deduction: amounts.totalDeduction,
        net_pay: amounts.netPay,
        rate_year: rateYear,
        status: "draft",
        annual_leave_total: leaveTotalByUser.get(p.user_id) ?? null,
        annual_leave_used: leaveUsedByUser.get(p.user_id) ?? 0,
      };
    });

  if (rows.length === 0) {
    return { error: "생성할 대상이 없습니다(전원 이미 확정됨)." };
  }

  const { error } = await supabase.from("payslips").upsert(rows, { onConflict: "user_id,pay_month" });
  if (error) return { error: `생성에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/payroll");
  return { success: `${rows.length}건의 급여명세(초안)를 생성했습니다.`, redirectTo: `/hr/payroll?pay_month=${payMonth}` };
}

// 성과금/특별상여금은 기본급처럼 매월 고정값이 아니라 급여명세를 생성한
// "뒤에" 그 달 실적을 보고 채워 넣는 값이라, 직원 급여정보 설정이 아니라
// 각 급여명세 행에서 바로 수정하게 한다. 확정된 명세는 RLS(update
// admin만 + status 체크 없음, 대신 여기서 draft만 허용)와 무관하게
// 이미 지급된 값이 바뀌면 안 되므로 초안일 때만 허용한다.
export async function setPayslipBonus(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  const bonusPerformance = Number(formData.get("bonus_performance") ?? NaN);
  const bonusSpecial = Number(formData.get("bonus_special") ?? NaN);
  if (!id) return { error: "잘못된 요청입니다." };
  if (![bonusPerformance, bonusSpecial].every((v) => Number.isFinite(v) && v >= 0)) {
    return { error: "값을 올바르게 입력해주세요." };
  }

  const supabase = await createClient();
  const { data: payslip } = await supabase
    .from("payslips")
    .select("user_id, base_pay, status, rate_year")
    .eq("id", id)
    .maybeSingle();
  if (!payslip) return { error: "급여명세를 찾을 수 없습니다." };
  if (payslip.status !== "draft") return { error: "확정된 급여명세는 수정할 수 없습니다." };

  const [{ data: rates }, { data: paySetting }, taxBrackets] = await Promise.all([
    supabase.from("payroll_rate_settings").select("*").eq("year", payslip.rate_year).maybeSingle(),
    supabase.from("employee_pay_settings").select("dependents_count").eq("user_id", payslip.user_id).maybeSingle(),
    fetchAllRows<WithholdingTaxBracket>((from, to) =>
      supabase.from("withholding_tax_brackets").select("*").order("salary_from").range(from, to),
    ),
  ]);
  if (!rates) return { error: `${payslip.rate_year}년 급여 요율을 찾을 수 없습니다.` };

  const amounts = calcPayslipAmounts(
    Number(payslip.base_pay),
    bonusPerformance,
    bonusSpecial,
    rates,
    Number(paySetting?.dependents_count ?? 1),
    taxBrackets,
  );
  const result = await supabase
    .from("payslips")
    .update({
      bonus_performance: bonusPerformance,
      bonus_special: bonusSpecial,
      gross_pay: amounts.gross,
      pension_deduction: amounts.pension,
      health_deduction: amounts.health,
      long_term_care_deduction: amounts.longTermCare,
      employment_deduction: amounts.employment,
      income_tax_deduction: amounts.incomeTax,
      local_income_tax_deduction: amounts.localIncomeTax,
      total_deduction: amounts.totalDeduction,
      net_pay: amounts.netPay,
    })
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  const mutationError = requireMutatedRow(result, {
    onError: "저장에 실패했습니다",
    onForbidden: "관리자만 처리할 수 있거나 이미 확정된 명세입니다.",
  });
  if (mutationError) return mutationError;

  revalidatePath("/hr/payroll");
  return { success: "성과금/특별상여금을 반영했습니다." };
}

export async function confirmPayslip(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "잘못된 요청입니다." };

  const supabase = await createClient();
  const user = await getUser();
  const result = await supabase
    .from("payslips")
    .update({ status: "confirmed", confirmed_at: new Date().toISOString(), confirmed_by: user?.id ?? null })
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  const mutationError = requireMutatedRow(result, {
    onError: "확정에 실패했습니다",
    onForbidden: "관리자만 처리할 수 있거나 이미 확정된 명세입니다.",
  });
  if (mutationError) return mutationError;

  revalidatePath("/hr/payroll");
  return { success: "급여명세를 확정했습니다." };
}

// 간이세액표 구간 하나를 관리자가 직접 추가/수정한다. 표 자체(실제
// 세액 숫자)는 국세청 고시값을 그대로 옮겨 적는 것이라 여기서 값을
// 추측하지 않는다 — withholding-tax.ts 상단 주석 참고. salary_to를
// 비우면 "그 이상 전부"인 최고 구간으로 저장한다.
export async function upsertWithholdingBracket(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "") || null;
  const salaryFrom = Number(formData.get("salary_from") ?? NaN);
  const salaryToRaw = String(formData.get("salary_to") ?? "").trim();
  const salaryTo = salaryToRaw === "" ? null : Number(salaryToRaw);

  if (!Number.isFinite(salaryFrom) || salaryFrom < 0) {
    return { error: "월급여 구간 시작값을 올바르게 입력해주세요." };
  }
  if (salaryTo !== null && (!Number.isFinite(salaryTo) || salaryTo <= salaryFrom)) {
    return { error: "월급여 구간 끝값은 시작값보다 커야 합니다(비우면 상한 없음)." };
  }

  const dependents: Record<string, number> = {};
  for (let n = 1; n <= 11; n++) {
    const v = Number(formData.get(`dependents_${n}`) ?? NaN);
    if (!Number.isFinite(v) || v < 0) {
      return { error: `부양가족 ${n}명 세액을 올바르게 입력해주세요.` };
    }
    dependents[`dependents_${n}`] = v;
  }

  const supabase = await createClient();
  const user = await getUser();
  const payload = {
    salary_from: salaryFrom,
    salary_to: salaryTo,
    ...dependents,
    updated_at: new Date().toISOString(),
    updated_by: user?.id ?? null,
  };

  const { error } = id
    ? await supabase.from("withholding_tax_brackets").update(payload).eq("id", id)
    : await supabase.from("withholding_tax_brackets").insert(payload);

  if (error) return { error: `저장에 실패했습니다: ${error.message}` };

  revalidatePath("/hr/payroll");
  return { success: "간이세액표 구간을 저장했습니다." };
}

export async function deleteWithholdingBracket(_prevState: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "잘못된 요청입니다." };

  const supabase = await createClient();
  const result = await supabase.from("withholding_tax_brackets").delete().eq("id", id).select("id");
  const mutationError = requireMutatedRow(result, {
    onError: "삭제에 실패했습니다",
    onForbidden: "관리자만 삭제할 수 있습니다.",
  });
  if (mutationError) return mutationError;

  revalidatePath("/hr/payroll");
  return { success: "삭제했습니다." };
}

// 엑셀 일괄 업로드 — 표 전체를 이번에 올린 내용으로 통째로 교체한다.
// 직원 엑셀 일괄등록처럼 행별 upsert가 아니라 delete-then-insert인
// 이유: 이 표는 "이름/아이디로 식별되는 각각의 레코드"가 아니라 국세청이
// 통째로 갱신해서 배포하는 하나의 표 스냅샷이라, 새로 올린 파일이 곧
// 새 정답 전체를 의미한다 — 기존 구간과 병합할 이유가 없다.
export async function importWithholdingBracketsExcel(_prevState: FormState, formData: FormData): Promise<FormState> {
  const { supabase, isAdmin } = await requireAdmin();
  if (!isAdmin) return { error: "관리자만 일괄 업로드할 수 있습니다." };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "엑셀 파일을 선택해주세요." };
  }

  let excelRows: Awaited<ReturnType<typeof readExcelRows>>;
  try {
    excelRows = await readExcelRows(file);
  } catch {
    return { error: "엑셀 파일을 읽을 수 없습니다. .xlsx 파일인지 확인해주세요." };
  }
  if (excelRows.length === 0) {
    return { error: "엑셀에 데이터 행이 없습니다." };
  }

  type BracketInsertRow = {
    salary_from: number;
    salary_to: number | null;
    dependents_1: number;
    dependents_2: number;
    dependents_3: number;
    dependents_4: number;
    dependents_5: number;
    dependents_6: number;
    dependents_7: number;
    dependents_8: number;
    dependents_9: number;
    dependents_10: number;
    dependents_11: number;
  };
  const errors: ImportRowError[] = [];
  const rows: BracketInsertRow[] = [];
  for (let i = 0; i < excelRows.length; i++) {
    const rowNum = i + 2;
    const row = excelRows[i];
    const salaryFrom = cellNumber(row, "월급여이상");
    const salaryTo = cellNumber(row, "월급여미만");
    if (salaryFrom === null) {
      errors.push({ row: rowNum, reason: "월급여(이상) 값이 없습니다." });
      continue;
    }
    const dependents: number[] = [];
    let rowValid = true;
    for (let n = 1; n <= 11; n++) {
      const v = cellNumber(row, `${n}명`);
      if (v === null) {
        errors.push({ row: rowNum, reason: `부양가족 ${n}명 칸 값이 없습니다.` });
        rowValid = false;
        break;
      }
      dependents.push(v);
    }
    if (!rowValid) continue;
    rows.push({
      salary_from: salaryFrom,
      salary_to: salaryTo,
      dependents_1: dependents[0],
      dependents_2: dependents[1],
      dependents_3: dependents[2],
      dependents_4: dependents[3],
      dependents_5: dependents[4],
      dependents_6: dependents[5],
      dependents_7: dependents[6],
      dependents_8: dependents[7],
      dependents_9: dependents[8],
      dependents_10: dependents[9],
      dependents_11: dependents[10],
    });
  }

  if (rows.length === 0) {
    return { error: `가져올 수 있는 행이 없습니다. ${errors[0]?.reason ?? ""}` };
  }

  const { error: deleteError } = await supabase.from("withholding_tax_brackets").delete().gte("salary_from", 0);
  if (deleteError) return { error: `기존 표 삭제에 실패했습니다: ${deleteError.message}` };

  const { error: insertError } = await supabase.from("withholding_tax_brackets").insert(rows);
  if (insertError) return { error: `업로드에 실패했습니다: ${insertError.message}` };

  revalidatePath("/hr/payroll");
  return summarize(excelRows.length, rows.length, errors);
}
