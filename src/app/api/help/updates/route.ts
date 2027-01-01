import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { newsFor } from "@/app/help/news";

export async function GET() {
  const actor=await reimbursementIdentity();
  if(!actor?.active) return new Response(null,{status:401});
  const count=(await newsFor(actor)).filter(item=>item.unread).length;
  return Response.json({count},{headers:{"Cache-Control":"private, no-store"}});
}
