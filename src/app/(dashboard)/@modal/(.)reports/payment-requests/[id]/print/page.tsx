import { RegistrationModalShell } from "@/components/erp/registration-modal-shell";
import PaymentRequestPrintPage from "@/app/(dashboard)/reports/payment-requests/[id]/print/page";
import { resolveBackHref } from "@/lib/list-return";

// 지급결의양식 인쇄 — 목록·상세에서 눌러도 새 탭이 아니라 모달로 뜬다(다른 인쇄 화면과 같은 방식).
// 보기 전용이라 X로 닫으면 상세로 되돌아가지 않고 목록까지 닫는다.
export default async function InterceptedPaymentRequestPrintPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ back?: string }>;
}) {
  const { back } = await props.searchParams;
  return (
    <RegistrationModalShell closeHref={resolveBackHref("/reports/payment-requests", back)}>
      <PaymentRequestPrintPage {...props} />
    </RegistrationModalShell>
  );
}
