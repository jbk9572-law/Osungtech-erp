import { RegistrationModalShell } from "@/components/erp/registration-modal-shell";
import PayslipPrintPage from "@/app/(dashboard)/hr/payroll/[id]/print/page";
import { resolveBackHref } from "@/lib/list-return";

// 급여명세서 인쇄 — 목록·상세에서 눌러도 새 탭이 아니라 모달로 뜬다(다른 인쇄 화면과 같은 방식).
// 보기 전용이라 X로 닫으면 상세로 되돌아가지 않고 목록까지 닫는다.
export default async function InterceptedPayslipPrintPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ back?: string }>;
}) {
  const { back } = await props.searchParams;
  return (
    <RegistrationModalShell closeHref={resolveBackHref("/hr/payroll", back)}>
      <PayslipPrintPage {...props} />
    </RegistrationModalShell>
  );
}
