import { reimbursementIdentity } from "@/features/finance/reimbursement-auth";
import { measureServerRead } from "@/lib/measure-server-read";
import { registeredMemberCount } from "@/lib/peopleon/registered-member-count";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  const viewer = await reimbursementIdentity().catch(() => null);
  if (!viewer) return new Response(null, { status: 401, headers });
  const result = await measureServerRead("dashboard-members", () => registeredMemberCount(viewer.organization_id));
  if (!result) return new Response(null, { status: 503, headers });
  return Response.json(result, { headers });
}
