import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { readPendingWithdrawals } from "@/features/finance/expense-pending-withdrawals";

// Keep the background badge off the serial Server Action queue used by the editor.
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  let actor;
  try {
    actor = await requireExpenseActor();
  } catch {
    return new Response(null, { status: 403, headers });
  }
  try {
    const rows = new URL(request.url).searchParams.get("rows") === "1";
    return Response.json(await readPendingWithdrawals(actor.organization_id, rows, undefined, request.signal), { headers });
  } catch (error) {
    if (!request.signal.aborted) console.warn("[pending-withdrawals] Read failed", error);
    return new Response(null, { status: 503, headers });
  }
}
