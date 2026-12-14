import { ApprovalProvider } from "@/components/approval-navigation";
import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";

export default async function ApprovalLayout({ children }: { children: React.ReactNode }) {
  const viewer = await reimbursementIdentity().catch(() => null);
  return <ApprovalProvider permissions={viewer?.permissions ?? []}>{children}</ApprovalProvider>;
}
