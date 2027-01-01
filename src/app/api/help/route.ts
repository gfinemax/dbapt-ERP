import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { indexFor } from "@/app/help/repository";

export async function GET() {
  const actor = await reimbursementIdentity();
  if (!actor?.active) return new Response(null,{status:401});
  return Response.json(await indexFor(actor),{headers:{"Cache-Control":"private, no-store"}});
}
