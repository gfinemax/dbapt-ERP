import { NextResponse } from "next/server";
import { reimbursementCookie } from "@/features/finance/reimbursement-auth";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if ((origin && origin !== new URL(request.url).origin) || (fetchSite && fetchSite !== "same-origin")) {
    return new NextResponse(null, { status: 403 });
  }

  const interactive = request.headers.get("accept") === "application/json";
  const response = new NextResponse(null, {
    status: interactive ? 204 : 303,
    headers: { "Cache-Control": "no-store" },
  });
  if (!interactive) response.headers.set("Location", "/");
  response.cookies.delete(reimbursementCookie);
  return response;
}
