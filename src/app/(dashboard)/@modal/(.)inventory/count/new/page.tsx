import { RegistrationModalShell } from "@/components/erp/registration-modal-shell";
import NewInventoryCountPage from "@/app/(dashboard)/inventory/count/new/page";

export default async function InterceptedNewInventoryCountPage(props: { searchParams: Promise<{ warehouseId?: string }> }) {
  return (
    <RegistrationModalShell size="xl" closeHref="/inventory/count">
      <NewInventoryCountPage {...props} />
    </RegistrationModalShell>
  );
}
