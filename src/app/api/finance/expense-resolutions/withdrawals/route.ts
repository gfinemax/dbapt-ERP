import { requireExpenseActor } from "@/features/finance/expense-authorization";
import { readPendingWithdrawalPage, type WithdrawalFilter } from "@/features/finance/expense-pending-withdrawals";
import { financeFailure } from "@/features/finance/finance-access-error";
import { measureServerRead } from "@/lib/measure-server-read";

const headers = { "Cache-Control": "private, no-store" };

async function read(request: Request, rows: boolean, filter: WithdrawalFilter) {
  try {
    const actor = await requireExpenseActor();
    const data = await measureServerRead(rows ? "withdrawal-page" : "withdrawal-count", () =>
      readPendingWithdrawalPage(actor.organization_id, rows, filter, request.signal));
    return Response.json(data, { headers });
  } catch (error) {
    const status = { AUTH_REQUIRED: 401, FORBIDDEN: 403, UNAVAILABLE: 503 }[financeFailure(error)];
    return new Response(null, { status, headers });
  }
}

export function GET(request: Request) {
  return read(request, new URL(request.url).searchParams.get("rows") === "1", { page: 1, query: "", month: "" });
}

// Keep counterparty names and account search terms out of URLs.
export async function POST(request: Request) {
  const filter = await request.json().catch(() => null);
  if (!Number.isInteger(filter?.page) || filter.page < 1 || filter.page > 2147483647
    || typeof filter.query !== "string" || filter.query.length > 150
    || typeof filter.month !== "string" || (filter.month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(filter.month))) {
    return new Response(null, { status: 400, headers });
  }
  return read(request, true, { page: filter.page, query: filter.query, month: filter.month });
}
